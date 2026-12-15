// Appended to the loopback R15.1 Chromium harness.
const a7Red = process.env.R13A7_EXPECT_RED === '1';
const a7Case = process.env.R13A7_PROOF;
const a7Belt = 'Đai trắng - Cấp 10';

async function a7Observe(page) {
    return page.evaluate(() => {
        const finance = window.FinanceService;
        const full = finance.getExamQuarterView();
        const ready = finance.getExamAutoSelectReadiness?.();
        const profile = window.getProfilesListenerMetrics();
        const button = document.getElementById('selectPaidExamStudents');
        return {
            period:full?.period, coveragePhase:full?.coveragePhase,
            fullState:full?.state, fullVerified:full?.verifiedComplete===true, fullQueryComplete:full?.queryComplete===true,
            expenseComplete:full?.queries?.find(query=>query.source==='exam-expense-month')?.complete,
            fullFailure:full?.readFailure, fullDraining:full?.sdkDraining===true,
            readiness:ready ? {ready:ready.ready,reason:ready.reason,revision:ready.evidenceRevision,
                paymentSourcesComplete:ready.paymentSourcesComplete,profilesComplete:ready.profilesComplete,
                issues:ready.paymentIssueCount,duplicates:ready.duplicateCount,count:ready.ledger?.count} : null,
            profilesComplete:profile.fullAuthorityComplete,profilesServerConfirmed:profile.authorityServerConfirmed,
            profilesFreshness:profile.authorityFreshness,profilesPendingWrites:profile.authorityHasPendingWrites,
            disabled:button.disabled,
            status:document.getElementById('examAutoSelectStatus').textContent,
            rows:[...document.querySelectorAll('#examList tr[data-exam-profile-id]')].map(row=>({
                id:row.dataset.examProfileId,label:row.cells[row.cells.length-2].textContent,
                paymentState:row.dataset.examPaymentState,
            })),
            selected:[...document.querySelectorAll('#examList input.exam-check:checked')].map(box=>box.value).sort(),
        };
    });
}
async function a7Monitor(page, waitForProfiles = true) {
    await page.waitForFunction(wait=> (!wait || window.getProfilesListenerMetrics?.().authorityServerConfirmed)
        && window.__store.transactionCoverage?.pageServerComplete && (window.__r151ListenerPaths||[])
            .some(record=>record.path.endsWith('/adminNotifications')),waitForProfiles);
    await page.evaluate(()=>{
        const calls=window.__a7Calls={};
        const observe=(owner,key)=>{
            calls[key]=0;
            const original=owner[key];
            if (typeof original==='function') owner[key]=function(...args){
                calls[key]++;
                return original.apply(this,args);
            };
        };
        observe(window,'requestExamQuarterRefresh');
        observe(window.FinanceService,'loadExamQuarterEvidence');
        for(const key of ['getDoc','getDocFromServer','getDocs','getDocsFromServer','getCountFromServer','onSnapshot',
            'writeBatch','runTransaction','setDoc','addDoc','updateDoc','deleteDoc']) observe(window._fb_init,key);
    });
}
async function a7Choose(page, allowed) {
    const before=await stats(page);
    const local=await page.evaluate(()=>({...window.__a7Calls}));
    if (allowed) await page.locator('#selectPaidExamStudents').tap();
    else assert.equal(await page.evaluate(()=>window.selectPaidStudents()),false);
    const delta=difference(before,await stats(page));
    const application=difference(local,await page.evaluate(()=>({...window.__a7Calls})));
    assert.deepEqual([...Object.values(delta),...Object.values(application)],Array(Object.keys(delta).length+Object.keys(application).length).fill(0));
    return {sdk:delta,application,selected:(await a7Observe(page)).selected};
}
function a7VerifyLabels(view, paidCount, status, unpaidCount) {
    assert.equal(view.rows.filter(row=>row.label.startsWith('Đã nộp (')).length,paidCount);
    assert.equal(view.rows.filter(row=>row.label===status).length,unpaidCount);
}
async function a7BrowserCase(device) {
    const {page}=device;
    assert.equal(count,12);
    await a7Monitor(page,a7Case!=='profiles-late');
    await page.evaluate(scenario=>{
        window.__r151HoldPageResult=entry=>{
            if (scenario==='payment-incomplete' && entry.source==='exam-period') {
                throw Object.assign(Error('Synthetic payment source error'),{code:'failed-precondition'});
            }
            if (entry.source!=='exam-expense-month') return;
            if (scenario==='expense-timeout' && !window.__a7ReleaseExpense) {
                return new Promise(resolve=>{window.__a7ReleaseExpense=resolve;});
            }
            throw Object.assign(Error('Synthetic expense source error'),{code:'failed-precondition'});
        };
    },a7Case);
    const before=await stats(page);
    await page.locator('#mobileNavMore').tap();
    await page.locator('#mobileMoreExam').tap();
    await page.locator('#exam_filter_belt').selectOption(a7Belt);
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='PARTIAL',undefined,{timeout:50000});
    if(a7Case==='expense-timeout') await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.sdkDraining===true);
    const initialSdk=await stats(page);
    if(a7Case==='profiles-late') {
        await page.waitForFunction(()=>window.__a7ReleaseProfiles && window.FinanceService.getExamAutoSelectReadiness()?.reason==='profiles-loading');
        assert(await page.locator('#selectPaidExamStudents').isDisabled());
        const prior=await a7Observe(page);
        const checkpointReads=()=>page.evaluate(()=>window.__r151Reads.filter(row=>row.kind==='checkpoint').length);
        const beforeCheckpoint=await checkpointReads();
        await page.evaluate(()=>window.__a7ReleaseProfiles());
        await page.waitForFunction(()=>window.getProfilesListenerMetrics()?.authorityServerConfirmed
            && !document.getElementById('selectPaidExamStudents').disabled);
        assert.deepEqual(difference(initialSdk,await stats(page)),difference(initialSdk,initialSdk));
        const checkpointDelta=await checkpointReads()-beforeCheckpoint;
        assert.equal(checkpointDelta,0);
        proof.a7Profiles={before:prior,after:await a7Observe(page),sdk:difference(initialSdk,await stats(page)),checkpointDelta};
    }

    await page.waitForFunction(red=>document.getElementById('selectPaidExamStudents').disabled===red,a7Red||a7Case==='payment-incomplete');
    const observed=await a7Observe(page);
    assert.equal(observed.fullVerified,false);
    assert.equal(observed.fullQueryComplete,false);
    assert.equal(observed.profilesComplete,true);
    if (a7Case==='payment-incomplete') {
        assert.equal(observed.readiness.ready,false);
        assert(observed.rows.every(row=>row.label.startsWith('Đang đối soát phiếu thu')||row.label.startsWith('Chưa đối soát xong')));
    } else if (a7Red) {
        a7VerifyLabels(observed,3,'Chưa đóng phí',9);
        assert.equal(observed.disabled,true);
        assert.equal(observed.readiness,null);
    } else {
        assert.equal(observed.expenseComplete,false);
        assert.equal(observed.readiness.ready,true);
        assert.equal(observed.readiness.paymentSourcesComplete,true);
        a7VerifyLabels(observed,3,'Chưa đóng lệ phí thi',9);
    }
    const action=await a7Choose(page,!observed.disabled);
    assert.deepEqual(action.selected, observed.disabled?[]:['quick','race','scale-0002']);
    let recovery;
    if (a7Case==='expense-timeout') {
        const beforeRetry=await stats(page);
        await page.evaluate(()=>window.__a7ReleaseExpense());
        await page.waitForFunction(revision=>{
            const view=window.FinanceService.getExamQuarterView();
            const payment=window.FinanceService.getExamAutoSelectReadiness();
            return !view.sdkDraining && payment.ready && payment.evidenceRevision!==revision;
        },observed.readiness.revision);
        recovery={sdk:difference(beforeRetry,await stats(page)),state:await a7Observe(page)};
        assert.equal(recovery.state.fullVerified,false);
        assert.deepEqual(recovery.state.selected,[]);
    }
    if (a7Case==='profiles-late') {
        const canConfirm=await page.evaluate(()=>{
            const selection=window.ExamRoster.getSelection();
            return selection.canUse(selection.ids);
        });
        assert(canConfirm);
        await page.locator('#btnBatchUpgrade').tap();
        await page.waitForFunction(ids=>ids.every(id=>window.__store.profiles[id]?.belt==='Đai trắng 1 vạch - Cấp 9')
            && window.__examUpgradeInFlight!==true,action.selected);
        const changed=await Promise.all(action.selected.map(id=>sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'profiles',id))));
        const receiptQuery=sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('examPeriod','==',period));
        const physicalReceipts=(await sdk.getCountFromServer(receiptQuery)).data().count;
        assert.deepEqual(changed.map(doc=>doc.data().belt),Array(3).fill('Đai trắng 1 vạch - Cấp 9'));
        assert.equal(physicalReceipts,3);
        proof.a7Upgrade={profiles:3,physicalReceipts,reportRemainedPartial:!(await a7Observe(page)).fullVerified};
        assert(proof.a7Upgrade.reportRemainedPartial);
    }
    assert.deepEqual(device.errors,[]);
    proof.a7={fixture:a7Case,viewport:'390×844',observed,opening:difference(before,initialSdk),action,recovery};
    report('R13-A7 payment readiness while the full report is partial', {scenario:a7Case,state:observed.fullState,enabled:!observed.disabled,selected:action.selected.length});
}

async function a7Scale(device) {
    const {page}=device;
    await a7Monitor(page);
    await page.locator('#exam_filter_belt').selectOption(belt);
    await page.waitForFunction(()=>!document.getElementById('selectPaidExamStudents').disabled);
    const started=performance.now();
    const action=await a7Choose(page,true);
    const selected=await page.evaluate(()=>window.ExamRoster.getSelection().ids);
    assert.deepEqual(selected.slice().sort(),Array.from({length:count-1},(_,i)=>idFor(i)).sort());
    const read=await a7Observe(page);
    assert.equal(read.fullVerified,true);
    assert.equal(read.readiness.count,1500);
    assert.equal(read.rows.length,40);
    proof.a7Scale={profiles:count,physicalReceipts:proof.independentServerCount,ledgerCount:read.readiness.count,
        selectedCount:selected.length,viewport:'390×844',visibleRows:read.rows.length,
        delta:action,measureMs:Math.round(performance.now()-started)};
    report('R13-A7 scale: all eligible paid athletes selected across pages',proof.a7Scale);
}
