const variant=process.env.R15_VARIANT;
const baseline=variant==='baseline';
const measureCount=Number(process.env.R15_MEASURE_PROFILES || 0);
assert([0,100,1500].includes(measureCount));
proof.variant=variant;
proof.runtimeSHA256=process.env.R15_RUNTIME_SHA;
proof.openedWorkbooks=[];
const ref=(...segments)=>sdk.doc(operatorDb,'clubs',club,...segments);
const logs=() => sdk.getDocsFromServer(sdk.collection(operatorDb,'clubs',club,'examObligations',period,'cancellations'));
const receiptIds={quick:'r15-oct-single',race:'r15-identical-name',form:'r15-tuition-exam',mixed:'r15-bundle-650',crossInventory:'r15-bundle-extra'};
const eligible=Object.keys(receiptIds);
const withoutMarker=({examCancellationR15,...rest})=>rest;
const startWrite=300000;
const fee=250000;
const examExpense=45000;
const tuitionMonths=['2026-10','2026-11','2026-12'];
const quarterDate={quick:'2026-10-06',race:'2026-11-10',form:'2026-12-01',mixed:'2026-12-02',crossInventory:'2026-12-02'};
const milestones=[...eligible,'legacy'];
const devices=[];

async function seedCancellationFixtures(first,second,closenessUsers) {
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), batch=sdk.writeBatch(db);
        const root=sdk.doc(db,'clubs',club);
        for (const [uid,role,clubId,status] of [[first.uid,'admin',club,'active'],[second.uid,'admin',club,'active'],
            ...closenessUsers]) {
            batch.set(sdk.doc(db,'users',uid),{role,clubId,status,branch:'CS1'});
        }
        batch.set(root,{clubName:'CLB Demo R15',expiryDate:'2030-12-31',accountStatus:'active',examEnabled:true,examCancellationR15:'test-only'});
        batch.set(sdk.doc(root,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(root,'settings','exam_export_checkpoint_r15'),{
            schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp(),
        });
        batch.set(sdk.doc(root,'settings','general'),{examFee:fee});
        batch.set(sdk.doc(root,'settings','inventory_stats'),{'Võ phục|||M_balance':7,'Võ phục|||M_out':3});
        batch.set(sdk.doc(root,'inventory','r15-sale'),{desc:'Demo stock link',category:'Võ phục',size:'M',type:'Xuất bán',
            qty:1,date:'2026-12-02',amount:100000,branch:'CS1',unpaid:false});
        batch.set(sdk.doc(root,'inventory','r15-debt'),{desc:'Demo debt link',category:'Võ phục',size:'M',type:'Xuất bán',
            qty:1,date:'2026-11-02',amount:20000,branch:'CS1',unpaid:false});
        for (const id of milestones) {
            batch.set(sdk.doc(root,'profiles',id),{profileId:id,displayName:['quick','race'].includes(id)?'Demo Tên Trùng':`Demo ${id}`,
                status:'active',branch:'CS1', belt:'Đai vàng - Cấp 7',joinDate:'2026-10-01',tuitionFee:100000,
                paidUntil:'2026-12',paidMonths:tuitionMonths});
        }
        batch.set(sdk.doc(root,'transactions','r15-legacy-cancelled'),{type:'Lệ phí thi',amount:250000,date:'2026-12-01',
            branch:'CS1',txMonth:'2026-12',examPeriod:period,examTitle:'Thi Quý 4/2026',profileId:'legacy',examPaidCancelled:true});
        batch.set(sdk.doc(root,'transactions','r15-expense'),{type:'Chi phí kỳ thi',amount:examExpense,date:'2026-12-01',
            branch:'CS1',txMonth:'2026-12',examPeriod:period,description:'Chi phí thử nghiệm'});
        batch.set(sdk.doc(root,'examObligations','2027-Q1'),{
            phase:'ACTIVE',schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',period:'2027-Q1',
            revision:'demo-next-quarter',historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{} });
        await batch.commit();
        for (let offset=milestones.length;offset<measureCount;offset+=350) {
            const part=sdk.writeBatch(db);
            for (let index=offset;index<Math.min(offset+350,measureCount);index++) {
                const name='demo-scale-'+String(index).padStart(4,'0');
                part.set(sdk.doc(root,'profiles',name),{profileId:name,displayName:'Demo scale '+index,
                    status:'active',branch:'CS1',belt:'Đai vàng - Cấp 7',joinDate:'2026-10-01',tuitionFee:100000,paidUntil:'2026-12'});
            }
            await part.commit();
        }
    });
    let revision;
    if (measureCount) {
        revision='demo-measurement-authority';
        await env.withSecurityRulesDisabled(context=>sdk.setDoc(sdk.doc(context.firestore(),'clubs',club,'examObligations',period),{
            phase:'ACTIVE',schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',period,revision,
            historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{} }));
    } else {
        const certified=await certifyExamQuarter({db:operatorDb,sdk,clubId:club,period,operatorUid:'r9-test-observer'});
        assert.equal(certified.certificate.phase,'ACTIVE');
        revision=certified.certificate.revision;
    }
    const admin=env.authenticatedContext(first.uid).firestore();
    for (const profileId of eligible) {
        const date=quarterDate[profileId];
        const txMonth=date.slice(0,7);
        const details={date,txMonth,branch:'CS1',profileId,examPeriod:period,examWriteRevision:revision,examTitle:'Thi Quý 4/2026',
            currentBeltAtPayment:'Đai vàng - Cấp 7',examTargetBelt:'Đai xanh lá - Cấp 6',examAmount:fee,
            description:`Phiếu demo ${profileId}`,timestamp:Date.parse(date),accountingMonths:[txMonth],primaryAccountingMonth:txMonth};
        let charge={...details,type:'Lệ phí thi',amount:fee};
        if (profileId==='form') charge={...details,type:'Học phí + Lệ phí thi',amount:startWrite+fee,tuitionAmount:startWrite,
            paymentMonth:'2026-10',packageMonths:tuitionMonths,accountingMonths:tuitionMonths};
        if (['mixed','crossInventory'].includes(profileId)) {
            const components=[{kind:'tuition',type:'Học phí',amount:startWrite,month:'2026-10',packageMonths:tuitionMonths,branch:'CS1'},
                {kind:'exam',type:'Lệ phí thi',amount:fee,month:txMonth,examPeriod:period,profileId,branch:'CS1'},
                {kind:'inventory',type:'Kho',amount:100000,month:txMonth,relatedInvId:'r15-sale',branch:'CS1'}];
            if (profileId==='crossInventory') components.push(
                {kind:'inventoryDebt',type:'Thu nợ kho',amount:20000,month:txMonth,relatedInvId:'r15-debt',branch:'CS1'},
                {kind:'other',type:'Thu khác',amount:30000,month:txMonth,branch:'CS1'});
            charge={...details,type:'Thu gộp',paymentKind:'bundle',amount:components.reduce((n,p)=>n+p.amount,0),
                paymentMonth:'2026-10',accountingMonths:tuitionMonths,components,relatedInvId:'r15-sale'};
        }
        const id=receiptIds[profileId];
        const batch=sdk.writeBatch(admin);
        batch.set(sdk.doc(admin,'clubs',club,'transactions',id),encodeFinancialDocument(charge));
        batch.set(sdk.doc(admin,'clubs',club,'examObligations',period,'participants',profileId),{receiptId:id,amount:fee,origin:'payment',authorityRevision:revision});
        await batch.commit();
    }
    return revision;
}

