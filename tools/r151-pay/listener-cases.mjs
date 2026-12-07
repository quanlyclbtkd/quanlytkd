const { auditSyntheticFixture } = await import('../r823-financial-closure/coverage-audit.mjs');
const variant = process.env.R151_PAY_LISTENER;
const green = variant === 'green';
assert(green || variant === 'red');
proof.runtimeSHA256 = process.env.R151_PAY_RUNTIME;
proof.variant = variant;
const month = '2026-12';
const paid = 'listener-paid';
named[paid] = 'Demo Học Phí Listener';
const baseReceipt = {date:'2026-12-01',txMonth:month,accountingMonths:[month],branch:'CS1',timestamp:Date.UTC(2026,11,1)};
const rows = [
    {id:'listener-tuition-fixture',data:{...baseReceipt,type:'Học phí',amount:100000,profileId:paid,description:paid,packageMonths:[month]}},
    {id:'listener-other-fixture',data:{...baseReceipt,type:'Thu khác',amount:50000}},
];
const countReceipts = () => sdk.getDocsFromServer(sdk.collection(operatorDb,'clubs',club,'transactions')).then(snap=>snap.size);
const clearProbe = (page, options = {}) => page.evaluate(options => {
    window.__payProbe = {reads:[], writes:[], listeners:0, ...options};
}, options);
const getProbe = (page) => page.evaluate(() => {
    const {reads,writes,listeners,listenerPaths=[]} = window.__payProbe;
    return {reads,writes,listeners,listenerPaths};
});
const replay = (page, drop, pending = false) => page.evaluate(({drop,pending}) => {
    const store = window.__store;
    const before = store._activeTxProjectionEpoch;
    const previous = store.transactionCoverage.pageEvidence.meta.canonical.financialMonthStamp;
    window.__replayTuitionListener(drop,pending);
    const after = store.transactionCoverage;
    return {sameEpoch:before === store._activeTxProjectionEpoch,
        sameStamp:previous === after.pageEvidence.meta.canonical.financialMonthStamp,
        ready:after.ready,short:after.sourceCounts.canonical < after.limit,
        complete:after.pageServerComplete,rows:after.sourceCounts.canonical};
}, {drop,pending});
const confirmDecision = (page, profileId) => page.evaluate(async ({profileId,month}) => {
    const decision = await window.TuitionCommandBoundary.resolveTuitionSettlementForWrite({
        profile:window.__store.profiles[profileId], studentName:profileId, targetMonths:[month],
        expectedContext:window.FinanceService.captureFinancialWriteContext(),reason:'listener-fixture',
    });
    return {status:decision.status,code:decision.code,source:decision.evidence?.source || decision.source,
        month,verifiedMonths:decision.evidence?.verifiedMonths,diagnostic:decision.evidence?.diagnostic};
}, {profileId,month});
const verifyReads = (probe, expected) => {
    assert.deepEqual(['settings','count','page'].map(kind => probe.reads.filter(read=>read.kind===kind).length), expected);
    assert.deepEqual(probe.writes, []);
    assert.equal(probe.listeners, 0);
};
const one = async (page, scenario, state, reads, options = {}) => {
    await clearProbe(page,options);
    const start = performance.now();
    const decision = await confirmDecision(page, paid);
    const trace = await getProbe(page);
    verifyReads(trace,reads);
    assert.equal(decision.status,state,scenario);
    assert.equal(await countReceipts(),2);
    report(scenario, {...decision,trace,durationMs:Math.round(performance.now()-start),receiptCount:2});
    return decision;
};
let device;
try {
    const admin = await register('listener-evidence-admin');
    await env.withSecurityRulesDisabled(async context => {
        const db=context.firestore(), root=sdk.doc(db,'clubs',club), batch=sdk.writeBatch(db);
        batch.set(sdk.doc(db,'users',admin.uid),{clubId:club,role:'admin',status:'active'});
        batch.set(root,{clubName:'CLB Demo',accountStatus:'active',expiryDate:'2030-12-31',examEnabled:true});
        batch.set(sdk.doc(root,'settings','main_config'),{
            branchCount:2,canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[month],
            financialMonthCoverage:auditSyntheticFixture(club,'listener-proof', [month],rows).proposedMarker,
        });
        for (const id of [paid,'quick']) batch.set(sdk.doc(root,'profiles',id),{
            displayName:named[id],profileId:id,branch:'CS1',status:'active',belt:payment.currentBeltAtPayment,
            joinDate:'2026-11-01',paidUntil:'2026-11',paidMonths:['2026-11'],tuitionFee:100000,
        });
        for (const row of rows) batch.set(sdk.doc(root,'transactions',row.id),row.data);
        for (const monthNumber of ['07','08','09','10','11','12']) {
            batch.set(sdk.doc(root,'stats','2026_'+monthNumber),{income:{total:0},expense:{total:0},txCount:0});
        }
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),
        args:['--no-sandbox','--disable-background-networking','--disable-renderer-backgrounding']});
    device=await enter(await serve(process.cwd()),admin,1280);
    const {page} = device;
    await page.waitForFunction(() => window.__receiptSettingsAuthority?.ready && window.__replayTuitionListener
        && window.__store?.transactionCoverage?.pageEvidence?.meta?.canonical?.financialMonthStamp
        && window.__payProbe.listenerPaths?.some(path=>path.endsWith('/adminNotifications')));
    proof.bootstrap = await getProbe(page);
    await clearProbe(page);
    await page.locator('#btn_dashboard').click();
    await page.waitForFunction(month => window._moduleDashboard?.getCanonicalStatsSnapshot(month).ready, month);
    await page.locator('#btn_debt').click();
    await page.locator('#btn_tx').click();
    proof.tabSwitch = await getProbe(page);
    assert.deepEqual(proof.tabSwitch.reads.filter(row=>['count','page'].includes(row.kind)),[]);
    assert.equal(proof.tabSwitch.listeners,0);
    const full = await replay(page,false);
    assert.deepEqual(full,{sameEpoch:true,sameStamp:true,ready:true,short:true,complete:true,rows:2});
    await one(page,'listener-đủ-hai-phiếu','PAID',green?[2,1,1]:[0,0,0]);
    const missing = await replay(page,true);
    assert.deepEqual(missing,{...full,rows:1});
    proof.publisher={full,missing};
    await one(page,'listener-thiếu-phiếu-đã-thu',green?'PAID':'VERIFIED_UNPAID',green?[2,1,1]:[0,0,0]);
    if (!green) await replay(page,true,true);
    const drop = {dropReceipt:'listener-tuition-fixture'};
    const incomplete = await one(page,'hai-nguồn-đều-thiếu-phiếu','UNKNOWN',[1,1,1],drop);
    assert.equal(incomplete.code,'finance/source-count-mismatch');
    await one(page,'nguồn-máy-chủ-đủ-phiếu','PAID',[2,1,1]);
    if (green) {
        const quick = (id) => page.evaluate(({id,month}) => window.quickPay(id,month,'CS1','100000',true),{id,month});
        await clearProbe(page);
        assert.equal(await quick(paid),true);
        verifyReads(await getProbe(page),[2,1,1]);
        assert.equal(await countReceipts(),2);
        report('QuickPay nhận diện phiếu cũ với listener thiếu',{receiptCount:2,trace:await getProbe(page)});
        await clearProbe(page,drop);
        assert.equal(await quick(paid),false);
        assert.match(await page.evaluate(()=>window.__examTestToasts.at(-1)),/Số phiếu nhận được lệch/u);
        verifyReads(await getProbe(page),[1,1,1]);
        assert.equal(await countReceipts(),2);
        report('QuickPay chặn khi trang máy chủ thiếu',{code:incomplete.code,receiptCount:2,trace:await getProbe(page)});
        await configureBundle(device,paid,{exam:false,tuition:true});
        await clearProbe(page,drop);
        await page.evaluate(()=>window.processMultiItem('pay'));
        assert(await page.locator('#multiItemModal').isVisible());
        assert.match(device.prompts.at(-1),/Số phiếu nhận được lệch/u);
        verifyReads(await getProbe(page),[1,1,1]);
        assert.equal(await countReceipts(),2);
        await clearProbe(page);
        await page.evaluate(()=>window.processMultiItem('pay'));
        assert.match(await page.evaluate(()=>window.__examTestToasts.at(-1)),/đã được thu/u);
        verifyReads(await getProbe(page),[2,1,1]);
        assert.equal(await countReceipts(),2);
        report('Thu gộp một tháng giữ đúng hai phiếu ở cả hai ca',{receiptCount:2,trace:await getProbe(page)});
        await page.locator('#multiItemModal').evaluate(modal => { modal.style.display = 'none'; });
        await clearProbe(page);
        const unpaid=await confirmDecision(page,'quick');
        assert.equal(unpaid.status,'VERIFIED_UNPAID');
        verifyReads(await getProbe(page),[2,1,1]);
        assert.equal(await quick('quick'),true);
        const profile = (await sdk.getDocFromServer(profileRef('quick'))).data();
        assert.deepEqual(profile.paidMonths,['2026-11',month]);
        assert.equal(profile.paidUntil,month);
        assert.equal(await countReceipts(),3);
        assert.deepEqual((await getProbe(page)).writes,[1]);
        report('Học phí thật sự chưa thu ghi đúng một phiếu',{receiptCount:3,paidUntil:month,trace:await getProbe(page)});
    }
    assert.deepEqual(device.errors,[]);
    proof.status='PASS';
} catch (error) {
    proof.status='FAIL';
    proof.failure=String(error.stack || error);
    if (device) proof.diagnostic={alerts:device.prompts.slice(-3),trace:await getProbe(device.page).catch(()=>null)};
    console.error(proof.failure);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await env.cleanup();
    for (const server of servers) await new Promise(resolve=>server.close(resolve));
}
