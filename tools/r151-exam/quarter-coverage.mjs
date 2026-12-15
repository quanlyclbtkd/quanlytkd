import assert from 'node:assert/strict';
import fs from 'node:fs';
import { quarter, records, setupQuarter, pause } from './quarter-fixture.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [source = '.', output] = process.argv.slice(2);
const fee = 250000;
const nativeSetTimeout = globalThis.setTimeout;
const cases = [];
const setup = (n, options) => setupQuarter(source,n,options);

function summarize(view,mock) {
    return {state:view.state,verified:view.verifiedComplete===true,registered:view.ledger?.count,revenue:view.ledger?.revenue,
        expense:view.ledger?.expenseTotal,period:view.period,readFailure:view.readFailure,step:view.readFailureStep,
        queries:view.queries,pages:mock.ops.filter(row=>row.kind==='page'),counts:mock.ops.filter(row=>row.kind==='count'),
        points:mock.ops.filter(row=>row.kind==='point').length,maxInFlight:mock.maxInFlight};
}

function pass(name,view,mock) {
    assert.equal(mock.maxInFlight<=1,true);
    cases.push({name,status:'PASS',...summarize(view,mock)});
    console.log('PASS',name);
}

async function test(name,n,options,check) {
    const f=await setup(n,options);
    const view=await f.finance.loadExamQuarterEvidence({ refresh:true });
    check(view,f);
    pass(name,view,f.mock);
}

function exact(view,n,fixture) {
    assert.equal(view.verifiedComplete,true);
    assert.equal(view.ledger.count,n);
    assert.equal(view.ledger.revenue,n*fee);
    assert.deepEqual(view.ledger.receipts.map(row=>row.id).sort(),fixture.seed.filter(row=>row.profileId).map(row=>row.id));
}

function incomplete(view,code) {
    assert.equal(view.verifiedComplete,false);
    assert.equal(view.state,'PARTIAL');
    assert.equal(view.readFailure,code);
}