async function snapshotData() {
    const entries=[...eligible.map(id=>['receipt:'+id,txRef(receiptIds[id])]),
        ...eligible.map(id=>['claim:'+id,claim(id)]),
        ...milestones.map(id=>['profile:'+id,profileRef(id)]),
        ['legacy',txRef('r15-legacy-cancelled')],['expense',txRef('r15-expense')],['stock',ref('settings','inventory_stats')],
        ['sale',ref('inventory','r15-sale')],['debt',ref('inventory','r15-debt')]];
    return Object.fromEntries(await Promise.all(entries.map(async ([key,doc])=>[key,(await sdk.getDocFromServer(doc)).data()])));
}

function verifySameAccounting(before,after) {
    for (const [name,stored] of Object.entries(after)) {
        assert.deepEqual(name.startsWith('receipt:') || name.startsWith('claim:') ? withoutMarker(stored) : stored,before[name],name);
    }
}

async function workbook(page, periodValue, type='quarter') {
    await page.evaluate(({type,periodValue})=>{
        window.openExcelExportModal();
        document.getElementById('excel_year').value='2026';
        document.getElementById('excel_periodType').value=type;
        window.updateExcelPeriodOptions();
        document.getElementById('excel_periodValue').value=periodValue;
    },{type,periodValue});
    const pending=page.waitForEvent('download',{timeout:35000});
    await page.evaluate(()=>window.executeExcelExport());
    const download=await pending;
    return openWorkbook(download,`${variant}-${type}-${periodValue}-${proof.openedWorkbooks.length}.xlsx`);
}

