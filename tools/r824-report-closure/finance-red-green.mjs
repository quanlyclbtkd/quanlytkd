import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';

const [target, mode, output] = process.argv.slice(2);
assert(mode === 'red' || mode === 'green');
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '').split(':');
const projectId = process.env.GCLOUD_PROJECT;
assert.equal(host, '127.0.0.1');
assert.match(projectId || '', /^demo-/u);
const importFrom = file => import(pathToFileURL(path.resolve(target,file)).href);
globalThis.window = {};
const { getFinancialBookingMonth, accountingComponents } = await importFrom('js/core/examFinancialDocument.js');
const { getFinancialReceiptMonths, loadTransactionsForReportPeriod } = await importFrom('js/firebase/paginatedQuery.js');
const { auditSyntheticFixture } = await importFrom('tools/r823-financial-closure/coverage-audit.mjs');
await importFrom('js/core/transactionCanonicalBoundary.js');
window._fb_init = {...sdk, getFinancialBookingMonth, getFinancialReceiptMonths, accountingComponents};

const raw = { type:'Thu khác', amount:18000, date:'2026-04-12', month:'2026-05', branch:'CS1', id:'embedded-id' };
const indexed = window.canonicalizeTransactionForWrite(raw, 'synthetic-legacy');
const audit = auditSyntheticFixture('demo-legacy','synthetic-v1',['2026-05'],[{id:'physical-cash',data:indexed}]);
const cases = [];
const record = (name, data) => {
    cases.push({name, ...data});
    console.log(JSON.stringify({name,...data}));
};
assert.equal(getFinancialBookingMonth(raw), '2026-05');
assert.deepEqual(getFinancialReceiptMonths(raw), ['2026-05']);
if (mode === 'red') {
    assert.deepEqual(indexed.accountingMonths,['2026-04']);
    assert.deepEqual(audit.checks['2026-05'].missing,['physical-cash']);
    assert.equal(audit.checks['2026-05'].status,'FAIL');
} else {
    assert.deepEqual(indexed.accountingMonths,['2026-05']);
    assert.equal(indexed.primaryAccountingMonth,'2026-05');
    assert.deepEqual(audit.checks['2026-05'].missing,[]);
    assert.equal(audit.checks['2026-05'].status,'PASS');
}
record('legacy-independent-index-audit',{period:getFinancialBookingMonth(raw),
    indexed:indexed.accountingMonths, primary:indexed.primaryAccountingMonth, audit:audit.checks['2026-05']});

if (mode === 'green') {
    const create = window.canonicalizeTransactionForWrite;
    for (const [name, input, expected] of [
        ['txMonth-priority',{...raw,txMonth:'2026-06'},['2026-06']],
        ['calendar-invalid',{...raw,date:'2026-02-30'},[]],
        ['history-components',{...raw,type:'Học phí',paymentComponents:[{kind:'tuition',amount:18000,
            month:'2026-12',packageMonths:['2026-12','2027-01']}]},['2026-05','2026-12','2027-01']],
        ['split-booking-and-tuition',{...raw,type:'Thu gộp',components:[
            {kind:'other',type:'Thu khác',amount:3000},
            {kind:'tuition',type:'Học phí',amount:15000,paymentMonth:'2026-02'},
        ]},['2026-02','2026-05']],
    ]) {
        const written=create(input);
        assert.deepEqual(written.accountingMonths,expected);
        record(name,{accountingMonths:written.accountingMonths,primary:written.primaryAccountingMonth,
            authoritativeMonths:getFinancialReceiptMonths(input)});
    }
    const moved=window.canonicalizeTransactionPatch({month:'2026-06'},indexed,'synthetic-move');
    assert.deepEqual(moved.accountingMonths,['2026-06']);
    assert.equal(moved.primaryAccountingMonth,'2026-06');
    record('month-only-patch-replaces-stale-index',moved);
    window.userRole='admin';
    window.__store={db:{},clubId:'demo-legacy',_activeTxListenerMonth:'2026-05',_activeTxReadMode:'legacy'};
    window.recordTransactionQueryOverlap('2026-05',{byDate:[{...raw,id:'physical-cash'}],sourceSeen:{
        byDate:true,byTxMonth:true,byPackageMonth:true,
    }});
    const plan=window.planCanonicalTransactionCutover('2026-05',{allowNonAdmin:true,legacyTransactions:[{...raw,id:'physical-cash'}]});
    assert.equal(plan.ok,true);
    assert.deepEqual(plan.candidates.map(item=>[item.id,item.patch.accountingMonths]),[['physical-cash',['2026-05']]]);
    record('read-only-backfill-plan',{patch:plan.candidates[0],blocked:plan.blockedReasons});
    const surplus=auditSyntheticFixture('demo-legacy','synthetic-v2',['2026-05'],
        [{id:'physical-cash',data:{...indexed,month:'2026-04'}}]);
    assert.deepEqual(surplus.checks['2026-05'].unexpected,['physical-cash']);
    assert.equal(surplus.checks['2026-05'].status,'FAIL');
    record('read-only-audit-reports-extra-physical-index-id',surplus.checks['2026-05']);
}

