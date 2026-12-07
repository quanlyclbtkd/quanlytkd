import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [source, variant, output] = process.argv.slice(2);
assert(output && ['red','green'].includes(variant));
const candidate = variant === 'green', month = '2026-12', clubId = 'fixture-month-flight';
const root = path.resolve(source), db = {}, trusted = { fromCache:false, hasPendingWrites:false };
const newConfig = revision => ({ canonicalTransactionReadVersion:1, canonicalTransactionReadMonths:[month],
    financialMonthCoverage:{schema:'r14-financial-month-coverage-v1',clubId,revision,
        months:{[month]:{receipts:1,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)}}} });
let config = newConfig('r1'), pause, active = 0, peak = 0, next = 0;
const detached = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const trace = [], cases = [];
const now = performance.now.bind(performance);
const start = now();
const queryRef = { path:`clubs/${clubId}/transactions`, parent:{id:clubId} };
const receipt = { id:'payment-fixture', ref:{path:queryRef.path+'/payment-fixture'}, data:() => ({
    type:'Học phí', amount:100000, txMonth:month, accountingMonths:[month], date:month+'-02', packageMonths:[month], profileId:'student-fixture',
}) };
async function observed(kind, result) {
    const entry = { kind, id:++next, started:now()-start };
    trace.push(entry);
    peak = Math.max(peak, ++active);
    try {
        if (kind === 'page' && pause) {
            const gate = pause;
            pause = null;
            gate.arrival.resolve();
            await gate.release.promise;
        }
        return result;
    } finally {
        entry.finished = now()-start;
        active--;
    }
}
const actor = { ready:true,clubId,uid:'fixture-admin',role:'admin',generation:1,sessionEpoch:1,authGeneration:1 };
globalThis.window = globalThis;
window.__store = { db,clubId,_activeTxReadMode:'canonical',_activeTxProjectionEpoch:{} };
window.__verifiedAuthContextState = actor;
window.getCanonicalTransactionReadMode = () => 'canonical';
window._fb_init = {
    collection:() => queryRef, doc:() => ({}), query:(ref,...clauses) => ({...ref,clauses}),
    where:(...args) => args, limit:n => n, startAfter:d => d,
    getDocFromServer:() => observed('point',{metadata:trusted,data:() => config}),
    getCountFromServer:() => observed('count',{data:() => ({count:1})}),
    getDocsFromServer:() => observed('page',{docs:[receipt],size:1,empty:false,metadata:trusted}),
};
function settings() {
    const auth = window.__verifiedAuthContextState;
    window.__receiptSettingsAuthority = { ready:true,clubId:auth.clubId,config,
        principal:JSON.stringify([auth.uid,auth.clubId,auth.generation,auth.role,auth.coachBranch,auth.ready]) };
}
settings();
const { FinanceService } = await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href);
const read = (options = {}) => FinanceService.getCompleteMonthEvidence({month,...options});
const holdPage = () => pause = { arrival:detached(),release:detached() };
const note = (name, details) => cases.push({name,status:'PASS',...details,commits:0});

function describe(result) { return result.serverComplete ? 'COMPLETE' : result.code; }
async function generations(name, change, firstCode) {
    const offset = trace.length, slow = holdPage();
    const first = read();
    await slow.arrival.promise;
    change();
    const second = read();
    const third = read({months:[month,month]});
    await Promise.resolve();
    assert.equal(active,1);
    slow.release.resolve();
    const [a,b,c] = await Promise.all([first,second,third]);
    assert.equal(a.code,firstCode);
    assert.equal(describe(b),candidate ? 'COMPLETE' : firstCode);
    assert.equal(b,c);
    assert.equal((await read()).serverComplete,true);
    note(name,{outcomes:[a,b,c].map(describe),maxActive:peak,reads:trace.slice(offset)});
}

try {
    await generations('E1 sang E2 khi trang đang chờ', () => { window.__store._activeTxProjectionEpoch = {}; }, 'FINANCE_EVIDENCE_CONTEXT_STALE');
    await generations('Stamp đổi khi trang đang chờ', () => { config=newConfig('r2'); settings(); }, 'finance/coverage-changed');
    if (candidate) {
        const hold = holdPage();
        const first = read(), second = read();
        await hold.arrival.promise;
        hold.release.resolve();
        const [a,b] = await Promise.all([first,second]);
        assert(a.serverComplete && a === b);
        note('Cùng scope và epoch dùng chung kết quả',{documents:a.documentCount});

        const realSetTimeout = globalThis.setTimeout;
        globalThis.setTimeout = (fn,ms,...args) => realSetTimeout(fn,ms >= 19000 && ms <= 20000 ? 35 : ms,...args);
        try {
            const offset = trace.length, slow = holdPage(), first = read();
            await slow.arrival.promise;
            const timed = await first;
            const returnedAt = now()-start;
            assert.equal(timed.code,'finance/read-timeout');
            assert.equal(active,1);
            window.__store._activeTxProjectionEpoch = {};
            const waiting = await read();
            assert.equal(waiting.code,'finance/previous-read-pending');
            assert.equal(active,1);
            const second=read(), third=read();
            slow.release.resolve();
            const [b,c] = await Promise.all([second,third]);
            assert(b.serverComplete && b === c);
            assert.equal(peak,1);
            note('Hết hạn UI, lượt SDK cũ giữ lane đến khi hoàn tất',{
                deadlineClockMs:35,appTimeoutAt:returnedAt,outcomes:[timed,waiting,b,c].map(describe),maxActive:peak,reads:trace.slice(offset),
            });
        } finally { globalThis.setTimeout = realSetTimeout; }

        const offset = trace.length, slow = holdPage();
        const inOldScope = read();
        await slow.arrival.promise;
        window.__store._activeTxProjectionEpoch = {};
        const queued = read();
        window.__store.db = {};
        window.__verifiedAuthContextState = {...actor, generation:2, ready:false};
        slow.release.resolve();
        const result = await Promise.all([inOldScope,queued]);
        assert.deepEqual(result.map(describe),['FINANCE_EVIDENCE_CONTEXT_STALE','FINANCE_EVIDENCE_CONTEXT_STALE']);
        assert.equal(trace.slice(offset).filter(evt=>evt.kind==='page').length,1);
        note('Yêu cầu đợi bị loại khi phiên và DB đổi',{outcomes:result.map(describe),reads:trace.slice(offset),maxActive:peak});
    }
    fs.writeFileSync(output,JSON.stringify({status:'PASS',variant,runtimeSHA256:runtimeHash(root),cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(output,JSON.stringify({status:'FAIL',variant,runtimeSHA256:runtimeHash(root),cases,trace,error:String(error.stack)},null,2)+'\n');
    throw error;
}