async function openWorkbook(download,name) {
    const bytes=fs.readFileSync(await download.path());
    fs.writeFileSync(path.join(path.dirname(output),name),bytes);
    const book=readXlsx.read(bytes,{type:'buffer'});
    proof.openedWorkbooks.push({file:name,bytes:bytes.length,sheets:book.SheetNames});
    return Object.fromEntries(book.SheetNames.map(key=>[key,readXlsx.utils.sheet_to_json(book.Sheets[key],{header:1,defval:''})]));
}

async function verified(page) {
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete===true);
}
async function activeRows(page) {
    return page.evaluate(()=>{
        const view=window.FinanceService.getExamQuarterView();
        return {count:view.ledger.count,active:view.ledger.revenue,recorded:view.ledger.recordedRevenue ?? view.ledger.revenue,
            cancelled:view.ledger.cancelledAmount ?? 0,expenses:view.ledger.expenseTotal};
    });
}

async function sdkCounters(page) {
    return page.evaluate(() => ({...window.__r15Sdk,activeListeners:window.getListenerMetrics?.().activeCount ?? null}));
}

async function measure(page,label,fn) {
    const before=await sdkCounters(page), start=performance.now();
    const result=await fn();
    const ms=Math.round(performance.now()-start);
    const after=await sdkCounters(page);
    const pages=after.queries.slice(before.queries.length);
    const trace={label,ms,pointCalls:after.pointCalls-before.pointCalls,queryCalls:after.serverQueryCalls-before.serverQueryCalls,
        legacyPointCalls:after.legacyPointCalls-before.legacyPointCalls,legacyQueryCalls:after.legacyQueryCalls-before.legacyQueryCalls,
        confirmedQueryDocuments:pages.reduce((a,b)=>a+b,0),
        transactionAttempts:after.transactions.slice(before.transactions.length),listenerStarts:after.snapshots-before.snapshots,
        activeListeners:after.activeListeners};
    (proof.measurements ||= []).push(trace);
    return result;
}

async function measureCancellationRuns(info) {
    const {page}=info;
    proof.profiles=measureCount;
    proof.activeProfilesObserved=await page.evaluate(()=>Object.keys(window.__store.profiles).length);
    for (const profileId of ['quick','form','mixed']) {
        const cancel=options=>page.evaluate(({profileId,receiptId,options})=>window.FinanceService.cancelExamPayment({
            receiptId,profileId,period:options.period||'2026-Q4',reason:'Demo đo tác vụ'}).then(value=>value.status,error=>error.code),
        {profileId,receiptId:receiptIds[profileId],options});
        assert.equal(await measure(page,'quarter-mismatch',()=>cancel({period:'2027-Q1'})),baseline?'exam/cancel-held':'exam/cancel-context');
        const status=await measure(page,baseline?'baseline-held':'confirmed-cancel',()=>cancel({}));
        assert.equal(status,baseline?'exam/cancel-held':'CANCELLED');
        if (!baseline) {
            await measure(page,'post-commit-view',async()=>{
                await page.waitForFunction(id=>window.FinanceService?.getExamQuarterView()?.ledger?.cancelledByProfile?.[id] &&
                    window.FinanceService.getExamQuarterView().verifiedComplete,profileId);
            });
            assert.equal(await measure(page,'repeat-confirmation',()=>cancel({})),'ALREADY_CANCELLED');
        }
    }
    await measure(page,'export-workbook',()=>workbook(page,'4'));
    report('Actual browser, confirmed trial measurements and successful XLSX');
}

