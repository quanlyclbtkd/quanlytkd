// Executed by the locked loopback browser harness.
const green=process.env.R151_SYNC_STATS==='green';
assert(green || process.env.R151_SYNC_STATS==='red');
proof.variant=process.env.R151_SYNC_STATS;
proof.runtimeSHA256=process.env.R15_RUNTIME_SHA;
const month='2026-12', statsId='2026_12';
const statsModule=fs.readFileSync('public/js/main.js','utf8').match(/from ["']\.\/core\/(clubStatsAutoCache\.js[^"']*)["']/u)[1];
const root=sdk.doc(operatorDb,'clubs',club);
const member=sdk.doc(root,'profiles','quick');
const monthRef=sdk.doc(root,'stats',statsId);
const read=sdk.getDocFromServer;
const results=async()=>{
    const [a,b]=await Promise.all([read(root),read(monthRef)]);
    return {root:a.data()?.cachedProfileCount,stats:b.data()?.profileCount,
        inventory:a.data()?.cachedInvCount??null,inventoryProof:['server-count-v1','server-count-v2']
            .includes(a.data()?.superAdminStats?.inventoryCountProof),
        cacheCoverage:a.data()?.cacheCoverage??null};
};
try {
    const admin=await register('r151-sync-stat-admin');
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), clubRef=sdk.doc(db,'clubs',club), batch=sdk.writeBatch(db);
        batch.set(clubRef,{clubName:'Demo thống kê CLB',accountStatus:'active',expiryDate:'2099-12-31'});
        batch.set(sdk.doc(db,'users',admin.uid),{role:'admin',clubId:club,status:'active'});
        batch.set(sdk.doc(clubRef,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(clubRef,'profiles','quick'),{profileId:'quick',displayName:'Demo',status:'active',branch:'CS1'});
        batch.set(sdk.doc(clubRef,'settings','inventory_stats'),{inventoryHistoryRevision:'demo-stats-fixture-01'}, {merge:true});
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    const origin=await serve(process.cwd());
    const {page}=await enter(origin,admin,1280);
    await page.waitForFunction(()=>window.getProfilesListenerMetrics?.().authorityServerConfirmed===true &&
        window.__store?._activeTxListenerMonth==='2026-12');
    await page.evaluate(()=>{
        window.__syncStatsWrites=[];
        const original=window._fb_init.writeBatch;
        window._fb_init.writeBatch=(db)=>{
            const batch=original(db),writes=[];
            return {set(...args){writes.push({path:args[0].path,payload:args[1]});batch.set(...args);},
                async commit(){await batch.commit();window.__syncStatsWrites.push(writes);}};
        };
    });
    const run=async ()=>{
        const output=await page.evaluate(async ({month,statsModule})=>{
            const {computeClubStatsCache}=await import(new URL('/js/core/'+statsModule,location.origin).href);
            const begin=window.__syncStatsWrites.length;
            const outcome=await window.syncClubStatsCache('window-focus',month);
            return {reason:outcome.reason, ok:outcome.ok,skipped:outcome.skipped,
                writes:window.__syncStatsWrites.slice(begin),inventory:computeClubStatsCache(month).inventoryCount,
                inventoryPage:window.getInventoryHistoryPaginationState?.(),metrics:window.getProfilesListenerMetrics()};
        },{month,statsModule});
        return {...output,persisted:await results()};
    };
    const one=await run();
    assert.equal(one.persisted.root,1);
    assert.equal(one.persisted.stats,1);
    await page.evaluate(async month=>{
        const s=window._fb_init, st=window.__store;
        await s.setDoc(s.doc(st.db,'clubs',st.clubId,'transactions','exam-demo-extra-other'),{
            type:'Thu khác',date:month+'-04',txMonth:month,amount:100000,description:'Demo thử no-op',branch:'CS1',
        });
    },month);
    await page.waitForFunction(()=>window.__store?.transactions?.some(row=>row.id==='exam-demo-extra-other'));
    const afterReceipt=await run();
    assert.equal(afterReceipt.persisted.root,1);
    assert.equal(afterReceipt.persisted.stats,1);
    assert.equal(afterReceipt.writes.flat().length,green?0:2);
    assert.deepEqual(afterReceipt.persisted.cacheCoverage,one.persisted.cacheCoverage);
    report('Thay chứng từ khi hội viên giữ nguyên',{afterReceipt,initial:one.persisted});
    await page.evaluate(async ()=>{
        const s=window._fb_init, st=window.__store, ref=s.doc(st.db,'clubs',st.clubId,'transactions','exam-demo-extra-other');
        await s.deleteDoc(ref);
    });
    await page.waitForFunction(()=>window.__store?.transactions?.length===0);

    for(const [label,fields] of [
        ['cached',{authorityFreshness:'stale'}],['pending',{authorityHasPendingWrites:true}],
        ['not-settled',{fullAuthorityComplete:false,authorityServerConfirmed:false}],
        ['wrong-club',{authorityClubId:'demo-other'}],['old-generation',{authoritySessionEpoch:-1}],
    ]) {
        const result=await page.evaluate(async ({fields,month})=>{
            const st=window.__store, saved=st.profiles, authority=window.getProfilesListenerMetrics;
            st.profiles={};
            window.getProfilesListenerMetrics=()=>({...authority(),fullAuthoritySnapshotCount:0,...fields});
            try { return (await window.syncClubStatsCache('window-focus',month)).reason; }
            finally { st.profiles=saved;window.getProfilesListenerMetrics=authority; }
        },{fields,month});
        assert.equal((await results()).root,1);
        report('Giữ số đã xác minh khi nguồn '+label,{reason:result});
    }
    const started=Date.now();
    await page.evaluate(async ()=>{
        const s=window._fb_init, st=window.__store;
        await s.deleteDoc(s.doc(st.db,'clubs',st.clubId,'profiles','quick'));
    });
    await page.waitForFunction(()=>{const m=window.getProfilesListenerMetrics();
        return m.fullAuthorityComplete && m.authorityServerConfirmed && m.authorityFreshness==='fresh' &&
            !m.authorityHasPendingWrites && m.fullAuthoritySnapshotCount===0 && Object.keys(window.__store?.profiles||{}).length===0;});
    assert.equal((await read(member)).exists(),false);
    const empty=await run();
    assert.equal(empty.persisted.root,green?0:1);
    assert.equal(empty.persisted.stats,green?0:1);
    if(!green) assert.equal(empty.reason,'data-not-ready');
    report('Máy chủ xác nhận hồ sơ rỗng',{empty,deleteAckToViewMs:Date.now()-started});

    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), clubRef=sdk.doc(db,'clubs',club), batch=sdk.writeBatch(db);
        batch.set(sdk.doc(clubRef,'profiles','quick'),{profileId:'quick',displayName:'Demo',status:'active',branch:'CS1'});
        for(let i=0;i<2;i++)batch.set(sdk.doc(clubRef,'inventory','count-'+i),
            {date:'2026-12-01',timestamp:i+1,type:'Nhập kho',name:'Demo',quantity:1,status:'complete'});
        await batch.commit();
    });
    await page.waitForFunction(()=>window.getProfilesListenerMetrics().fullAuthoritySnapshotCount===1 &&
        window.__store?.profiles?.quick);
    await page.evaluate(()=>window.switchTab('inventory'));
    await page.waitForFunction(()=>window.getInventoryHistoryPaginationState().loaded &&
        window.getInventoryHistoryPaginationState().loadedCount===2);
    if(green) await page.waitForFunction(()=>window.getInventoryHistoryPaginationState().countEvidence?.count===2);
    const full=await run();
    proof.inventoryTerminal=full;
    assert.equal(full.persisted.inventory,2);
    if(green) assert.equal(full.persisted.inventoryProof,true);
    const fragment=[];
    for(const n of [1,0]) {
        const out=await page.evaluate(async ({n,month})=>{
            const st=window.__store;
            st.inventory=st.inventory.slice(0,n);
            window.markInventoryHistoryStale('fixture simulates a partial or absent local history');
            const countReads=window.__inventoryReadMetrics.historyCountRequests||0;
            const outcome=await window.syncClubStatsCache('window-focus',month);
            return {reason:outcome.reason,countRequests:(window.__inventoryReadMetrics.historyCountRequests||0)-countReads};
        },{n,month});
        const saved=await results();
        assert.equal(saved.inventory,green?2:n);
        assert.equal(out.countRequests,0);
        fragment.push({...out,saved,localRows:n});
    }
    report('Độ phủ Kho bảo toàn tổng đã kiểm chứng',{full,fragment});
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL';proof.failure=String(error.stack||error);
    process.exitCode=1;
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
