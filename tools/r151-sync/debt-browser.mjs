// Uses the same app, Auth Emulator and SDK bridge as the collection acceptance tests.
proof.runtimeSHA256=process.env.R151_PAY_RUNTIME;
proof.transport=process.env.R151_PAY_NATIVE==='1' ? 'sdk-default' : 'forced-long-polling';
const recovery=process.env.R151_DEBT_RECOVERY==='1';
const manualRetry=recovery && process.env.R151_DEBT_MANUAL==='1';
proof.faultInjection=recovery ? 'pause delivery of authoritative callback on the existing slot after reconnect' : null;
const size=1500, month='2026-12';
const refs=(...segments)=>sdk.doc(operatorDb,'clubs',club,...segments);
const documents=page=>page.locator('#debtList [data-debt-id]').evaluateAll(rows=>rows.map(row=>({
    id:row.dataset.debtId,months:Number(row.cells[0]?.innerText.match(/\d+/u)?.[0]),
})));
const foreground=async info=>{
    await info.page.bringToFront();
    await info.page.evaluate(()=>window.switchTab('debt'));
    await info.page.waitForFunction(size=>window.getProfilesListenerMetrics?.().fullAuthoritySnapshotCount===size &&
        window.getProfilesListenerMetrics().authorityFreshness==='fresh' &&
        document.querySelector('#debtList [data-debt-id]'),size,{timeout:40000});
};
const out=[];
const wire=[];
const trace=info=>info.page.evaluate(()=>({visibility:document.visibilityState,profileSnapshots:window.__payProbe.profileSnapshots,
    authReadyAt:window.__payProbe.authReadyAt,profileStreams:window.__payProbe.profileStreams,delivered:window.__payProbe.profileDelivered,
    activeProfileSlots:window.__payProbe.activeProfileSlots,maxProfileSlots:window.__payProbe.maxProfileSlots,
    reconnectAttempts:window.getProfilesListenerMetrics()?.authorityReconnectAttempts,
    listenerPaths:window.__payProbe.listenerPaths}));