try {
    const [first,second]=await Promise.all([register('r15-admin'),register('r15-peer')]);
    const accounts=[['owner','owner',club,'active'],['viewer','viewer',club,'active'],['coach','coach',club,'active'],
        ['outsider','admin','wrong-demo-club','active'],['disabled','admin',club,'disabled'],['platform','super_admin','', 'active']];
    const revision=await seedCancellationFixtures(first,second,accounts);
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
        '--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
    let predecessorRoot = process.env.R15_PREDECESSOR;
    const origin=await serve(process.cwd(), request => request.headers['x-demo-r14-tab']==='yes' && predecessorRoot
        ? predecessorRoot : process.cwd());
    const desktop=await enter(origin,first,measureCount?390:1280);
    devices.push(desktop);
    await desktop.page.bringToFront();
    if (measureCount) await measure(desktop.page,'exam-tab-verified',async()=>{await openExam(desktop);await verified(desktop.page);});
    else { await openExam(desktop); await verified(desktop.page); }
    const endpoint=await desktop.page.evaluate(()=>({project:window.__store.db.app.options.projectId,
        firestore:window.__store.db._getSettings().host,auth:window._fb_init.getAuth().emulatorConfig?.host,
        origin:location.origin}));
    assert.equal(endpoint.project,projectId);
    assert.equal(endpoint.firestore,firestoreAddress);
    assert.match(endpoint.auth,/^127\.0\.0\.1$/u);
    assert.match(endpoint.origin,/^http:\/\/127\.0\.0\.1:/u);
    proof.endpoints=endpoint;
    proof.before=await activeRows(desktop.page);
    assert.equal(proof.before.active,eligible.length*fee);
    const preserved=await snapshotData();
    proof.rawBefore=preserved;
    if (measureCount) await measureCancellationRuns(desktop);
    else {
    const oldBook=await workbook(desktop.page,'4');
    const cashLabel='THU TIỀN LỆ PHÍ THI';
    const feeLabel='THU LỆ PHÍ THI';
    const totals=book=>[cashLabel,feeLabel].map(label=>book['1. Tong Quan'].find(r=>r[0]===label)[2]);
    assert.deepEqual(totals(oldBook),[baseline ? 1000000 : (eligible.length+1)*fee,eligible.length*fee]);
    if (baseline) {
        assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Hủy',exact:true}).isDisabled(),true);
        const held=await desktop.page.evaluate(async ()=>{
            try { await window.FinanceService.cancelExamPayment({ receiptId:'r15-oct-single', profileId:'quick',period:'2026-Q4',reason:'Demo' }); }
            catch (e) { return e.code; }
        });
        assert.equal(held,'exam/cancel-held');
        await assert.rejects(logs,{code:'permission-denied'});
        await env.withSecurityRulesDisabled(async context=>{
            const audit=sdk.collection(context.firestore(),'clubs',club,'examObligations',period,'cancellations');
            assert.equal((await sdk.getDocsFromServer(audit)).size,0);
        });
        verifySameAccounting(preserved,await snapshotData());
        const cash=oldBook['2. Thu Chi'];
        assert(!cash.some(r=>r.includes('r15-bundle-650')));
        assert(!cash.some(r=>r.includes('r15-bundle-extra')));
        report('R14 disabled action, service hold and cash sheet bypass of two stock-linked bundles',{held,cash:totals(oldBook)});
    } else {
        const mobile=await enter(origin,second,390);
        devices.push(mobile);
        await mobile.page.bringToFront();
        await openExam(mobile);
        await verified(mobile.page);
        let oldUi;
        if (process.env.R15_PREDECESSOR) {
            oldUi=await enter(origin,first,1280,{predecessor:true});
            devices.push(oldUi);
            await oldUi.page.bringToFront();
            await openExam(oldUi);
            await verified(oldUi.page);
            assert.equal(new URL(oldUi.page.url()).origin,new URL(desktop.page.url()).origin);
            assert.equal(await row(oldUi.page,'quick').getAttribute('data-exam-payment-state'),'PAID');
            const [sheet]=await Promise.all([oldUi.page.waitForEvent('download'),oldUi.page.evaluate(()=>window.exportExamPaidList())]);
            const beforeBook=await openWorkbook(sheet,'r14-before-cancel.xlsx');
            assert.equal(beforeBook.DS_ToanBo.filter(r=>r.includes('Demo Tên Trùng')).length,2);
            await oldUi.page.evaluate(async () => {
                const write=window.XLSX.writeFile;
                window.XLSX.writeFile=(...args)=>{ window.__finishOldWorkbook=()=>write(...args); };
                try { await window.exportExamPaidList(); }
                finally { window.XLSX.writeFile=write; }
            });
            assert.equal(await oldUi.page.evaluate(()=>typeof window.__finishOldWorkbook),'function');
        }
        await desktop.page.bringToFront();
        const openCancel = (device,id)=>row(device.page,id).getByRole('button',{name:'Hủy ghi nhận',exact:true});
        assert.equal(await openCancel(desktop,'legacy').count(),0);
        const runCancel = (device,profileId)=>device.page.evaluate(({profileId,id})=>window.FinanceService.cancelExamPayment({profileId,receiptId:id,
            period:'2026-Q4',reason:'Demo: đối chiếu đăng ký'}),{profileId,id:receiptIds[profileId]});
        const beforeClicks=await desktop.page.evaluate(()=>window.__r15Sdk.transactions.length);
        await openCancel(desktop,'quick').click();
        await row(desktop.page,'quick').locator('xpath=.').waitFor({state:'visible'});
        await desktop.page.waitForFunction(()=>document.querySelector('[data-exam-profile-id="quick"]')?.dataset.examPaymentState==='CANCELLED');
        const firstAudit=(await sdk.getDocFromServer(ref('examObligations',period,'cancellations',receiptIds.quick))).data();
        assert.equal(firstAudit.actorUid,first.uid);
        assert(desktop.prompts.some(s=>s.includes('r15-oct-single')&&s.includes('Demo Tên Trùng')));
        assert.equal(await row(desktop.page,'race').getAttribute('data-exam-payment-state'),'PAID');
        const live=await activeRows(desktop.page);
        assert.deepEqual(live,{count:eligible.length-1,active:(eligible.length-1)*fee,recorded:eligible.length*fee,cancelled:fee,expenses:examExpense});
        report('Standalone cancellation UI and duplicate-name identity',{before:proof.before,after:live,tx:await desktop.page.evaluate(i=>window.__r15Sdk.transactions.slice(i),beforeClicks)});
        const blocked=await desktop.page.evaluate(async ()=>{
            try { await window.FinanceService.requireExamUnpaidForWrite({studentName:'quick', examTitle:'Thi Quý 4/2026',amount:250000}); }
            catch(error) { return error.code; }
        });
        assert.equal(blocked,'exam/cancelled-claim');

        if (oldUi) {
            await oldUi.page.bringToFront();
            const [pendingDownload]=await Promise.all([oldUi.page.waitForEvent('download'),oldUi.page.evaluate(()=>window.__finishOldWorkbook())]);
            const pendingList=await openWorkbook(pendingDownload,'r14-workbook-started-before-cancel.xlsx');
            assert.equal(pendingList.DS_ToanBo.filter(r=>r.includes('Demo Tên Trùng')).length,2);
            assert.equal(await row(oldUi.page,'quick').getAttribute('data-exam-payment-state'),'PAID');
            const status=await oldUi.page.evaluate(()=>window.FinanceService.requireExamUnpaidForWrite({studentName:'quick',examTitle:'Thi Quý 4/2026',amount:250000}));
            assert.equal(status.status,'PAID');
            const [download]=await Promise.all([oldUi.page.waitForEvent('download'),oldUi.page.evaluate(()=>window.exportExamPaidList())]);
            const oldList=await openWorkbook(download,'r14-live-after-r15-cancel.xlsx');
            assert.equal(oldList.DS_ToanBo.filter(r=>r.includes('Demo Tên Trùng')).length,2);
            await oldUi.context.setOffline(true);
            let offlineDownloads=0;
            oldUi.page.on('download',()=>offlineDownloads++);
            await oldUi.page.evaluate(()=>window.exportExamPaidList());
            assert.equal(offlineDownloads,0);
            assert.equal(await row(oldUi.page,'quick').getAttribute('data-exam-payment-state'),'PAID');
            report('R14 opened before cancellation still exports the original receipt as paid when online',{
                openedBeforeCancel:true,collectionState:status.status,rowsWithDuplicateName:2,
                sameOrigin:true,workbookPreparedBeforeCancelRowsWithDuplicateName:2,profileId:'quick',receiptId:receiptIds.quick,
                oldWorkbookTotals:oldList.DS_ToanBo[2][0],cacheShowsOldPaid:true,offlineDownloads,releaseHold:true,
                predecessorSHA256:process.env.R15_PREDECESSOR_SHA});
            predecessorRoot = process.cwd();
            await oldUi.context.setOffline(false);
            await oldUi.page.reload();
            await oldUi.page.waitForFunction(()=>window.__verifiedAuthContextState?.ready && window.__store?.profiles?.quick);
            const release = JSON.parse(fs.readFileSync('public/js/core/exam-export-release.json','utf8')).release;
            assert.equal(await oldUi.page.locator('meta[name="a9r18-exam-export-release"]').getAttribute('content'),release);
            const newEntry = await oldUi.page.locator('script[src*="js/main.js"]').getAttribute('src');
            assert.equal(new URL(newEntry,origin).searchParams.get('v'),release);
            await openExam(oldUi);
            await verified(oldUi.page);
            assert.equal(await row(oldUi.page,'quick').getAttribute('data-exam-payment-state'),'CANCELLED');
            const [newDownload]=await Promise.all([oldUi.page.waitForEvent('download'),oldUi.page.evaluate(()=>window.exportExamPaidList())]);
            const currentList=await openWorkbook(newDownload,'r151-reloaded-after-cancel.xlsx');
            assert.equal(currentList.DS_ToanBo.filter(r=>r.includes('Demo Tên Trùng')).length,1);
            report('Reload at the same origin on the updated runtime excludes the cancelled receipt',{
                runtimeSHA256:proof.runtimeSHA256,rowsWithDuplicateName:1,state:'CANCELLED',receiptId:receiptIds.quick,
                newWorkbookTotals:currentList.DS_ToanBo[2][0]});
            await oldUi.page.evaluate(()=>window.switchTab('tx'));
            await oldUi.page.waitForFunction(()=>!document.getElementById('tab_exam').classList.contains('active'));
            await openExam(oldUi);
            await verified(oldUi.page);
            const [reopenedDownload]=await Promise.all([oldUi.page.waitForEvent('download'),oldUi.page.evaluate(()=>window.exportExamPaidList())]);
            const reopenedList=await openWorkbook(reopenedDownload,'r151-reopened-after-cancel.xlsx');
            assert.deepEqual(reopenedList.DS_ToanBo,currentList.DS_ToanBo);
            assert.equal(await row(oldUi.page,'quick').getAttribute('data-exam-payment-state'),'CANCELLED');
            report('Reopening Exam on the updated runtime preserves the four valid registrations',{
                profileId:'quick',receiptId:receiptIds.quick,workbookTotals:reopenedList.DS_ToanBo[2][0]});
            await oldUi.context.close();
        }

        await desktop.page.bringToFront();
        const two=await Promise.all([runCancel(desktop,'form'),runCancel(mobile,'form')]);
        assert.equal(two.filter(r=>r.status==='CANCELLED').length,1);
        assert.equal(two.filter(r=>r.status==='ALREADY_CANCELLED').length,1);
        assert.equal((await logs()).size,2);
        report('Concurrent cancellation of Tuition and Exam receipt is idempotent',{statuses:two.map(r=>r.status)});

        await verified(desktop.page);
        await desktop.page.evaluate(()=>{
            const real=window._fb_init.runTransaction;
            window._fb_init.runTransaction=async(...args)=>{
                const result=await real(...args);
                if (result?.status==='CANCELLED') throw Object.assign(Error('Demo ACK lost'),{code:'unavailable'});
                return result;
            };
        });
        const mixedStart=(await sdkCounters(desktop.page)).transactions.length;
        const [recovered,repeatClick]=await Promise.all([runCancel(desktop,'mixed'),runCancel(desktop,'mixed')]);
        assert.equal(recovered.recoveredAck,true);
        assert.deepEqual(repeatClick,recovered);
        assert.equal((await sdkCounters(desktop.page)).transactions.length,mixedStart+1);
        assert.equal((await logs()).size,3);
        const updated=await snapshotData();
        verifySameAccounting(preserved,updated);
        assert.equal(updated['receipt:mixed'].amount,650000);
        assert.deepEqual(updated['receipt:mixed'].paymentPartsR14,preserved['receipt:mixed'].paymentPartsR14);
        report('Same-page duplicate call shares the flight and lost ACK is reconciled',{recovered,receiptTotal:updated['receipt:mixed'].amount});

        await mobile.page.bringToFront();
        await mobile.page.locator('#examQuarterRefresh').tap();
        await verified(mobile.page);
        await mobile.page.evaluate(()=>{
            let started=false;
            window.__r15PauseTransactionReads=() => {
                if (started) return;
                started=true;
                return new Promise(resolve=>{window.__r15ResumeRead=resolve;});
            };
        });
        const changedQuarter=runCancel(mobile,'crossInventory').then(result=>({result}),error=>({error:String(error.message)}));
        await mobile.page.waitForFunction(()=>typeof window.__r15ResumeRead==='function');
        const january=await mobile.page.evaluate(async ()=>{
            document.getElementById('filterMonth').value='2027-01';
            window.__r15ResumeRead();
            delete window.__r15PauseTransactionReads;
            const view=await window.FinanceService.loadExamQuarterEvidence({refresh:true});
            return {period:view.period,active:view.ledger.revenue,count:view.ledger.count,verified:view.verifiedComplete};
        });
        assert.match((await changedQuarter).error,/quý thi đã thay đổi/u);
        assert.deepEqual(january,{period:'2027-Q1',active:0,count:0,verified:true});
        assert.equal((await logs()).size,3);
        assert.deepEqual((await sdk.getDocFromServer(txRef(receiptIds.crossInventory))).data(),preserved['receipt:crossInventory']);
        await mobile.page.evaluate(()=>{
            document.getElementById('filterMonth').value='2026-12';
            return window.FinanceService.loadExamQuarterEvidence({refresh:true}).then(view=>view.period);
        });
        report('Quarter change while cancelling discards the old context without a write',{january});
        await mobile.context.setOffline(true);
        const offline=await runCancel(mobile,'crossInventory').catch(error=>String(error.message));
        assert.match(offline,/Chưa xác nhận được thao tác Hủy|ngoại tuyến|unavailable/u);
        await mobile.context.setOffline(false);
        assert.equal((await logs()).size,3);
        assert.deepEqual((await sdk.getDocFromServer(txRef(receiptIds.crossInventory))).data(),preserved['receipt:crossInventory']);
        report('Offline cancellation never enters an offline write queue',{offline});
        await mobile.page.locator('#examQuarterRefresh').tap();
        await verified(mobile.page);
        assert.equal((await runCancel(mobile,'crossInventory')).status,'CANCELLED');
        await desktop.page.bringToFront();
        await desktop.page.locator('#examQuarterRefresh').click();
        await verified(desktop.page);
        const afterBook=await workbook(desktop.page,'4');
        assert.deepEqual(totals(afterBook),[(eligible.length+1)*fee,fee]);
        assert.deepEqual(afterBook['2. Thu Chi'],oldBook['2. Thu Chi']);
        assert.equal(afterBook['2. Thu Chi'].filter(r=>r.includes('r15-bundle-650') && r.includes(650000)).length,1);
        assert.equal(afterBook['6. Ket Qua Thi Dai'].filter(r=>r.includes('Đã hủy ghi nhận')).length,4);
        const amounts=book=>Object.fromEntries(book['1. Tong Quan'].filter(row=>[
            'THU HỌC PHÍ','THU TIỀN LỆ PHÍ THI','THU VÕ PHỤC','THU KHÁC','CHI PHÍ KỲ THI',
        ].includes(row[0])).map(row=>[row[0],row[2]]));
        assert.deepEqual(amounts(afterBook),amounts(oldBook));
        const october=totals(await workbook(desktop.page,'10','month'));
        assert.equal(october[0],fee);
        report('Cash by booking month and quarter registration stay distinct',{totals:amounts(afterBook),
            octoberCash:october[0],activeFee:totals(afterBook)[1] });
        const [paidDownload]=await Promise.all([desktop.page.waitForEvent('download'),desktop.page.evaluate(()=>window.exportExamPaidList())]);
        const paidBook=await openWorkbook(paidDownload,'r15-paid-after-cancellations.xlsx');
        assert.equal(paidBook.DS_ToanBo.filter(r=>r.includes('Demo Tên Trùng')).length,1);
        await desktop.page.evaluate(()=>{
            const real=window.ensureXlsxReady;
            window.ensureXlsxReady=async reason=>{
                if (reason==='reports-export-exam-paid-list') await new Promise(resolve=>{window.__r15ReleaseExport=resolve;});
                return real(reason);
            };
            window.__r15HeldExport=window.exportExamPaidList();
        });
        await desktop.page.waitForFunction(()=>typeof window.__r15ReleaseExport==='function');
        await mobile.page.bringToFront();
        await mobile.page.locator('#examQuarterRefresh').tap();
        await verified(mobile.page);
        for (const width of [320,430,390]) {
            await mobile.page.setViewportSize({width,height:900});
            assert(await openCancel(mobile,'race').isVisible());
        }
        await openCancel(mobile,'race').tap();
        await mobile.page.waitForFunction(()=>document.querySelector('[data-exam-profile-id="race"]')?.dataset.examPaymentState==='CANCELLED');
        await desktop.page.bringToFront();
        await desktop.page.locator('#examQuarterRefresh').click();
        await desktop.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.count===0);
        let staleDownloads=0;
        const handle=()=>staleDownloads++;
        desktop.page.on('download',handle);
        await desktop.page.evaluate(async()=>{window.__r15ReleaseExport();await window.__r15HeldExport;});
        desktop.page.off('download',handle);
        assert.equal(staleDownloads,0);
        assert((await desktop.page.evaluate(()=>window.__examTestToasts)).some(s=>s.includes('Vừa có phiếu hủy')));
        await desktop.page.evaluate(()=>window.exportExamPaidList());
        assert((await desktop.page.evaluate(()=>window.__examTestToasts)).some(s=>s.includes('không còn đăng ký')));
        assert.equal((await activeRows(desktop.page)).active,0);
        assert.equal(await desktop.page.locator('#exam_registered_count_tab').textContent(),'0 người');
        proof.after=await activeRows(desktop.page);
        assert.deepEqual(proof.after,{count:0,active:0,recorded:eligible.length*fee,cancelled:eligible.length*fee,expenses:examExpense});
        report('Observed cancellation stops in-progress XLSX and the last registered fee reaches zero',{staleDownloads});
        proof.rawAfter=await snapshotData();
        verifySameAccounting(preserved,proof.rawAfter);
        assert.equal((await logs()).size,eligible.length);
    }
    }
    proof.browserVersion=browser.version();
    proof.status='PASS';
} catch (error) {
    proof.status='FAIL';
    proof.failure=String(error.stack||error);
    if(devices.length) proof.details=await captureExamState(devices[0]).catch(()=>null);
    process.exitCode=1;
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
