async function verifyFirstProfilesAtEntry(page, mode) {
    await page.waitForFunction(mode=>window.__verifiedAuthContextState?.ready
        && (mode==='retry' ? window.__payProbe.profileStreams?.length
            : window.__releaseFirstProfileSnapshot || window.__payProbe.firstProfileErrorAt),mode,{timeout:40000})
        .catch(async error=>{
            const last=await page.evaluate(()=>({authReady:window.__verifiedAuthContextState?.ready,
                profiles:window.getProfilesListenerMetrics?.(),streams:window.__payProbe.profileStreams,snapshots:window.__payProbe.profileSnapshots}));
            throw Error('Chờ callback máy chủ đầu tiên: '+JSON.stringify(last),{cause:error});
        });
    await page.evaluate(()=>window.switchTab('debt'));
    const label=page.locator('#debtList .debt-syncing-row');
    await label.waitFor({state:'visible'});
    const inspect=()=>page.evaluate(()=>{
        const m=window.getProfilesListenerMetrics(), probe=window.__payProbe;
        return {at:performance.now(),authReady:window.__verifiedAuthContextState?.ready,authReadyAt:probe.authReadyAt,
            freshness:m.authorityFreshness,phase:m.authorityReconnectPhase,serverConfirmed:m.authorityServerConfirmed,
            count:m.fullAuthoritySnapshotCount,activeSlots:probe.activeProfileSlots,maxSlots:probe.maxProfileSlots,
            reconnects:m.authorityReconnectAttempts,debtState:window.getDebtProfileCoverageStatus()?.presentationState,
            rows:document.querySelectorAll('#debtList [data-debt-id]').length,
            label:document.querySelector('#debtList .debt-syncing-row')?.textContent,
            streams:probe.profileStreams,snapshots:probe.profileSnapshots,delivered:probe.profileDelivered,firstProfileErrorAt:probe.firstProfileErrorAt,
            profilePointQueries:probe.reads.filter(read=>read.path?.endsWith('/profiles'))};
    });
    const retry=label.getByRole('button',{name:'Thử lại',exact:true});
    if (mode==='red') {
        await page.waitForTimeout(12300);
        assert.equal(await retry.count(),0);
    } else if (mode!=='brief') await retry.waitFor({state:'visible',timeout:20000});
    const pending=await inspect();
    assert.deepEqual([pending.freshness,pending.serverConfirmed,pending.activeSlots,pending.rows,pending.debtState],
        ['pending',false,1,0,'NOT_READY']);
    const fullFallbackReads=state=>state.profilePointQueries.filter(read=>
        read.limit===null && read.at>=state.streams[0].at);
    assert.deepEqual(fullFallbackReads(pending),[]);
    if (mode==='error') assert.equal(pending.phase,'first-error');
    if (mode==='late' || mode==='retry') assert.equal(pending.phase,'first-timeout');
    let extraRetry;
    const manual=mode==='retry'||mode==='error';
    if (manual) {
        extraRetry=await retry.evaluate(button=>{
            window.__oldProfileCallback=window.__releaseFirstProfileSnapshot;
            button.click();
            return window.retryProfilesAuthority();
        });
        assert.equal(extraRetry,false);
    } else await page.evaluate(()=>window.__releaseFirstProfileSnapshot());
    await page.waitForFunction(()=>window.getProfilesListenerMetrics().authorityFreshness==='fresh' &&
        window.__store?.profiles?.quick && document.querySelector('#debtList [data-debt-id]'),null,{timeout:32000}).catch(async error=>{
        (proof.firstProfilesFailures ||= []).push({mode,pending,afterRetry:await inspect()});
        throw error;
    });
    const hadLateCallback=mode==='retry' && await page.evaluate(()=>typeof window.__oldProfileCallback==='function');
    if (hadLateCallback) {
        const version=await page.evaluate(()=>window.getProfilesListenerMetrics().authoritySnapshotVersion);
        await page.evaluate(()=>window.__oldProfileCallback());
        assert.equal(await page.evaluate(()=>window.getProfilesListenerMetrics().authoritySnapshotVersion),version);
    }
    const fresh=await inspect();
    assert.deepEqual([fresh.count,fresh.activeSlots,fresh.maxSlots,fresh.reconnects,fresh.debtState],
        [1500,1,1,manual?1:0,'FRESH']);
    assert.deepEqual(fullFallbackReads(fresh),[]);
    report('Xác minh Hồ sơ đầu phiên từ luồng SDK hiện có',{mode,pending,fresh,manual,extraRetry,hadLateCallback});
}
