// Appended to the local R14 browser harness by browser.mjs.
const { auditSyntheticFixture } = await import('../r823-financial-closure/coverage-audit.mjs');
const { pauseExamQuarterCertification } = await import('../../js/services/examQuarterCertification.js');
const devices = [];
const sizes = [1, 3, 6, 9, 12];
const paidMonths = (length) => Array.from({length}, (_, index) =>
    new Date(Date.UTC(2026, 11 + index, 1)).toISOString().slice(0, 7));
for (const size of sizes) {
    named['quick-' + size] = 'Demo Quick ' + size;
    named['bundle-' + size] = 'Demo Gói ' + size;
}
Object.assign(named, {
    paid:'Demo Đã thu', partial:'Demo Một phần', exempt:'Demo Miễn', peer:'Demo Trùng tên',
    peerOther:'Demo Trùng tên', holdA:'Demo Thi thiếu bằng chứng', holdB:'Demo Học thiếu bằng chứng',
    ack:'Demo Mất ACK', closed:'Demo Đóng bản nháp', 'coverage-quick':'Demo Khôi phục xác minh tháng',
});
const allReceipts = () => sdk.getDocsFromServer(sdk.collection(operatorDb,'clubs',club,'transactions'));
const allStock = () => sdk.getDocsFromServer(sdk.collection(operatorDb,'clubs',club,'inventory'));
const rootRef = (...segments) => sdk.doc(operatorDb,'clubs',club,...segments);
const savedProfile = async id => (await sdk.getDocFromServer(profileRef(id))).data();
const countState = async id => ({
    receipts:(await allReceipts()).size, stock:(await allStock()).size, profile:await savedProfile(id),
    claim:(await getClaim(id)).data(), inventorySummary:(await sdk.getDocFromServer(rootRef('settings','inventory_stats'))).data(),
});
const change = async (segments, value) => env.withSecurityRulesDisabled(context => {
    const ref = sdk.doc(context.firestore(), 'clubs', club, ...segments);
    return value === null ? sdk.deleteDoc(ref) : sdk.setDoc(ref, value);
});
const reset = (page, options = {}) => page.evaluate(options => {
    window.__payProbe = {reads:[], writes:[], listeners:0, ...options};
}, options);
const probe = (page) => page.evaluate(() => {
    const {reads,writes,listeners} = window.__payProbe;
    return {reads,writes,listeners};
});
const quickPay = (page, id, months) => page.evaluate(({id,months}) =>
    window.quickPay(id, months.join(','), 'CS1', String(100000 * months.length), true), {id,months});
const collectExamDecision = (page, id, args = {}) => page.evaluate(({id,args}) => window.FinanceService.resolveExamPaymentForWrite({
    studentName:id, examTitle:'Thi Quý 4/2026', amount:300000, ...args,
}).then(({status,code,period,diagnostic}) => ({status,code,period,diagnostic})), {id,args});
const closeDraft = page => page.locator('#multiItemModal').evaluate(modal => { modal.style.display = 'none'; });
const tuitionEvidence = (page, months) => page.evaluate(async months => {
    const evidence = await window.FinanceService.getCompleteMonthEvidence({month:months[0], months, reason:'demo-pay-test'});
    const {code,verifiedMonths,blocked,source,countQueryCount,pointReadCount,pageCount,serverComplete} = evidence;
    return {code,verifiedMonths,blocked,source,countQueryCount,pointReadCount,pageCount,serverComplete};
}, months);
async function receiptsFor(id) {
    return (await allReceipts()).docs.filter(doc => {
        const row = doc.data();
        return row.profileId === id || row.description === id || row.description === named[id];
    });
}
async function verifyTuition(id, months) {
    const docs = await receiptsFor(id);
    assert.equal(docs.length, 1, id);
    assert.equal(docs[0].data().amount, months.length * 100000);
    assert.deepEqual(docs[0].data().packageMonths, months);
    const profile = await savedProfile(id);
    assert.equal(profile.paidUntil, months.at(-1));
    for (const month of months) assert(profile.paidMonths.includes(month));
    assert.equal((await getClaim(id)).exists(), false);
}
async function prepareTuitionBundle(info, id, count, {exam = false, inventory = false} = {}) {
    await configureBundle(info, id, {tuition:true, exam, inventory});
    await info.page.locator('#mi_tuition_month').fill('2026-12');
    await info.page.locator('#mi_tuition_pkg').selectOption(String(count));
    assert.deepEqual(await info.page.evaluate(id => window.debugMultiItemTuitionPackageCoverage(id).packageMonths, id), paidMonths(count));
}

