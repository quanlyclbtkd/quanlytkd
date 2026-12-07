const { auditSyntheticFixture } = await import('../r823-financial-closure/coverage-audit.mjs');
const month='2026-12', green=process.env.R151_PAY_PUBLICATION==='green';
const paid='quick';
const receipt=(amount, date='2026-12-01')=>({
    date,txMonth:date.slice(0,7),accountingMonths:[date.slice(0,7)],branch:'CS1',
    timestamp:Date.parse(date),type:'Thu khác',amount,profileId:paid,
});
const initial=[{id:'listener-tuition-fixture',data:receipt(100000)},{id:'publication-second',data:receipt(100000)}];
const configure=(rows, revision)=>({
    branchCount:2,canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[month],
    financialMonthCoverage:auditSyntheticFixture(club,revision,[month],rows).proposedMarker,
});
const rootRef=(...segments)=>sdk.doc(operatorDb,'clubs',club,...segments);
const read=async()=> {
    const root=(await sdk.getDocFromServer(rootRef())).data();
    const stats=(await sdk.getDocFromServer(rootRef('stats','2026_12'))).data();
    return {root:{revenue:root.cachedCurrentMonthRevenue,cover:root.cacheCoverage,active:root.cachedActiveCount},
        stats:{revenue:stats?.income?.total,cover:stats?.cacheCoverage,active:stats?.activeCount}};
};
const withSeed=callback=>env.withSecurityRulesDisabled(ctx=>callback(sdk.doc(ctx.firestore(),'clubs',club)));
const ready=page=>page.waitForFunction(month=>{
    const c=window.__store?.transactionCoverage;
    return c?.month===month && c.pageServerComplete && c.pageEvidence.meta.canonical?.financialMonthStamp
        && window.getProfilesListenerMetrics?.().authorityServerConfirmed
        && (window.__payProbe?.listenerPaths || []).some(path=>path.endsWith('/adminNotifications'));
},month,{timeout:35000});
const run=(page,reason)=>page.evaluate(reason=>window.syncClubStatsCache(reason,'2026-12'),reason);
const reset=page=>page.evaluate(()=>{window.__payProbe={reads:[],writes:[],listeners:0,publications:[]};});
const trace=page=>page.evaluate(()=>window.__payProbe);
const devices=[];
proof.runtimeSHA256=process.env.R151_PAY_RUNTIME;
proof.variant=green?'green':'red';
try {
    const admin=await register('publication-admin');
    await withSeed(async root=>{
        const db=root.firestore, batch=sdk.writeBatch(db);
        batch.set(root,{clubName:'Demo xác minh doanh thu',accountStatus:'active',expiryDate:'2099-12-31',examEnabled:true});
        batch.set(sdk.doc(db,'users',admin.uid),{clubId:club,role:'admin',status:'active'});
        batch.set(sdk.doc(root,'settings','main_config'),configure(initial,'publication-original'));
        batch.set(sdk.doc(root,'profiles',paid),{profileId:paid,displayName:'Demo Kiểm tra',status:'active',branch:'CS1',
            belt:payment.currentBeltAtPayment,joinDate:'2026-11-01',tuitionFee:100000});
        for(const row of initial) batch.set(sdk.doc(root,'transactions',row.id),row.data);
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--disable-background-networking','--disable-renderer-backgrounding']});
    const origin=await serve(process.cwd());
    devices.push(await enter(origin,admin,1280));
    const a=devices[0].page;
    await ready(a);
    await a.locator('#btn_dashboard').click();
    const verify=a.locator('button[onclick*="verifyDashboardFinance"]');
    await verify.click();
    await a.waitForFunction(()=>!document.querySelector('button[onclick*="verifyDashboardFinance"]').disabled);
    const published=await read();
    assert.equal(published.root.revenue,200000);
    assert.equal(published.stats.revenue,200000);
    assert.equal(published.root.cover.financeState,'VERIFIED_COMPLETE');
    assert.deepEqual(published.root.cover,published.stats.cover);
    report('A xác minh hai phiếu 100.000 ₫ qua nút Dashboard',{published});
    devices.push(await enter(origin,admin,1280));
    const b=devices[1].page;
    await ready(b);
    const noOpMembers=green && process.env.R151_SYNC_NOOP!=='0';
    if(noOpMembers) await run(b,'window-focus');
    await reset(b);
    const result=await run(b,'window-focus');
    const settled=await read(), bTrace=await trace(b);
    assert.equal(await b.evaluate(()=>window.__store.transactionCoverage.pageEvidence.rows.canonical.length),2);
    assert.equal(settled.root.revenue,200000);
    assert.equal(settled.stats.revenue,200000);
    assert.deepEqual(settled.root.cover,settled.stats.cover);
    assert.equal(settled.root.cover.financeState,green?'VERIFIED_COMPLETE':'FINANCIAL_COVERAGE_UNVERIFIED');
    assert(!bTrace.reads.some(r=>['page','count'].includes(r.kind)));
    if(green) {
        assert.deepEqual(settled.root.cover,published.root.cover);
        assert(bTrace.publications.every(write=>write.coverage===null));
    } else assert(bTrace.publications.some(write=>write.kind==='batch' && write.coverage?.financeComplete===false) || result?.skipped);
    report('B nhận đúng cùng hai phiếu, chạy window-focus',{origin,after:settled,trace:bTrace,result});
    if(green) {
        assert.equal(bTrace.listeners,0);
        assert.equal(bTrace.publications.length,noOpMembers ? 0 : 2);
        await b.locator('#btn_dashboard').click();
        await b.waitForFunction(()=>document.getElementById('totalIncomeDashboard').innerText==='200.000 ₫'
            && document.getElementById('dashboardFinanceCoverage').innerText.includes('lần xác minh trước'));
        report('Dashboard B gắn nhãn lần xác minh trước',{label:await b.locator('#dashboardFinanceCoverage').innerText()});
        await b.evaluate(()=>window.__replayTuitionListener(true,true));
        await run(b,'window-focus');
        await b.evaluate(()=>window.__replayTuitionListener(false));
        const preserved=await read();
        assert.deepEqual(preserved,settled);
        report('Cache pending và metadata không đổi bằng chứng dùng chung',{coverage:preserved.root.cover});
    }
    await a.bringToFront();
    await a.evaluate(()=>window.__replayTuitionListener(true));
    const incomplete=await run(a,'dashboard-manual-verification');
    assert.equal(incomplete.financialStatsWriteOk,false);
    const protectedPartial=await read();
    assert.equal(protectedPartial.root.revenue,200000);
    assert.equal(protectedPartial.stats.revenue,200000);
    report('Listener trả thiếu một phiếu, mức 100.000 ₫ không được công bố',{result:incomplete,after:protectedPartial});
    if(green) {
        // The replay above is a faulty transport projection, not a native mutation.
        await a.evaluate(()=>window.__replayTuitionListener(false));
        const after=await run(a,'dashboard-manual-verification');
        assert(after.financialStatsWriteOk);
        const afterNew=await read();
        assert.notEqual(afterNew.root.cover.financialPublicationId,published.root.cover.financialPublicationId);
        await b.waitForFunction(id=>window.__store.clubData?.cacheCoverage?.financialPublicationId===id,
            afterNew.root.cover.financialPublicationId);
        await devices[0].context.close();
        await b.bringToFront();
        const change=[initial[0],{...initial[1],data:receipt(130000)}];
        await withSeed(root=>sdk.setDoc(sdk.doc(root,'transactions',change[1].id),change[1].data));
        await expectInvalidated(200000,afterNew.root.cover.financialPublicationId);
        await withSeed(root=>sdk.setDoc(sdk.doc(root,'settings','main_config'),configure(change,'publication-edit')));
        await b.waitForFunction(()=>window.__receiptSettingsAuthority?.config?.financialMonthCoverage?.revision==='publication-edit'
            && window.__store?.transactionCoverage?.pageEvidence?.rows.canonical.some(row=>row.amount===130000));
        let newResult=await run(b,'dashboard-manual-verification');
        assert(newResult.financialStatsWriteOk,newResult.financeVerificationCode);
        let afterChange=await read();
        assert.equal(afterChange.root.revenue,230000);
        assert.deepEqual(afterChange.root.cover,afterChange.stats.cover);
        report('Hai ID giữ nguyên, một phiếu đổi tiền và B xác minh lại',{after:afterChange});
        await b.waitForFunction(id=>window.__store.clubData?.cacheCoverage?.financialPublicationId===id,
            afterChange.root.cover.financialPublicationId);
        await reset(b);
        await b.evaluate(()=>{window.__payProbe.pauseNextStatsRead=true;});
        const sameTotal=change.map((row,index)=>index ? {...row,data:{...row.data,branch:'CS2'}} : row);
        await withSeed(root=>sdk.setDoc(sdk.doc(root,'transactions',sameTotal[1].id),sameTotal[1].data));
        await b.waitForFunction(()=>typeof window.__releaseOldPublicationRead==='function');
        await withSeed(root=>sdk.setDoc(sdk.doc(root,'settings','main_config'),configure(sameTotal,'publication-new-branch')));
        devices.push(await enter(origin,admin,1280));
        const c=devices[2].page;
        await ready(c);
        await c.waitForFunction(()=>window.__receiptSettingsAuthority?.config?.financialMonthCoverage?.revision==='publication-new-branch'
            && window.__store.transactionCoverage.pageEvidence.rows.canonical.some(row=>row.id==='publication-second'&&row.branch==='CS2'));
        const fresh=await run(c,'dashboard-manual-verification');
        proof.freshPublicationAttempt=fresh;
        assert(fresh.financialStatsWriteOk, fresh.financeVerificationCode || fresh.reason);
        const freshCache=await read();
        assert.equal(freshCache.root.revenue,230000);
        assert.notEqual(freshCache.root.cover.financialReceiptDigest,afterChange.root.cover.financialReceiptDigest);
        assert.notEqual(freshCache.root.cover.financialPublicationId,afterChange.root.cover.financialPublicationId);
        const oldResult=await b.evaluate(async()=>{
            const result=window.syncClubStatsCache('window-focus','2026-12');
            window.__releaseOldPublicationRead();
            return result;
        });
        const afterRelease=await read(), oldTrace=await trace(b);
        assert.deepEqual(afterRelease.root.cover,freshCache.root.cover);
        assert.deepEqual(afterRelease.stats.cover,freshCache.stats.cover);
        assert(oldTrace.publications.every(write=>write.coverage===null));
        report('Đổi phân bổ giữ tổng tiền và lệnh hạ cũ bỏ qua phiên bản C vừa công bố',{
            previous:afterChange.root.cover,current:freshCache.root.cover,afterRelease,oldResult,oldTrace,
        });
    }
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL'; proof.failure=String(error.stack || error);
    for(const {page} of devices) {
        try {
            (proof.diagnostics ||= []).push(await page.evaluate(()=>({
                probe:window.__payProbe,rollup:window.__store?.transactionCoverage?.sourceCounts,
                role:window.__verifiedAuthContextState?.role,
                displayed:document.getElementById('totalIncomeDashboard')?.innerText,
                coverageLabel:document.getElementById('dashboardFinanceCoverage')?.innerText,
                finance:window._moduleDashboard?.getFinanceDisplay('2026-12'),
                dashboard:window._moduleDashboard?.getCanonicalStatsSnapshot('2026-12')?.monthStats?.['2026-12'],
                selectedMonth:document.getElementById('filterMonth')?.value,
                stamp:window.FinanceService?.getVerifiedFinancialMonthStamp('2026-12'),
                observedRoot:window.syncClubStatsCache?.getObservedRootCoverage?.(window.__store?.clubId,'2026-12'),
            })));
        } catch {}
    }
    throw error;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    for(const device of devices) await device.context.close();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
async function expectInvalidated(revenue, id) {
    const deadline=Date.now()+18000;
    let saved;
    do {
        saved=await read();
        if(saved.root.cover.financeState==='FINANCIAL_COVERAGE_UNVERIFIED') break;
        await new Promise(resolve=>setTimeout(resolve,250));
    } while(Date.now()<deadline);
    assert.equal(saved.root.cover.financeState,'FINANCIAL_COVERAGE_UNVERIFIED');
    assert.equal(saved.root.revenue,revenue);
    assert.equal(saved.root.cover.financialPublicationId,id);
    assert.deepEqual(saved.root.cover,saved.stats.cover);
    report('Lượt thay đổi server hạ đúng phiên bản dùng chung', {saved});
}
