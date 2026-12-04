import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = fs.readFileSync('js/core/clubStatsAutoCache.js','utf8');
const month = new Date(Date.now()+7*3600000).toISOString().slice(0,7);
const previousMonth = new Date(Date.parse(month+'-01T00:00:00Z')-86400000).toISOString().slice(0,7);
const rows = amount => [{ id:'good', type:'Học phí', txMonth:month, amount }];
const issue = { id:'legacy-invalid', code:'INVALID_LEGACY_COMPONENT' };
const results = [];
const pass = (control, detail) => results.push({control, status:'PASS', detail});
const deferred = () => { let resolve; const promise = new Promise(r=>{resolve=r}); return {promise,resolve}; };
const root = 'clubs/club-a';
const stats = root+'/stats/'+month.replace('-','_');
const reviewState = 'FINANCIAL_REVIEW_REQUIRED';
const merge = (before, after) => ({
    ...before, ...structuredClone(after),
    ...(after.cacheCoverage && {cacheCoverage:{...before?.cacheCoverage,...structuredClone(after.cacheCoverage)}}),
});

function storage() {
    const docs = new Map(), commits = [];
    const box = { docs, commits, attemptCount:0, failed:0, points:0, pauseWrite:null, pauseRead:null, failNext:false };
    const commit = async writes => {
        if (!writes.length) return;
        if (box.failNext) { box.failNext=false; box.failed++; throw Error('synthetic-commit-failure'); }
        const hold = box.pauseWrite;
        box.pauseWrite=null;
        if (hold) { hold.entered.resolve(); await hold.release.promise; }
        for (const [key,payload] of writes) docs.set(key, merge(docs.get(key),payload));
        commits.push(structuredClone(writes));
    };
    const setter = writes => ({ set:(key,data)=>writes.push([key,data]) });
    box.sdk = {
        doc:(_db,...segments)=>segments.join('/'),
        writeBatch:()=>{const writes=[];return {...setter(writes),commit:()=>commit(writes)};},
        runTransaction:async (_db, run) => {
            box.attemptCount++;
            const writes = [];
            const result = await run({
                ...setter(writes),
                get:async key=>{
                    box.points++;
                    const snapshot = structuredClone(docs.get(key));
                    const held = box.pauseRead;
                    box.pauseRead=null;
                    if (held) { held.entered.resolve(); await held.release.promise; }
                    return {data:()=>snapshot};
                },
            });
            await commit(writes);
            return result;
        },
    };
    box.hold = kind => {
        const pause = { entered:deferred(), release:deferred() };
        box[kind] = pause;
        return pause;
    };
    return box;
}
function client(server, uid, currentRows = rows(45000)) {
    const db = { name:'synthetic-db' };
    const state = { db, clubId:'club-a', profiles:{p:{status:'active'}}, transactions:currentRows,
        _activeTxReadMode:'canonical', _activeTxListenerMonth:month, _activeTxProjectionEpoch:{} };
    const auth = { ready:true, role:'admin', uid, clubId:'club-a', generation:1, sessionEpoch:1, authGeneration:1 };
    let seq = 0;
    const updateCoverage = ({ complete=true, invalid=false, trusted=true, list=state.transactions } = {}) => {
        state.transactions = list;
        state.transactionCoverage = { clubId:state.clubId, month:state._activeTxListenerMonth,
            ready:true, complete, readMode:'canonical', pageServerComplete:complete && trusted, mergedCount:list.length,
            pageEvidence:{epoch:state._activeTxProjectionEpoch,meta:{canonical:{trusted,revision:++seq}}},
            reason:invalid ? 'financial-integrity-review' : '',
            financialIntegrityIssues:invalid ? [issue] : [] };
        return state.transactionCoverage;
    };
    updateCoverage();
    const browser = { __store:state,__verifiedAuthContextState:auth,userRole:'admin',_fb_init:server.sdk,
        getAppContext:()=>({clubId:state.clubId,db}), RoleReadBoundary:{canMount:()=>true},
        ProductionAuthorityPolicy:{mode:'client-only',statsWriter:'client'},
        FinanceService:{ getCompleteMonthEvidence:async()=>({ serverComplete:true, rows:state.transactions,
            pageCount:1, sources:[{ documentCount:state.transactions.length }] }) },
    };
    const silent = { info(){}, warn(){} };
    vm.runInNewContext(source.slice(0,source.indexOf('\nexport {')), {window:browser,console:silent,
        crypto:webcrypto,TextEncoder,Date,setTimeout,clearTimeout});
    const api=browser.syncClubStatsCache;
    return { auth, state, browser, api, updateCoverage,
        observe:opts=>api.notifyFinanceCoverage(updateCoverage(opts)),
        session:{ uid, clubId: auth.clubId },
    };
}
const shared = storage();
const a = client(shared,'admin-a');
await a.api();
assert.equal(shared.docs.get(root).cachedCurrentMonthRevenue,45000);
assert.equal(shared.docs.get(stats).income.total,45000);
assert.equal(shared.docs.get(root).cacheCoverage.financeState,'VERIFIED_COMPLETE');
pass('C01', { root:45000, monthly:45000 });