proof.runtimeSHA256 = process.env.R151_PAY_RUNTIME;
try {
    const admin = await register('r151-collection-admin');
    await env.withSecurityRulesDisabled(async context => {
        const db= context.firestore(), batch=sdk.writeBatch(db), root=sdk.doc(db,'clubs',club);
        batch.set(sdk.doc(db,'users',admin.uid), {clubId:club,role:'admin',status:'active'});
        batch.set(root, {clubName:'CLB Demo kiểm tra Thu',expiryDate:'2030-12-31',accountStatus:'active',examEnabled:true});
        batch.set(sdk.doc(root,'settings','main_config'), {branchCount:2});
        batch.set(sdk.doc(root,'settings','general'), {examFee:300000});
        batch.set(sdk.doc(root,'settings','inventory_stats'), {'Võ phục|||Size 1m_balance':5,'Võ phục|||Size 1m_out':0});
        for (const [id,displayName] of Object.entries(named)) {
            const initial = id === 'partial' ? ['2026-11','2026-12'] : ['2026-11'];
            batch.set(sdk.doc(root,'profiles',id), {profileId:id,displayName,status:'active',branch:'CS1',
                belt:payment.currentBeltAtPayment,joinDate:'2026-11-01',tuitionFee:100000,
                paidUntil:initial.at(-1),paidMonths:initial,...(id === 'exempt' ? {feeExempt:true} : {})});
        }
        batch.set(sdk.doc(root,'transactions','legacy-paid-fixture'),{type:'Học phí',amount:100000,
            profileId:'paid',description:'paid',date:'2026-12-01',txMonth:'2026-12',
            timestamp:Date.UTC(2026,11,1),branch:'CS1',packageMonths:['2026-12'],accountingMonths:['2026-12']});
        await batch.commit();
    });
    browser = await loadPlaywright().chromium.launch({executablePath:browserExecutable(),
        args:['--no-sandbox','--disable-background-networking','--disable-renderer-backgrounding']});
    const origin = await serve(process.cwd());
    const info = await enter(origin,admin,1280);
    devices.push(info);
    const {page} = info;
    await page.waitForFunction(() => window.__receiptSettingsAuthority?.ready);
    await reset(page);
    for (const size of sizes) {
        const id = 'quick-' + size, months = paidMonths(size);
        assert.equal(await quickPay(page,id,months),true);
        await verifyTuition(id,months);
        report('QuickPay ' + size + ' tháng', {months,amount:100000*size,durableReceipts:1});
    }
    for (const size of sizes) {
        const id = 'bundle-' + size, months = paidMonths(size);
        await prepareTuitionBundle(info,id,size);
        await pay(page).click();
        await page.locator('#multiItemModal').waitFor({state:'hidden',timeout:15000});
        await verifyTuition(id,months);
        report('Thu gộp chỉ Học phí ' + size + ' tháng',{months,amount:100000*size,durableReceipts:1});
    }
    const countBefore = (await allReceipts()).size;
    assert.equal(await quickPay(page,'paid',paidMonths(1)),true);
    assert.equal(await quickPay(page,'partial',paidMonths(3)),false);
    assert.equal(await quickPay(page,'exempt',paidMonths(1)),false);
    assert.equal((await allReceipts()).size,countBefore);
    assert.equal((await savedProfile('partial')).paidUntil,'2026-12');
    report('Đã thu, thu một phần và miễn phí giữ số phiếu',{receiptsBefore:countBefore,receiptsAfter:countBefore});

    await reset(page,{dropReceipt:'legacy-paid-fixture'});
    assert.equal(await quickPay(page,'paid',paidMonths(1)),false);
    assert.equal((await allReceipts()).size,countBefore);
    const truncated = await probe(page);
    assert.deepEqual(truncated.writes,[]);
    assert.equal(truncated.reads.filter(row=>row.kind==='count').length,1);
    assert(truncated.reads.some(row=>row.kind==='page' && row.raw-row.returned===1));
    assert((await page.evaluate(()=>window.__examTestToasts.at(-1))).includes('Số phiếu nhận được lệch'));
    report('Một phiếu máy chủ có thật bị bỏ khỏi trang SDK',{...truncated,receipts:countBefore,code:'finance/source-count-mismatch'});

    await reset(page,{loseAck:true});
    assert.equal(await quickPay(page,'ack',paidMonths(1)),true);
    await verifyTuition('ack',paidMonths(1));
    const afterAck = await probe(page);
    assert.deepEqual(afterAck.writes,[1]);
    assert.equal(afterAck.reads.filter(row=>row.kind==='receipt-confirmation').length,1);
    assert.equal(await quickPay(page,'ack',paidMonths(1)),true);
    await verifyTuition('ack',paidMonths(1));
    report('QuickPay xác nhận lại chứng từ sau mất ACK',{...afterAck,durableReceipts:1});

    const seeded = (await allReceipts()).size;
    await env.withSecurityRulesDisabled(async context => {
        const root = sdk.doc(context.firestore(),'clubs',club), batch = sdk.writeBatch(context.firestore());
        for (let index=seeded; index<200; index++) {
            batch.set(sdk.doc(root,'transactions','old-' + index),{type:'Thu khác',amount:1000,date:'2026-09-02',
                txMonth:'2026-09',branch:'CS1',timestamp:Date.UTC(2026,8,2),accountingMonths:['2026-09']});
        }
        await batch.commit();
    });
    const atCap = await tuitionEvidence(page,paidMonths(3));
    assert.equal(atCap.serverComplete,true);
    await change(['transactions','item-201'],{type:'Thu khác',amount:1000,date:'2026-09-02',
        txMonth:'2026-09',branch:'CS1',timestamp:Date.UTC(2026,8,2),accountingMonths:['2026-09']});
    const overCap = await tuitionEvidence(page,paidMonths(3));
    assert.equal(overCap.code,'finance/report-coverage-unverified');
    assert.equal(overCap.pageCount,0);
    report('Ngưỡng 200 và 201 phiếu của cả CLB',{atCap,overCap,durableReceipts:(await allReceipts()).size});
    const beforeQuickCoverage = await countState('coverage-quick');
    await reset(page);
    for (const size of [1, 2]) {
        assert.equal(await quickPay(page,'coverage-quick',paidMonths(size)),false);
        assert((await page.evaluate(()=>window.__examTestToasts.at(-1))).includes('chưa có xác nhận độ phủ'));
    }
    assert.deepEqual((await probe(page)).writes,[]);
    assert.deepEqual(await countState('coverage-quick'),beforeQuickCoverage);
    report('QuickPay 1 hoặc 2 tháng chưa có độ phủ giữ nguyên phiếu và hồ sơ',{durableReceipts:beforeQuickCoverage.receipts});

    const verifyDeniedExam = profileId => page.evaluate(async profileId => {
        try { await window.FinanceService.requireExamUnpaidForWrite({studentName:profileId,examTitle:'Thi Quý 4/2026',amount:300000}); }
        catch(error) { return {code:error.code,verification:error.verification}; }
    },profileId);
    const beforeCertificateDenials = await countState('quick');
    const certificateDenials = [];
    const missing = await collectExamDecision(page,'quick');
    assert.equal(missing.code,'exam/coverage-required');
    assert.equal(missing.diagnostic.reason,'certificate-missing');
    certificateDenials.push(await verifyDeniedExam('quick'));
    const baseCertificate = {phase:'ACTIVE',schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
        period,revision:'demo-collection',historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{}};
    for (const invalid of [{schema:'automatic-quarter-v1'},{financialSchema:'typed-payment-parts-v1'},
        {period:'2026-Q3'},{revision:''},{historyDigest:''},{unresolved:'0'},{blockedProfiles:[]}]) {
        await change(['examObligations',period],{...baseCertificate,...invalid});
        const decision = await collectExamDecision(page,'quick');
        assert.equal(decision.code,'exam/coverage-required');
        assert.equal(decision.diagnostic.reason,'certificate-invalid');
        const rejected = await verifyDeniedExam('quick');
        assert.deepEqual(rejected.verification.certificateFields, Object.keys(invalid));
        certificateDenials.push(rejected);
    }
    await change(['examObligations',period],{...baseCertificate,phase:'REVIEW_REQUIRED',unresolved:1});
    assert.equal((await collectExamDecision(page,'quick')).code,'exam/review-required');
    certificateDenials.push(await verifyDeniedExam('quick'));
    assert(certificateDenials.every(entry=>entry?.code && entry.verification?.source==='exam-quarter'));
    assert.deepEqual(await countState('quick'),beforeCertificateDenials);
    report('Mã lỗi và chẩn đoán an toàn của lệnh Thu thi bị chặn',{certificateDenials,changes:0});
    await reset(page);
    const operator = {db:operatorDb,sdk,clubId:club,period,operatorUid:'r9-test-observer'};
    let normalizing;
    const inspected = await certifyExamQuarter({...operator,inspectOnly:true,onStage:async (stage) => {
        if (stage === 'fence-acquired') normalizing = await collectExamDecision(page,'quick');
    }});
    const revision = (await sdk.getDocFromServer(quarterRef(period))).data().revision;
    assert(inspected);
    await pauseExamQuarterCertification({...operator,expectedRevision:revision});
    if (normalizing?.code !== 'exam/history-preparing') {
        proof.normalizing = {status:'FAIL',observed:normalizing,trace:await probe(page)};
    } else {
        report('Luồng đối soát thật tạm khóa thu khi đang kiểm kê',{code:normalizing.code,quarter:period});
    }
    await change(['examObligations',period],null);
    report('Quyền thu Thi đai phân biệt vắng chứng nhận, sai định dạng, đối soát và kiểm kê',{quarter:period});

    const indexedRows = (await allReceipts()).docs.map(doc => ({id:doc.id,data:doc.data()}));
    const months = paidMonths(12);
    const financialMonthCoverage = auditSyntheticFixture(club,'demo-month-complete',months,indexedRows).proposedMarker;
    assert(financialMonthCoverage);
    await change(['settings','main_config'],{branchCount:2,canonicalTransactionReadVersion:1,
        canonicalTransactionReadMonths:months,financialMonthCoverage});
    await page.waitForFunction(() => window.__receiptSettingsAuthority?.config?.financialMonthCoverage?.revision === 'demo-month-complete');
    const certified = await tuitionEvidence(page,paidMonths(3));
    assert.equal(certified.serverComplete,true);
    report('201 phiếu qua nguồn có xác nhận độ phủ',{certified});
    const recoveredMonths = paidMonths(2);
    assert.equal(await quickPay(page,'coverage-quick',recoveredMonths),true);
    await verifyTuition('coverage-quick',recoveredMonths);
    report('QuickPay qua năm khôi phục khi hai tháng đã xác nhận',{months:recoveredMonths,durableReceipts:1});

    const beforeExamBlock = await countState('holdA');
    await change(['examObligations',period],{...baseCertificate,schema:'automatic-quarter-v1'});
    await prepareTuitionBundle(info,'holdA',3,{exam:true});
    await page.evaluate(() => window.processMultiItem('pay'));
    assert(info.prompts.at(-1).includes('Chứng nhận quý cần kiểm tra lại định dạng'));
    assert.deepEqual(await countState('holdA'),beforeExamBlock);
    await closeDraft(page);
    report('Thu gộp có chứng nhận quý cũ dừng trước batch',{durableReceipts:beforeExamBlock.receipts,quarter:period});

    await change(['examObligations',period],null);
    await prepareTuitionBundle(info,'holdA',3,{exam:true});
    await page.evaluate(() => window.processMultiItem('pay'));
    assert(info.prompts.at(-1).includes('Chưa tìm thấy chứng nhận quý'));
    assert(await page.locator('#multiItemModal').isVisible());
    assert.deepEqual(await countState('holdA'),beforeExamBlock);
    await closeDraft(page);
    report('Học phí hợp lệ và Thi đai thiếu chứng nhận giữ nguyên phiếu và hồ sơ',{receiptCount:beforeExamBlock.receipts});

    const ready = await certifyExamQuarter({db:operatorDb,sdk,clubId:club,period,operatorUid:'r9-test-observer'});
    assert.equal(ready.certificate.phase,'ACTIVE');
    await page.waitForFunction(async ({period,revision}) => {
        const {doc,getDocFromServer} = window._fb_init, {db,clubId} = window.__store;
        const snap = await getDocFromServer(doc(db,'clubs',clubId,'examObligations',period));
        return !snap.metadata.fromCache && !snap.metadata.hasPendingWrites
            && snap.data()?.phase === 'ACTIVE' && snap.data()?.revision === revision;
    }, {period,revision:ready.certificate.revision});
    const decision = await collectExamDecision(page,'quick',{examTitle:'Thi lên đai',month:'2026-11'});
    assert.equal(decision.period,period);
    assert.equal(decision.status,'VERIFIED_UNPAID',JSON.stringify(decision));
    await openExam(info);
    await page.waitForFunction(() => window.FinanceService.getExamQuarterView()?.canCollect);
    assert.equal(await page.evaluate(()=>window.quickCollectExam('quick','CS1')),true);
    assert.equal((await collectExamDecision(page,'quick')).status,'PAID');
    const claim = (await getClaim('quick')).data();
    assert.equal(claim.amount,300000);
    assert.equal((await sdk.getDocFromServer(txRef(claim.receiptId))).data().examWriteRevision,ready.certificate.revision);
    report('Thu lệ phí riêng qua giao diện với chứng nhận ACTIVE',{amount:claim.amount,quarter:period});

    const partialMarker = {...financialMonthCoverage,revision:'demo-incomplete-months'};
    const enabled = months.filter(month=>month !== '2027-02');
    await change(['settings','main_config'],{branchCount:2,canonicalTransactionReadVersion:1,
        canonicalTransactionReadMonths:enabled,financialMonthCoverage:partialMarker});
    await page.waitForFunction(() => window.__receiptSettingsAuthority?.config?.financialMonthCoverage?.revision === 'demo-incomplete-months');
    const beforeTuitionBlock = await countState('holdB');
    await prepareTuitionBundle(info,'holdB',3,{exam:true,inventory:true});
    await page.evaluate(() => window.processMultiItem('pay'));
    assert(info.prompts.at(-1).includes('chưa có xác nhận độ phủ'));
    assert(await page.locator('#multiItemModal').isVisible());
    assert.deepEqual(await countState('holdB'),beforeTuitionBlock);
    await closeDraft(page);
    report('Thi đai hợp lệ và gói thiếu một tháng học phí giữ nguyên claim, hồ sơ và Kho',
        {receiptCount:beforeTuitionBlock.receipts,stockCount:beforeTuitionBlock.stock,blockedMonth:'2027-02'});

    await change(['settings','main_config'],{branchCount:2,canonicalTransactionReadVersion:1,
        canonicalTransactionReadMonths:months,financialMonthCoverage});
    await page.waitForFunction(() => window.__receiptSettingsAuthority?.config?.financialMonthCoverage?.revision === 'demo-month-complete');
    for (const [id,inventory] of [['mixed',false],['allThree',true]]) {
        const before = await countState(id);
        await prepareTuitionBundle(info,id,3,{exam:true,inventory});
        await reset(page,{loseAck:inventory});
        const receipt = await submitBundle(info,id);
        const after = await countState(id);
        assert.equal(after.receipts,before.receipts+1);
        assert.equal(after.stock,before.stock+Number(inventory));
        assert.equal(receipt.amount,inventory?750000:600000);
        assert.equal(after.claim.amount,300000);
        assert.equal(after.profile.paidUntil,'2027-02');
        const components = decodeFinancialDocument(receipt).components;
        assert.deepEqual(components.map(part=>part.kind),inventory?['tuition','exam','inventory']:['tuition','exam']);
        const trace = await probe(page);
        assert.deepEqual(trace.writes,[1]);
        if (inventory) {
            const side = (await sdk.getDocFromServer(rootRef('inventory',components[2].relatedInvId))).data();
            assert.equal(side.paymentBundleId,after.claim.receiptId);
            assert.equal(after.inventorySummary['Võ phục|||Size 1m_balance'],before.inventorySummary['Võ phục|||Size 1m_balance']-1);
            assert.equal(trace.reads.filter(row=>row.kind==='receipt-confirmation').length,1);
        }
        report('Phiếu gộp nguyên tử' + (inventory?' có Kho và mất ACK':''), {amount:receipt.amount,types:components.map(part=>part.kind),
            durableReceipts:after.receipts-before.receipts,profileUntil:after.profile.paidUntil,claimAmount:after.claim.amount,trace});
    }

    const beforeClose = await countState('closed');
    await prepareTuitionBundle(info,'closed',3);
    await reset(page,{waitForPage:true});
    const pending = page.evaluate(() => window.processMultiItem('pay'));
    await page.waitForFunction(() => typeof window.__payProbe.releasePage === 'function');
    await closeDraft(page);
    await page.evaluate(() => window.__payProbe.releasePage());
    await pending;
    assert.deepEqual(await countState('closed'),beforeClose);
    report('Đóng bản nháp khi xác minh dừng trước batch',{durableReceipts:beforeClose.receipts});
    assert.deepEqual(info.errors,[]);
    await prepareTuitionBundle(info,'closed',3);
    await reset(page,{waitForPage:true});
    const interrupted = page.evaluate(() => window.processMultiItem('pay')).catch(() => {});
    await page.waitForFunction(() => typeof window.__payProbe.releasePage === 'function');
    await page.close();
    await interrupted;
    assert.deepEqual(await countState('closed'),beforeClose);
    report('Đóng trình duyệt khi xác minh giữ nguyên trạng thái Firestore',{durableReceipts:beforeClose.receipts});
    proof.status = proof.normalizing?.status === 'FAIL' ? 'FAIL' : 'PASS';
    if (proof.status === 'FAIL') process.exitCode = 1;
} catch (error) {
    proof.status = 'FAIL';
    proof.failure = String(error.stack || error);
    proof.lastToasts = await devices.at(-1)?.page?.evaluate(() => window.__examTestToasts.slice(-5)).catch(()=>[]);
    proof.lastDialogs = devices.at(-1)?.prompts.slice(-5);
    console.error(proof.failure);
    process.exitCode = 1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await env.cleanup();
    for (const server of servers) await new Promise(resolve=>server.close(resolve));
}
