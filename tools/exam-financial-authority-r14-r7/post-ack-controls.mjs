import assert from 'node:assert/strict';

export async function provePostAck({ info, sdk, db, period, club, mode }) {
    const { page } = info;
    await page.bringToFront();
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete===true);
    await page.evaluate(() => {
        const profile='wide';
        const finance=window.FinanceService, sdk=window._fb_init;
        const trace=window.__r7AckTrace={marks:[], faultsLeft:2, armed:false};
        const mark=(event,details={})=>trace.marks.push({event,ms:performance.now(),...details});
        const visiblePaid=()=>document.querySelector('#examList [data-exam-profile-id="wide"]')?.dataset.examPaymentState==='PAID';
        window.__r7RefreshState=() => {
            const view=finance.getExamQuarterView();
            return {state:view.state,paid:!!view.ledger?.byProfile[profile],domPaid:visiblePaid(),
                retained:!!view.retainedEvidence, loadedAt:view.loadedAt ?? null,
                lastSuccessfulReadAt:view.lastSuccessfulReadAt ?? null, lastAttemptAt:view.lastAttemptAt ?? null,
                freshnessState:view.freshnessState ?? null, queries:view.queries ?? []};
        };
        const tx=sdk.writeBatch;
        sdk.writeBatch=(...args)=>{
            const batch=tx(...args), set=batch.set.bind(batch), commit=batch.commit.bind(batch);
            let collect=false;
            batch.set=(ref,...rest)=>{ if(ref.path.endsWith('/participants/'+profile)) collect=true; return set(ref,...rest); };
            batch.commit=async (...commitArgs)=>{
                const result=await commit(...commitArgs);
                if(collect){trace.armed=true;mark('primary-ack');}
                return result;
            };
            return batch;
        };
        const getDocs=sdk.getDocsFromServer;
        sdk.getDocsFromServer=async (query,...rest)=>{
            const segments=query?._query?.path?.segments || [];
            if (!trace.armed || segments.at(-1)!=='transactions') return getDocs(query,...rest);
            mark('query-start');
            if(trace.faultsLeft>0) {
                trace.faultsLeft--;
                mark('controlled-sdk-unavailable');
                throw Object.assign(new Error('Synthetic post-ACK transient query failure'), {code:'unavailable'});
            }
            return getDocs(query,...rest);
        };
        const load=finance.loadExamQuarterEvidence;
        finance.loadExamQuarterEvidence=function(options) {
            const promise=load.call(this,options);
            void promise.then(view=>{
                if(trace.armed && view) mark('evidence-ready',{state:view.state,
                    retained:!!view.retainedEvidence,hasNewPaid:!!view.ledger?.byProfile[profile],
                    lastSuccessfulReadAt:view.lastSuccessfulReadAt ?? null,loadedAt:view.loadedAt ?? null,
                    queries:view.queries ?? []});
            });
            return promise;
        };
        const request=window.requestExamQuarterRefresh;
        window.requestExamQuarterRefresh=(reason,...rest)=>{
            if(trace.armed) mark('refresh-request',{reason});
            // Isolate the ACK trigger. The separately exercised full business runner keeps both triggers.
            if(reason==='exam-remote-receipt-change') return;
            return request(reason,...rest);
        };
        const render=window.renderExamList;
        window.renderExamList=(...args)=>{
            render(...args);
            if(trace.armed && visiblePaid() && !trace.marks.some(entry=>entry.event==='roster-paid')) mark('roster-paid');
        };
    });

    const before = await page.evaluate(()=>window.__r7RefreshState());
    await page.locator('#examList [data-exam-profile-id="wide"]').getByRole('button',{name:'Thu phí'}).click();
    await page.waitForFunction(()=>window.__examTestToasts.some(message=>message.includes('Đã thu lệ phí thi cho Demo 430')));
    await page.waitForFunction(()=>window.__r7AckTrace.marks.filter(row=>row.event==='controlled-sdk-unavailable').length===2);

    // Read the persisted Committed value separately from page state.
    const path = sdk.doc(db,'clubs',club,'examObligations',period,'participants','wide');
    const claim = await sdk.getDocFromServer(path);
    assert(claim.exists() && !claim.metadata.fromCache && !claim.metadata.hasPendingWrites);
    const tx = await sdk.getDocFromServer(sdk.doc(db,'clubs',club,'transactions',claim.data().receiptId));
    assert(tx.exists() && tx.data().examPeriod===period && tx.data().profileId==='wide');
    assert.equal(tx.data().examAmount,claim.data().amount);
    assert.equal(tx.data().examWriteRevision,claim.data().authorityRevision);
    const persisted = {claim:claim.id,receipt:tx.id,amount:claim.data().amount,quarter:period};
    let failed=null, cachedRetry=null;
    if(mode==='baseline') {
        await page.waitForFunction(()=>window.__r7AckTrace.marks.some(row=>row.event==='evidence-ready' && row.retained));
        failed=await page.evaluate(()=>window.__r7RefreshState());
        assert.equal(failed.state,'PARTIAL');
        assert.equal(failed.retained,true);
        assert.equal(failed.domPaid,false);
        cachedRetry=await page.evaluate(async()=>{
            const calls=window.__r7AckTrace.marks.filter(row=>row.event==='query-start').length;
            const state=await window.FinanceService.loadExamQuarterEvidence();
            return {state:state.state, extraQueries:window.__r7AckTrace.marks.filter(row=>row.event==='query-start').length-calls};
        });
        assert.deepEqual(cachedRetry,{state:'PARTIAL',extraQueries:0});
        await page.evaluate(()=>window.requestExamQuarterRefresh('controlled-manual-reload',{refresh:true,afterPending:true}));
    }
    await page.waitForFunction(()=>window.__r7RefreshState().domPaid===true);
    const after=await page.evaluate(()=>window.__r7RefreshState());
    const marks=await page.evaluate(()=>window.__r7AckTrace.marks);
    const ack=marks.find(mark=>mark.event==='primary-ack').ms;
    const requested=marks.find(mark=>mark.event==='refresh-request' && mark.reason==='exam-collection-ack').ms;
    const query=marks.find(mark=>mark.event==='query-start').ms;
    const ready=marks.find(mark=>mark.event==='evidence-ready' && mark.hasNewPaid).ms;
    const render=marks.find(mark=>mark.event==='roster-paid').ms;
    const decision = await page.evaluate(async()=> (await window.FinanceService.resolveExamPaymentForWrite({
        studentName:'wide',amount:300000})).status);
    assert.equal(decision,'PAID');
    assert.equal(after.state,'COMPLETE');
    assert.deepEqual(info.errors,[]);
    return {mode, viewport:430, before, failed, cachedRetry, after, marks, persisted, duplicateDecision:decision,
        timingsMs:{ackToRefreshRequest:requested-ack,refreshRequestToQueryStart:query-requested,
            queryStartToEvidenceReady:ready-query,evidenceReadyToDOM:render-ready}};
}