const slow = shared.hold('pauseWrite');
a.updateCoverage({list:rows(60000)});
const old = a.api('old-complete');
await slow.entered.promise;
pass('C04','COMPLETE commit pending');
a.observe({complete:false,invalid:true});
const reviewFlight = a.api();
a.api.notifyFinanceCoverage(a.state.transactionCoverage);
assert.equal(shared.docs.get(root).cachedCurrentMonthRevenue,45000);
pass('C02','Known financial integrity issue scheduled behind in-flight commit');
pass('C03','Same-month evidence attached to current verified projection');
slow.release.resolve();
await Promise.all([old,reviewFlight]);
assert.equal(shared.docs.get(root).cacheCoverage.financeState,reviewState);
assert.equal(shared.docs.get(stats).cacheCoverage.financeState,reviewState);
assert.deepEqual(shared.docs.get(root).cacheCoverage,shared.docs.get(stats).cacheCoverage);
assert.equal(shared.docs.get(root).cachedCurrentMonthRevenue,60000);
assert.equal(shared.docs.get(stats).income.total,60000);
const two = shared.commits.slice(-2).map(commit=>commit[0][1].cacheCoverage.financeState);
assert.deepEqual(two,['VERIFIED_COMPLETE',reviewState]);
pass('C05',{ order:two, preserved:60000 });
const before = shared.commits.length;
for (let count=0; count<10; count++) a.observe({complete:false,invalid:true});
await a.api();
assert.equal(shared.commits.length,before);
pass('C06',{ duplicateEvents:10, duplicateWrites:0 });

const b = client(shared,'admin-b',rows(77000));
let remoteClean = false;
b.browser.FinanceService.getCompleteMonthEvidence=async()=>({ serverComplete:remoteClean, rows:rows(92000),
    pageCount:1,sources:[{documentCount:1}] });
const separate = await b.api('stale-other-client');
assert.equal(separate.ok,false);
assert.equal(separate.transport.pointReads,1);
assert.equal(separate.transport.queries,1);
assert.equal(separate.transport.acknowledgedWrites,0);
assert.equal(shared.docs.get(root).cacheCoverage.financeState,reviewState);
pass('C14',{ independentUids:[a.auth.uid,b.auth.uid], reads:separate.transport, stalePublicationDenied:true });

a.observe({list:rows(92000)});
await a.api('recovery');
remoteClean=true;
assert.equal(shared.docs.get(root).cacheCoverage.financeState,'RECOVERED_COMPLETE');
assert.deepEqual(shared.docs.get(root).cacheCoverage,shared.docs.get(stats).cacheCoverage);
assert.equal(shared.docs.get(root).cachedCurrentMonthRevenue,92000);
assert.equal(shared.docs.get(stats).income.total,92000);
pass('C08','New server evidence and matching review revision republish exact revenue');
b.updateCoverage({list:rows(77000)});
await b.api('delayed-old-client-after-recovery');
assert.equal(shared.docs.get(root).cachedCurrentMonthRevenue,92000);
pass('C09','Old second-client evidence cannot replace the acknowledged recovered amount');

const failServer=storage();
const recovering=client(failServer,'admin-retry');
await recovering.api();
failServer.failNext=true;
recovering.observe({complete:false,invalid:true});
await recovering.api();
for (let count=0; count<8; count++) recovering.observe({complete:false,invalid:true});
assert.equal(failServer.failed,1);
assert.equal(failServer.commits.length,1);
await new Promise(resolve=>setTimeout(resolve,1050));
await recovering.api('existing-foreground-sync');
assert.equal(failServer.commits.length,2);
assert.equal(failServer.docs.get(root).cacheCoverage.financeState,reviewState);
pass('C07',{ failed:1, retryAck:true, failedBurstWrites:0 });

const transitions=[
    ['C10', client=>{client.state._activeTxListenerMonth=previousMonth;}],
    ['C11', client=>{client.state.clubId='club-b';client.auth.clubId='club-b'; client.auth.generation++;}],
    ['C12', client=>{client.auth.ready=false;client.auth.uid='other';client.auth.authGeneration++;}],
    ['C13', client=>{client.auth.sessionEpoch++;client.state._activeTxProjectionEpoch={};}],
];
for (const [control, change] of transitions) {
    const server=storage();
    const owner=client(server,'admin-scope');
    const hold=server.hold('pauseRead');
    const pending=owner.api();
    await hold.entered.promise;
    owner.observe({complete:false,invalid:true});
    change(owner);
    owner.updateCoverage();
    hold.release.resolve();
    await pending;
    assert.equal(server.commits.length,0);
    pass(control,'In-flight old context and queued review do not publish into the replacement scope');
}

assert.equal(shared.docs.get(root).cachedActiveCount,1);
assert.equal(shared.docs.get(stats).activeCount,1);
pass('C17','Member fields survive the revenue invalidation and recovery');

console.log(JSON.stringify({ status:'PASS', controls:results.sort((a,b)=>a.control.localeCompare(b.control)) },null,2));