try {
    {
        const f=await setup(1,{count:()=>{throw Object.assign(new Error('aggregation throttled'),{code:'resource-exhausted'});}});
        const view=await f.finance.loadExamQuarterEvidence({refresh:true});
        incomplete(view,'resource-exhausted');
        assert.equal(f.mock.ops.filter(op=>op.kind==='count').length,1);
        const reads=f.mock.ops.length;
        assert.equal(f.finance.refreshExamQuarterProfileProjection(),undefined);
        assert.equal(f.mock.ops.length,reads);
        pass('Interactive quarter refuses an unavailable count and profile projection cannot change that result',view,f.mock);
    }
    for (const n of [0,1,198,199,200,201,400,1500]) {
        await test(`Exact source ${n}`,n,{},(view,f)=>{
            exact(view,n,f);
            assert.equal(view.queries[0].pages,Math.floor(n/200)+1);
            assert.deepEqual(view.queries.map(source=>source.counts),[[n],[0]]);
            assert.equal(view.queries[0].tailChecks,0);
        });
    }
    const short=({docs,index})=>index===7?docs.slice(0,197):docs;
    await test('A short page repeats from its previous cursor and verifies every ID',1500,{page:short},(view,f)=>{
        exact(view,1500,f);
        const pages=f.mock.ops.filter(op=>op.source==='examPeriod'&&op.kind==='page');
        assert.deepEqual(pages.map(op=>op.documents),[200,200,200,200,200,200,197,200,100]);
        assert.equal(pages[7].after,pages[6].after);
        assert.equal(view.queries[0].rewinds,1);
        assert.deepEqual(view.queries[0].counts,[1500,1500]);
    });
    await test('Previous cursor cannot recover a tail that no longer contains the witnessed IDs',1500,{page:p=>p.index===8?[]:short(p)},view=>{
        incomplete(view,'rewind-page-changed');
        assert.equal(view.ledger.count,1200);
        assert.deepEqual(view.queries[0].counts,[1500]);
    });
    await test('An interior gap is recovered without advancing past missing IDs',1500,{page:({index,docs})=>index===5?docs.slice(2):docs},(view,f)=>{
        exact(view,1500,f);
        assert.equal(view.queries[0].rewinds,1);
    });
    await test('Persistent gap exhausts one rewind and keeps the verified prefix',1500,{page:({index,docs})=>[5,6].includes(index)?docs.slice(2):docs},view=>{
        incomplete(view,'source-count-mismatch');
        assert.equal(view.ledger.count,800);
        assert.equal(view.queries[0].rewinds,1);
    });
    await test('A shortened first page recovers from the same query start',201,{page:({index,docs})=>index===1?docs.slice(2):docs},
        (view,f)=>exact(view,201,f));
    await test('A shortened terminal page is rechecked against the same cursor',250,{page:({index,docs})=>index===2?docs.slice(0,-1):docs},
        (view,f)=>exact(view,250,f));
    await test('Count smaller than unique rows is rejected',201,{count:({index,count})=>index?count-1:count},
        view=>incomplete(view,'source-count-mismatch'));
    await test('Count changes while recovering the tail',1500,{page:short,count:({index,count})=>index===2?count+1:count},
        view=>incomplete(view,'source-count-changed'));
    await test('Count call fails',100,{count:()=>{throw Object.assign(Error('demo count unavailable'),{code:'unavailable'});}},
        view=>incomplete(view,'unavailable'));
    await test('Negative aggregate cannot authorize a result',1,{count:()=>-1},view=>incomplete(view,'invalid-source-count'));
    await test('Duplicate document within page is rejected',3,{page:({docs,index})=>index?[docs[0],...docs]:docs},
        view=>incomplete(view,'duplicate-page-row'));
    await test('Repeated page cannot move the cursor',400,{page:({docs,index})=>{
        if (index!==2) return docs;
        const first=records(1)[0];
        return [{id:first.id,ref:{path:`clubs/demo-club/transactions/${first.id}`},data:()=>first}];
    }},view=>incomplete(view,'duplicate-page-row'));
    await test('Reverse document order cannot move the cursor',2,{page:({docs})=>docs.reverse()},
        view=>incomplete(view,'cursor-not-advancing'));
    await test('Receipt outside the verified tenant is rejected',1,{page:({docs})=>docs.map(row=>({...row,ref:{path:'clubs/elsewhere/transactions/'+row.id}}))},
        view=>incomplete(view,'out-of-scope-row'));
    await test('Pending local writes cannot certify a page',1,{snapshotMetadata:{fromCache:false,hasPendingWrites:true}},
        view=>incomplete(view,'snapshot-not-confirmed'));
    await test('Cached snapshots cannot certify a page',1,{snapshotMetadata:{fromCache:true,hasPendingWrites:false}},
        view=>incomplete(view,'snapshot-not-confirmed'));
    await test('Offline produces an incomplete view without an SDK call',1,{offline:true},(view,f)=>{
        incomplete(view,'offline');
        assert.equal(f.mock.ops.length,0);
    });
    await test('2,399 documents at twelve pages have a short final page and exact server count',2399,{},view=>{
        assert.equal(view.verifiedComplete,true);
        assert.equal(view.ledger.count,2399);
        assert.equal(view.queries[0].pages,12);
        assert.equal(view.queries[0].counts[0],2399);
    });
    await test('Unchanged page limit refuses 12 full pages',2400,{},view=>{
        incomplete(view,'page-limit');
        assert.equal(view.queries[0].pages,12);
    });
    await test('Expense and canonical source prove counts separately before dedupe',2,{expenseOverlap:true},(view,f)=>{
        exact(view,2,f);
        assert.deepEqual(view.queries.map(s=>s.counts),[[3],[1]]);
        assert.equal(view.ledger.expenseTotal,45000);
    });
    await test('Historical sources verify independent counts and dedupe the same physical receipt',1,{legacyOverlap:true},view=>{
        assert.deepEqual(view.queries.map(s=>s.counts),[[1],[1],[1]]);
        assert.equal(view.verifiedComplete,false);
        assert.equal(view.ledger.receipts.length,1);
    });
    await test('Sealed quarter uses the certificate count',3,{sealed:3},(view,f)=>{
        exact(view,3,f);
        assert.deepEqual(view.queries.map(s=>[s.sealedCount,s.countCalls]),[[3,0]]);
    });
    await test('Wrong sealed count cannot certify the source',3,{sealed:4},view=>incomplete(view,'source-count-mismatch'));
    await test('Coverage verification after sources rejects a changed certificate',2,{newRevision:true},
        view=>incomplete(view,'coverage-changed'));
    await test('An observed receipt change during paging invalidates its authority',1,{page:({finance,docs,index})=>{
        if (index===1) finance.examEvidenceAffectedBy([],records(1));
        return docs;
    }},view=>incomplete(view,'observed-receipt-change'));

    await test('Same cardinality with a changed server-observed receipt blocks publication',1,{page:({finance,docs,index})=>{
        if (index===1) {
            const original=records(1);
            assert(finance.examEvidenceAffectedBy(original,original.map(row=>({...row,examTargetBelt:'Đai xanh dương - Cấp 5'}))));
        }
        return docs;
    }},(view,f)=>{
        incomplete(view,'observed-receipt-change');
        assert.equal(view.ledger.count,0);
        assert.equal(f.mock.ops.filter(op=>op.kind==='count').length,0);
    });

    await test('Distinct versions of a physical ID in overlapping sources cannot certify the quarter',2,{
        expenseOverlap:true,
        page:({docs,source})=>source==='txMonth'?docs.map(doc=>({...doc,data:()=>({...doc.data(),amount:45001})})):docs,
    },view=>{
        incomplete(view,'observed-receipt-change');
        assert.equal(view.ledger.count,0);
    });

    await test('Count permission denial does not expose the paid ledger',1,{
        count:()=>{throw Object.assign(Error('fixture denied'),{code:'permission-denied'});},
    },view=>{
        incomplete(view,'permission-denied');
        assert.equal(view.accessDenied,true);
        assert.equal(view.ledger.count,0);
    });

    {
        let shorten=false;
        const f=await setup(201,{page:({docs,index})=>shorten && index>0 ? docs.slice(0,198) : docs});
        const prior=await f.finance.loadExamQuarterEvidence();
        exact(prior,201,f);
        shorten=true;
        const incompleteView=await f.finance.loadExamQuarterEvidence({refresh:true});
        incomplete(incompleteView,'source-count-mismatch');
        assert.equal(incompleteView.retainedEvidence,true);
        assert.equal(incompleteView.ledger,prior.ledger);
        assert.equal(f.finance.refreshExamQuarterProfileProjection(),undefined);
        assert.equal(f.finance.getExamQuarterView(),incompleteView);
        pass('Retained visible rows cannot be promoted by the profile listener after a short page',incompleteView,f.mock);
    }
    {
        const f=await setup(1);
        const profiles=f.store.profiles;
        f.store.profiles={};
        const pending=await f.finance.loadExamQuarterEvidence();
        assert.equal(pending.verifiedComplete,false);
        assert.equal(pending.queryComplete,true);
        f.store.profiles=profiles;
        const reads=f.mock.ops.length;
        const updated=f.finance.refreshExamQuarterProfileProjection();
        exact(updated,1,f);
        assert.equal(updated.lastSuccessfulReadAt,pending.lastSuccessfulReadAt);
        assert.equal(f.mock.ops.length,reads);
        pass('A late server roster resolves identities from the already verified receipt set',updated,f.mock);
    }

    for (const stage of ['page','count','certificate']) {
        const barrier=pause();
        const f=await setup(1,{
            page:async({docs,index})=>{if (stage==='page'&&index===1) await barrier.wait();return docs;},
            count:async({index,count})=>{if (stage==='count'&&index===1) await barrier.wait();return count;},
            waitForPoint:async parts=>{if (stage==='certificate'&&parts.length===4) await barrier.wait();},
        });
        globalThis.setTimeout=(callback,delay,...args)=>nativeSetTimeout(callback,delay===20000?25:delay,...args);
        const pending=f.finance.loadExamQuarterEvidence();
        await barrier.started;
        const view=await pending;
        incomplete(view,'read-timeout');
        const sent=f.mock.ops.length;
        const report=await f.finance.loadExamQuarterForReport(quarter,()=>{});
        incomplete(report,'previous-read-pending');
        const refresh=await f.finance.loadExamQuarterEvidence({refresh:true});
        incomplete(refresh,'previous-read-pending');
        assert.equal(f.mock.ops.length,sent);
        barrier.release();
        await new Promise(resolve=>nativeSetTimeout(resolve,1));
        assert.equal(f.finance.getExamQuarterView().verifiedComplete,false);
        assert.equal(f.mock.ops.length,sent);
        pass(`Deadline refuses a late ${stage} and waits for SDK drain`,view,f.mock);
        globalThis.setTimeout=nativeSetTimeout;
    }

    for (const variant of ['quarter','account','database']) {
        const barrier=pause();
        const f=await setup(2,{page:async({docs,index})=>{if (index===1) await barrier.wait();return docs;}});
        const old=f.finance.loadExamQuarterEvidence();
        await barrier.started;
        const sent=f.mock.ops.length;
        if (variant==='quarter') f.mock.month='2027-01';
        if (variant==='account') {
            f.principal.uid='demo-next-admin';
            f.principal.sessionEpoch++;
            f.store.auth.currentUser={uid:f.principal.uid};
        }
        if (variant==='database') f.store.db={...f.store.db};
        const fresh=f.finance.loadExamQuarterEvidence();
        assert.equal(f.finance.getExamQuarterView().state,'LOADING');
        assert.equal(f.finance.getExamQuarterView().ledger,null);
        assert.equal(f.mock.ops.length,sent);
        barrier.release();
        assert.equal(await old,null);
        const view=await fresh;
        assert.equal(view.verifiedComplete,true);
        if (variant==='quarter') assert.deepEqual([view.period,view.ledger.count],['2027-Q1',0]);
        pass(`A changed ${variant} discards the old result and serializes behind the SDK`,view,f.mock);
    }

    for (const variant of ['quarter','account']) {
        const barrier=pause();
        const f=await setup(2,{page:async({docs,index})=>{if (index===1) await barrier.wait();return docs;}});
        let recovery, attempts=0;
        window.requestExamQuarterRefresh=(reason,options)=>{
            if (reason==='exam-sdk-drained') {
                attempts++;
                recovery=f.finance.loadExamQuarterEvidence(options);
            }
        };
        globalThis.setTimeout=(callback,delay,...args)=>nativeSetTimeout(callback,delay===20000?25:delay,...args);
        const old=f.finance.loadExamQuarterEvidence();
        await barrier.started;
        const failed=await old;
        incomplete(failed,'read-timeout');
        assert.equal(failed.sdkDraining,true);
        const sent=f.mock.ops.length;
        if (variant==='quarter') f.mock.month='2027-01';
        else {
            f.principal.uid='demo-next-admin';
            f.principal.sessionEpoch++;
            f.store.auth.currentUser={uid:f.principal.uid};
        }
        const queued=await f.finance.loadExamQuarterEvidence();
        incomplete(queued,'previous-read-pending');
        assert.equal(queued.ledger,null);
        assert.equal(f.mock.ops.length,sent);
        barrier.release();
        await new Promise(resolve=>nativeSetTimeout(resolve,1));
        assert.equal(attempts,1);
        const view=await recovery;
        assert.equal(view.verifiedComplete,true);
        assert.notEqual(view.contextKey,failed.contextKey);
        if (variant==='quarter') assert.deepEqual([view.period,view.ledger.count],['2027-Q1',0]);
        pass(`An expired SDK page cannot cross a changed ${variant}; the new scope retries once after drain`,view,f.mock);
        globalThis.setTimeout=nativeSetTimeout;
    }

    const f=await setup(1);
    const open=f.finance.loadExamQuarterEvidence();
    const report=f.finance.loadExamQuarterForReport(quarter,()=>{});
    const view=await open;
    const strictReport=await report;
    assert.equal(view.strictCompleteness,true);
    assert.equal(strictReport,view);
    assert.equal(strictReport.verifiedComplete,true);
    const readsAfterStrict=f.mock.ops.length;
    assert.equal(f.mock.ops.filter(op=>op.kind==='count').length,2);
    f.mock.month='2026-11';
    assert.equal(await f.finance.loadExamQuarterEvidence(),strictReport);
    assert.equal(f.mock.ops.length,readsAfterStrict);
    pass('Live report shares the interactive proof; same quarter reopens without reads',strictReport,f.mock);
    if (output) fs.writeFileSync(output,JSON.stringify({status:'PASS',runtimeSHA256:runtimeHash(source),cases},null,2)+'\n');
} catch (error) {
    if (output) fs.writeFileSync(output,JSON.stringify({status:'FAIL',runtimeSHA256:runtimeHash(source),cases,failure:String(error.stack||error)},null,2)+'\n');
    throw error;
} finally {
    globalThis.setTimeout=nativeSetTimeout;
}