const env = await initializeTestEnvironment({projectId,firestore:{host,port:Number(port),
    rules:fs.readFileSync(path.resolve(target,'firestore.rules'),'utf8')}});
try {
    const clubId = 'demo-large-report';
    const period = ['2026-01','2026-02','2026-03','2026-04','2026-05','2026-06'];
    const year = [...period,'2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'];
    const uid = 'report-admin';
    const sourceId = i => 'synthetic-'+String(i).padStart(5,'0');
    const corpus = Array.from({length:5001},(_,i)=>{
        const month=period[i%period.length];
        return {id:sourceId(i),data:{type:'Thu khác',amount:1000,date:month+'-12',txMonth:month,
            accountingMonths:mode==='green' && i===0 ? [month,'2026-12']:[month],
            ...(mode==='green' && i===0 ? {type:'Học phí',paymentMonth:'2026-12'} : {}),
            branch:i%2 === 0 ? 'CS1':'CS2',id:'nested-'+i}};
    });
    const config = count => ({
        canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:year,
        financialMonthCoverage:auditSyntheticFixture(clubId,'synthetic-count-'+count,year,corpus.slice(0,count)).proposedMarker,
    });
    await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore(), root = sdk.doc(db,'clubs',clubId);
        const entries = [
            [root,{clubName:'DEMO',accountStatus:'active',expiryDate:'2035-12-31'}],
            [sdk.doc(db,'users',uid),{clubId,role:'admin',status:'active'}],
            [sdk.doc(root,'settings','main_config'),config(4999)],
            ...corpus.slice(0,4999).map(row=>[sdk.doc(root,'transactions',row.id),row.data]),
        ];
        for(let i=0;i<entries.length;i+=400) {
            const batch = sdk.writeBatch(db);
            for(const [ref,data] of entries.slice(i,i+400)) batch.set(ref,data);
            await batch.commit();
        }
    });
    const db = env.authenticatedContext(uid).firestore();
    const colRef = sdk.collection(db,'clubs',clubId,'transactions');
    async function addOne(number) {
        await env.withSecurityRulesDisabled(async ctx=>{
            const root = sdk.doc(ctx.firestore(),'clubs',clubId);
            const batch = sdk.writeBatch(ctx.firestore());
            const row = corpus[number-1];
            batch.set(sdk.doc(root,'transactions',row.id),row.data);
            batch.set(sdk.doc(root,'settings','main_config'),config(number));
            await batch.commit();
        });
    }
    async function read(name, expected, options = {}, expectedError = '') {
        const pages = [];
        let pointReads = 0;
        window._fb_init.getDocsFromServer = async q => {
            const snap = await sdk.getDocsFromServer(q);
            pages.push(snap.size);
            return snap;
        };
        window._fb_init.getDocFromServer = q => {
            pointReads++;
            return sdk.getDocFromServer(q);
        };
        const started = performance.now();
        let result, code;
        try {
            result = await loadTransactionsForReportPeriod({colRef,months:period,...options});
        } catch (err) {
            code = err.code;
            if (!code) throw err;
        }
        assert.equal(code || '', expectedError);
        if (result) {
            assert.equal(result.serverComplete,true);
            assert.equal(result.distinctDocs,expected);
            assert.equal(result.transactions.length,expected);
            assert.equal(result.cashTransactions.reduce((sum,row)=>sum+row.amount,0),expected*1000);
            assert(result.transactions.every(row=>row.id.startsWith('synthetic-')));
        }
        record(name,{expected,observed:result?.distinctDocs ?? null,error:code ?? null,pages,pointReads,
            rawDocs:pages.reduce((a,b)=>a+b,0),ms:Math.round(performance.now()-started)});
    }
    await read('half-year-4999',4999);
    await addOne(5000);
    if (mode === 'red') {
        await read('half-year-5000-default',5000,{},'finance/page-limit');
        await read('half-year-5000-control',5000,{maxPages:11});
    } else {
        await read('half-year-5000-default',5000);
        await read('half-year-5000-terminal-witness',5000,{maxPages:10});
    }
    await addOne(5001);
    if (mode === 'green') {
        await read('half-year-5001',5001);
        await read('half-year-5001-bounded-stop',5001,{maxPages:10},'finance/page-limit');
        await read('year-5001',5001,{months:year});
        await read('quarter-2502',2502,{months:period.slice(0,3)});
        await read('month-834',834,{months:period.slice(0,1)});
    }
} finally {
    await env.cleanup();
    fs.writeFileSync(output,JSON.stringify({mode,cases},null,2)+'\n');
}
