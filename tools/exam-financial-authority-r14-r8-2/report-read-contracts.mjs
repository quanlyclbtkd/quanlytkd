import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    fetchAllMatchingDocs,
    loadTransactionsForReportPeriod,
    readConfirmedServerSnapshot,
} from '../../js/firebase/paginatedQuery.js';

const server = {fromCache:false, hasPendingWrites:false};
const expired = {fromCache:true, hasPendingWrites:false};
const pending = {fromCache:false, hasPendingWrites:true};
const doc = (id, data) => ({id, data:()=>data});
const snapshot = (docs, metadata = server) => ({docs, empty:docs.length === 0, metadata});
const cases = [];
const record = test => cases.push({test,status:'PASS'});
const colRef = {parent: {id:'demo-report-contract'}};

function source(getDocs, certificates = [], requireMarker = false, count = 0) {
    globalThis.window = { _fb_init: {
        getDocs,
        doc:(...parts)=>({parts}),
        getDocFromServer:async()=>({metadata:server, data:()=>({
            canonicalTransactionReadVersion:1, canonicalTransactionReadMonths:certificates,
            financialMonthCoverage: requireMarker ? {schema:'r14-financial-month-coverage-v1',clubId:colRef.parent.id,revision:'fixture',
                months:Object.fromEntries(certificates.map(month=>[month,{receipts:1,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)}]))} : undefined,
        })}),
        getDocsFromServer:getDocs,
        getCountFromServer:async()=>({data:()=>({count})}),
        query:(ref,...filters)=>({ref,filters}),
        where:(...where)=>({where}),
        startAfter:cursor=>({cursor}),
        limit:size=>({size}),
    } };
}
const page = (options = {}) => fetchAllMatchingDocs({
    baseQueryBuilder:cursor=>({cursor}), pageSize:2, maxPages:2, ...options,
});
const period = (options = {}) => loadTransactionsForReportPeriod({
    colRef, months:['2026-01'], maxPages:2, ...options,
});
const amounts = (month, amount) => ({type:'Học phí', date:'2026-12-01', txMonth:'2026-12', branch:'CS1',
    amount, components:[{kind:'tuition',month,amount}]});

for (const [name, metadata] of [['cold-cache',expired],['pending',pending],['missing-metadata',{}]]) {
    source(async()=>snapshot([],metadata));
    await assert.rejects(page(),{code:'finance/snapshot-unverified'});
    record(name);
}
source(async()=>snapshot([doc('cached-1',{amount:100})],expired));
await assert.rejects(page(),{code:'finance/snapshot-unverified'});
const preview = await page({requireComplete:false,requireServer:false,stopWhen:()=>true});
assert.equal(preview[0].id,'cached-1');
assert.equal(preview.serverConfirmed,false);
record('old-cache-remains-ui-preview');

let readCount = 0;
source(async()=>{
    readCount++;
    if (readCount === 2) throw Object.assign(new Error('offline'),{code:'unavailable'});
    return snapshot([doc('first',{}),doc('second',{})]);
});
await assert.rejects(page(),{code:'unavailable'});
assert.equal(readCount,2);
record('middle-page-offline');

source(async()=>{throw Object.assign(new Error('denied'),{code:'permission-denied'});});
await assert.rejects(page(),{code:'permission-denied'});
record('denied-query');

let session = 'initial';
source(async()=>{
    session = 'new';
    return snapshot([doc('first',{})]);
});
await assert.rejects(page({assertCurrent() {
    if (session !== 'initial') throw Object.assign(new Error('stale'),{code:'reports/stale-context'});
}}),{code:'reports/stale-context'});
record('context-changed-after-page');

const startTimer = globalThis.setTimeout;
try {
    globalThis.setTimeout = (fn, ms, ...args) => startTimer(fn, Math.min(ms, 5), ...args);
    await assert.rejects(readConfirmedServerSnapshot(()=>new Promise(()=>{}),{}),{code:'finance/read-timeout'});
} finally {
    globalThis.setTimeout = startTimer;
}
record('unresponsive-query-timeout');

source(async()=>snapshot([doc('first',{}),doc('second',{})]));
await assert.rejects(page({maxPages:1}),{code:'finance/page-limit'});
record('page-limit-needs-ending-witness');