function watchTransport(info, name) {
    info.page.on('response',res=>{
        const u=new URL(res.url());
        const channel=u.pathname.match(/\/(Listen|Write)\/channel$/u)?.[1];
        if(channel) wire.push({name,channel,method:res.request().method(),status:res.status(),at:performance.now()});
    });
    info.page.on('requestfailed',req=>{
        const u=new URL(req.url());
        const channel=u.pathname.match(/\/(Listen|Write)\/channel$/u)?.[1];
        if(channel) wire.push({name,channel,method:req.method(),error:req.failure()?.errorText,at:performance.now()});
    });
}
try {
    const user=await register('r151-debt-scale');
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), root=sdk.doc(db,'clubs',club);
        await sdk.setDoc(root,{clubName:'Demo Báo nợ 1500',expiryDate:'2099-12-31',accountStatus:'active'});
        await sdk.setDoc(sdk.doc(db,'users',user.uid),{clubId:club,status:'active',role:'admin'});
        await sdk.setDoc(sdk.doc(root,'settings','main_config'),{branchCount:2});
        for(let offset=0;offset<size;offset+=400) {
            const batch=sdk.writeBatch(db);
            for(let index=offset;index<Math.min(size,offset+400);index++) {
                const id=index===0?'quick':`p${String(index).padStart(4,'0')}`;
                const displayName=index===0?'Demo Đồng Bộ A':`Demo võ sinh ${id}`;
                const paidUntil=index===0?'2026-11':`2026-${String(9+index%3).padStart(2,'0')}`;
                batch.set(sdk.doc(root,'profiles',id),{profileId:id,displayName,status:'active',branch:index%2?'CS2':'CS1',
                    belt:'Đai vàng - Cấp 7',joinDate:'2026-06-01',tuitionFee:100000,paidUntil});
            }
            await batch.commit();
        }
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    const origin=await serve(process.cwd());
    const a=await enter(origin,user,390);out.push(a);
    watchTransport(a,'writer');
    await foreground(a);
    const b=await enter(origin,user,390);out.push(b);
    watchTransport(b,'observer');
    await foreground(b);
    await a.page.bringToFront();
    const readIndex=await a.page.evaluate(()=>({reads:window.__payProbe.reads.length,listeners:window.__payProbe.listeners}));
    const before=await documents(a.page);
    await a.page.evaluate(()=>window.loadMoreDebtRows());
    await a.page.waitForFunction(n=>document.querySelectorAll('#debtList [data-debt-id]').length>n,before.length);
    const after=await documents(a.page);
    assert(after.length>before.length);
    const tiers=[];
    for(const threshold of ['2','3','all']) {
        await a.page.locator('#debtOverdueFilter').selectOption(threshold,{force:true});
        await a.page.waitForFunction(value=>{const rows=[...document.querySelectorAll('#debtList [data-debt-id]')];
            return rows.length>0 && (value==='all' || rows.every(row=>Number(row.cells[0].innerText.match(/\d+/u)?.[0])>=Number(value)));},threshold);
        tiers.push({threshold,shown:(await documents(a.page)).length});
    }
    for(const {page} of out) {
        await page.locator('#searchInput').evaluate(input=>{input.value='Demo Đồng Bộ A';input.dispatchEvent(new Event('input',{bubbles:true}));});
        await page.waitForFunction(()=>document.querySelector('#debtList [data-debt-id="quick"]') &&
            document.querySelectorAll('#debtList [data-debt-id]').length===1);
    }
    await a.page.locator('#filterBranch').evaluate(el=>{el.value='CS2';el.dispatchEvent(new Event('change',{bubbles:true}));});
    await a.page.waitForFunction(()=>!document.querySelector('#debtList [data-debt-id="quick"]'));
    await a.page.locator('#filterBranch').evaluate(el=>{el.value='CS1';el.dispatchEvent(new Event('change',{bubbles:true}));});
    await a.page.waitForFunction(()=>!!document.querySelector('#debtList [data-debt-id="quick"]'));
    const finishedFilters=await a.page.evaluate(()=>({reads:window.__payProbe.reads.length,listeners:window.__payProbe.listeners}));
    assert.deepEqual(finishedFilters,readIndex);
    report('Báo nợ lọc mốc từ 1, 2, 3 tháng, tìm tên, cơ sở và nạp trang tại RAM',{readIndex,finishedFilters,tiers,
        pageBefore:before.length,pageAfter:after.length});

    if (recovery) {
        await b.page.bringToFront();
        await b.context.setOffline(true);
        await b.page.evaluate(async manual=>{
            window.__payProbe.holdProfileSlot=window.__payProbe.profileSlots;
            if (manual) window.__payProbe.holdProfileThroughSlot=window.__payProbe.profileSlots+1;
            await window.__debtProbeNetwork(false);
        },manualRetry);
        await b.page.waitForFunction(()=>window.getDebtProfileCoverageStatus()?.presentationState==='STALE_SERVER'
            && document.querySelector('#debtList [data-debt-id="quick"] button:disabled'));
        report('Dữ liệu đã xác minh gần nhất khi observer offline',{observer:await trace(b),
            status:await b.page.locator('#debtList .debt-syncing-row').innerText()});
    }
    await a.page.bringToFront();
    // Both Playwright pages use a fixed local date. Use the runner's one
    // monotonic clock for cross-page elapsed time and browser marks within A.
    const tapped=performance.now();
    proof.timestamps={tap:tapped};
    const settled=async info=>{
        await info.page.waitForFunction(month=>{
            const p=window.__store?.profiles?.quick,m=window.getProfilesListenerMetrics?.();
            return p?.paidUntil===month&&m?.authorityFreshness==='fresh'&&
                !document.querySelector('#debtList [data-debt-id="quick"]');
        },month,{timeout:22000, polling:100});
        return performance.now();
    };
    const command=a.page.evaluate(month=>window.quickPay('quick',month,'CS1','100000',true),month)
        .then(ok=>({ok,ack:proof.timestamps.ack=performance.now()}));
    const writer=settled(a).then(time=>proof.timestamps.writer=time);
    if (recovery) {
        const ack=await command;
        assert.equal(ack.ok,true);
        await b.page.bringToFront();
        await b.context.setOffline(false);
        await b.page.evaluate(()=>window.__debtProbeNetwork(true));
        proof.timestamps.resume=performance.now();
        if (manualRetry) {
            const retry=b.page.locator('#debtList .debt-syncing-row').getByRole('button',{name:'Thử lại',exact:true});
            await retry.waitFor({state:'visible',timeout:32000});
            const beforeRetry=await trace(b);
            assert.equal(beforeRetry.reconnectAttempts,1);
            // Keep callbacks parked until the manual retry cooldown has expired.
            await new Promise(resolve=>setTimeout(resolve,3650));
            await b.page.evaluate(()=>{window.__payProbe.holdProfileThroughSlot=0;});
            const refused=await retry.evaluate(button=>{
                button.click();
                return window.retryProfilesAuthority();
            });
            assert.equal(refused,false);
            proof.timestamps.manualRetry=performance.now();
            report('Hết hạn phục hồi hiện Thử lại, từ chối thử chồng slot',{beforeRetry,refused});
        }
    }
    const marks=await Promise.all([
        command, writer, settled(b).then(time=>proof.timestamps.observer=time),
    ]);
    assert.equal(marks[0].ok,true);
    const receipts=(await sdk.getDocsFromServer(sdk.collection(refs(),'transactions'))).docs;
    assert.equal(receipts.length,1);
    assert.equal(receipts[0].data().amount,100000);
    assert.equal((await sdk.getDocFromServer(refs('profiles','quick'))).data().paidUntil,month);
    assert(marks[0].ack>=tapped && marks[1]>=tapped && marks[2]>=tapped);
    const tabs=await Promise.all(out.map(trace));
    assert(tabs.every(tab=>tab.maxProfileSlots===1 && tab.activeProfileSlots===1));
    if(recovery) assert.equal(tabs[1].reconnectAttempts,manualRetry?2:1);
    report('Thu Học phí từ Báo nợ với hai tab và snapshot máy chủ',{clock:'node-monotonic-playwright-observation',
        writeToAckMs:Math.round(marks[0].ack-tapped),
        writerRenderMs:Math.round(marks[1]-tapped),observerRenderMs:Math.round(marks[2]-tapped),
        writerSync:await a.page.evaluate(()=>window.getDebtSyncDiagnostics?.()),oneReceipt:true,profileCount:size,month,tabs});
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL';proof.failure=String(error.stack||error);
    if (proof.timestamps?.ack) try {
        const receipts=await sdk.getDocsFromServer(sdk.collection(refs(),'transactions'));
        proof.serverAfterAck={receipts:receipts.size,paidUntil:(await sdk.getDocFromServer(refs('profiles','quick'))).data()?.paidUntil};
    } catch {}
    for(const {page} of out) try {
        (proof.diagnostics ||= []).push(await page.evaluate(()=>({profiles:window.getProfilesListenerMetrics?.(),
            debt:document.getElementById('debtList')?.innerText.slice(0,250), search:document.getElementById('searchInput')?.value,
            state:window.__store?._globalSearchTerm,branch:document.getElementById('filterBranch')?.value})));
    } catch {}
    process.exitCode=1;console.error(error);
} finally {
    proof.transportEvents=wire.slice(-120);
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