const fullPage = [doc('first',{}),doc('second',{})];
const terminal = {maxPages:1,endQueryBuilder:cursor=>({cursor,limit:1})};
for (const [label, last, expected] of [
    ['empty', () => snapshot([]), null],
    ['nonempty', () => snapshot([doc('third',{})]), 'finance/page-limit'],
    ['pending', () => snapshot([],pending), 'finance/snapshot-unverified'],
    ['cached', () => snapshot([],expired), 'finance/snapshot-unverified'],
    ['invalid', () => snapshot(fullPage), 'finance/page-invalid'],
    ['offline', () => { throw Object.assign(new Error('offline'),{code:'unavailable'}); }, 'unavailable'],
]) {
    const queryLog=[];
    source(async query=>{queryLog.push(query); return query.limit === 1 ? last() : snapshot(fullPage);});
    if (expected) await assert.rejects(page(terminal),{code:expected});
    else assert.deepEqual((await page(terminal)).map(row=>row.id),['first','second']);
    assert.equal(queryLog.length,2);
    assert.equal(queryLog[1].cursor.id,'second');
    assert.equal(queryLog[1].limit,1);
    record('terminal-witness-'+label);
}
let witnessScope='original';
source(async query=>{
    if (query.limit !== 1) return snapshot(fullPage);
    witnessScope='next-session';
    return snapshot([]);
});
await assert.rejects(page({...terminal,assertCurrent() {
    if (witnessScope!=='original') throw Object.assign(new Error('stale'),{code:'reports/stale-context'});
}}),{code:'reports/stale-context'});
record('terminal-witness-stale-session-never-confirms');

source(async()=>snapshot([]));
assert.equal((await page()).serverConfirmed,true);
record('server-confirmed-empty-after-reconnect');

const historical = doc('component-only',{...amounts('2026-01',40000), id:'non-authoritative-embedded-id',
    accountingMonths:['2026-01','2026-12']});
const old = doc('without-index', {type:'Học phí',date:'2026-12-01',amount:15000,
    paymentComponents:[{kind:'tuition',month:'2026-01',amount:15000}]});
const recorded = doc('recorded-only',{type:'Chi phí',date:'2025-12-30',txMonth:'2026-01',amount:30000});
source(async()=>snapshot([historical,old,recorded]),[],false,3);
const legacy = await period();
assert.equal(legacy.source,'bounded-legacy');
assert.deepEqual(legacy.transactions.map(tx=>tx.id),['component-only','without-index','recorded-only']);
assert.deepEqual(legacy.cashTransactions.map(tx=>tx.id),['recorded-only']);
record('small-legacy-covered-by-server-with-physical-ids');

source(async query=>{
    assert.deepEqual(query.filters[0].where,['accountingMonths','array-contains','2026-01']);
    return snapshot([historical]);
},['2026-01'],true,1);
assert.deepEqual((await period()).transactions.map(tx=>tx.id),['component-only']);
record('canonical-coverage-only-queries-accounting-months');

const trace=[];
source(async query=>{
    const count=query.filters.at(-1).size;
    trace.push(count);
    if (count===1) return snapshot([]);
    return snapshot(Array.from({length:500},(_,i)=>doc(String(i),historical.data())));
},['2026-01'],true,500);
const configRead=window._fb_init.getDocFromServer;
let revision=0;
window._fb_init.getDocFromServer=async args=>{
    const raw=await configRead(args);
    const value=raw.data();
    value.financialMonthCoverage.revision='revision-'+(++revision);
    return {...raw,data:()=>value};
};
await assert.rejects(period({maxPages:1}),{code:'finance/coverage-changed'});
assert.deepEqual(trace,[500]);
assert.equal(revision,2);
record('marker-changed-after-count-confirmed-final-page');

source(async()=>snapshot(Array.from({length:201},(_,i)=>doc(String(i),amounts('2026-01',1)))),[],false,201);
await assert.rejects(period(),{code:'finance/report-coverage-unverified'});
record('unindexed-history-beyond-cap-blocked');

source(async()=>snapshot([doc('invalid-calendar',{...amounts('2026-01',40000), date:'2026-02-30', txMonth:'2026-01'})]),[],false,1);
await assert.rejects(period(),{code:'finance/report-reconciliation-required'});
record('invalid-calendar-blocks-report');

const result = {status:'PASS',cases};
const dest = process.argv[2];
if (dest) fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
