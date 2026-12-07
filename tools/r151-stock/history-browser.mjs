// The browser scaffold supplies genuine client SDKs, Rules and Auth emulator.
const variant=process.env.R151_STOCK_HISTORY;
assert(['red','green'].includes(variant));
const green=variant==='green';
const size=Number(process.env.R151_STOCK_HISTORY_SIZE ?? 2);
const mode=process.env.R151_STOCK_HISTORY_SIZE===undefined ? 'concurrency' : 'boundary';
const verifyOperator=process.env.R151_STOCK_OPERATOR==='1';
const verifySession=process.env.R151_STOCK_SESSION==='1';
const legacyMode=process.env.R151_STOCK_LEGACY;
const noRevision=legacyMode==='bootstrap' || legacyMode==='empty';
if(legacyMode==='mixed') assert.equal(process.env.R15_PREDECESSOR_SHA,'69120a42d9a1f112c0b88fa0981d5240275ab6c08fe0d3f9d598eeae203c6d8d');
const otherClub='stock-tenant-b';
const month='2026-12', sku='Võ phục|||Size 1m', profile=id=>({profileId:id,displayName:'Demo '+id,status:'active',branch:'CS1'});
const root=sdk.doc(operatorDb,'clubs',club);
const ref=(...parts)=>sdk.doc(root,...parts);
const stock=(i)=>({date:'2026-12-01',timestamp:i+1,type:'Nhập kho',category:'Võ phục',
    size:'Size 1m',qty:1,quantity:1,status:'complete',branch:'Chung'});
const devices=[];
const members=name=>({id:name,displayName:'Demo '+name,status:'active',branch:'CS1',paidUntil:'2026-11',tuitionFee:100000,joinDate:'2026-10-01'});
const storeInfo=page=>page.evaluate(()=>({history:window.getInventoryHistoryPaginationState(),counts:window.__stockCounts||[],
    stock:window.__store.inventoryStats,metrics:window.__inventoryReadMetrics,statsReads:window.__stockAudit||null}));
const currentRoot=async()=>{
    const docs=await Promise.all([sdk.getDocFromServer(root),sdk.getDocFromServer(ref('stats','2026_12'))]);
    const clubData=docs[0].data(),statsData=docs[1].data();
    return {count:clubData.cachedInvCount??null,summary:clubData.superAdminStats??null,active:clubData.cachedActiveCount??null,
        monthlyActive:statsData?.activeCount??null,coverage:clubData.cacheCoverage??null};
};
const realCount=async()=> (await sdk.getCountFromServer(sdk.collection(root,'inventory'))).data().count;
const enableProof=async info=>info.page.evaluate(()=>{
    const sdk=window._fb_init;
    const original=sdk.writeBatch;
    window.__stockAudit={batches:[],transactions:[]};
    sdk.writeBatch=(db)=>{
        const writer=original(db),sets=[];
        return {set(...args){sets.push({path:args[0].path,patch:args[1]});writer.set(...args);},
            async commit(){await writer.commit();window.__stockAudit.batches.push(sets);}};
    };
    const run=sdk.runTransaction;
    sdk.runTransaction=(db,callback,opts)=>run(db,tx=>{
        const reads=[],sets=[];
        window.__stockAudit.transactions.push({reads,sets});
        return callback({
            get:async (doc)=>{reads.push(doc.path);return tx.get(doc);},
            set:(...args)=>{sets.push({path:args[0].path,patch:args[1]});return tx.set(...args);},
            update:(...args)=>tx.update(...args),delete:(...args)=>tx.delete(...args),
        });
    },opts);
});
const sync=page=>page.evaluate(month=>window.syncClubStatsCache('window-focus',month),month);
async function visit(info) {
    await info.page.bringToFront();
    await info.page.evaluate(()=>window.switchTab('inventory'));
    await info.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.loaded===true);
}
async function waitCount(info,count) {
    await info.page.waitForFunction(value=>window.getInventoryHistoryPaginationState()?.countEvidence?.count===value,count,{timeout:35000});
    if(!green) await sync(info.page);
    const deadline=performance.now()+10000;
    do {
        const result=await currentRoot();
        if(result.count===count) return result;
        await new Promise(resolve=>setTimeout(resolve,100));
    } while(performance.now()<deadline);
    assert.fail('Expected published inventory count '+count);
}
const waitStockSource = (info, balance) => info.page.waitForFunction(({key,balance}) =>
    window.__store?.inventoryStats?.[key] === balance &&
    window.getInventoryHistoryPaginationState()?.sourceRevision === window.__store.inventoryStats.inventoryHistoryRevision,
{key:sku+'_balance',balance});
try {
    const [first,second]=await Promise.all([register('inventory-count-a'),register('inventory-count-b')]);
    const operator=verifyOperator ? await register('admin@tstquynhon.com') : null;
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(),clubRef=sdk.doc(db,'clubs',club), batch=sdk.writeBatch(db);
        batch.set(clubRef,{clubName:'Demo số phiếu Kho',accountStatus:'active',expiryDate:'2099-12-31',superAdminStats:{revenueTotal:800}});
        batch.set(sdk.doc(db,'users',first.uid),{role:'admin',clubId:club,status:'active'});
        batch.set(sdk.doc(db,'users',second.uid),{role:'admin',clubId:verifySession ? otherClub : club,status:'active'});
        if (verifySession) {
            const other=sdk.doc(db,'clubs',otherClub);
            batch.set(other,{clubName:'Demo Kho CLB B',accountStatus:'active',expiryDate:'2099-12-31'});
            batch.set(sdk.doc(other,'profiles','quick'),members('quick'));
            batch.set(sdk.doc(other,'settings','main_config'),{branchCount:2});
            batch.set(sdk.doc(other,'settings','inventory_stats'),{
                [sku+'_balance']:1,[sku+'_in']:1,[sku+'_out']:0,inventoryHistoryRevision:'22222222-2222-4222-8222-222222222222',
            });
            batch.set(sdk.doc(other,'inventory','fixture-other'),stock(1));
        }
        if (operator) batch.set(sdk.doc(db,'super_admins',operator.uid),{enabled:true});
        batch.set(sdk.doc(clubRef,'profiles','quick'),members('quick'));
        batch.set(sdk.doc(clubRef,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(clubRef,'settings','inventory_stats'),{[sku+'_balance']:size,[sku+'_in']:size,[sku+'_out']:0,
            ...(noRevision ? {} : {inventoryHistoryRevision:'11111111-1111-4111-8111-111111111111'})});
        for(let i=0;i<size;i++) {
            const item=stock(i);
            if(process.env.R151_STOCK_HISTORY_WITHOUT_DATE==='1' && i===size-1) delete item.date;
            batch.set(sdk.doc(clubRef,'inventory','stock-'+i),item);
        }
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    const origin=await serve(process.cwd(),request=>legacyMode==='mixed' && request.headers['x-demo-r14-tab']==='yes'
        ? process.env.R15_PREDECESSOR : process.cwd());
    if (operator) {
        const admin=await enter(origin,operator,1280,{operator:true});
        devices.push(admin);
        await admin.page.waitForFunction(()=>typeof window.refreshSuperAdminInventoryCountForClub==='function');
        const count0=await admin.page.evaluate(()=>window.__r15Sdk.counts||0);
        const refresh=await admin.page.evaluate(cid=>window.refreshSuperAdminInventoryCountForClub(cid),club);
        const expected={pointReads:1,countCalls:1,transactionReads:2,transactionAttempts:1,writes:1};
        assert.deepEqual(refresh.transport,expected);
        assert.equal(refresh.ok,true);
        assert.equal((await currentRoot()).count,size);
        report('SuperAdmin xác minh theo CLB đích, dùng chung đường công bố',{refresh,count0});
    }
    const a=await enter(origin,first,1280);devices.push(a);await enableProof(a);
    await visit(a);

    if(legacyMode) {
        if (noRevision) {
            await a.page.waitForFunction(n=>{
                const s=window.getInventoryHistoryPaginationState();
                return s.countStatus==='source-unverified' && s.countEvidence===null && s.lastVerifiedCount?.count===n;
            },size);
            assert.equal((await currentRoot()).count,null);
            report('Kho legacy thiếu revision chỉ có dữ liệu lịch sử',{size,history:(await storeInfo(a.page)).history,root:await currentRoot()});
            // Fixture-only initialization. Suppose legacy writers have already
            // been fenced. A current writer winning the race owns the revision.
            const starting=a.page.evaluate(async race=>{
                const sdk=window._fb_init,st=window.__store;
                const summary=sdk.doc(st.db,'clubs',st.clubId,'settings','inventory_stats');
                let attempts=0;
                const result=await sdk.runTransaction(st.db,async writer=>{
                    const snap=await writer.get(summary);
                    attempts++;
                    if(race&&attempts===1) await new Promise(resolve=>{window.__continueBootstrap=resolve;});
                    if(snap.data()?.inventoryHistoryRevision) return {changed:false,revision:snap.data().inventoryHistoryRevision};
                    const revision='33333333-3333-4333-8333-333333333333';
                    writer.set(summary,{inventoryHistoryRevision:revision},{merge:true});
                    return {changed:true,revision};
                });
                return {...result,attempts};
            },legacyMode==='bootstrap');
            let balance=size;
            if (legacyMode==='bootstrap') {
                await a.page.waitForFunction(()=>typeof window.__continueBootstrap==='function');
                const b=await enter(origin,second,1280);devices.push(b);
                await b.page.evaluate(item=>window.InventoryService.addItem(item),stock(71));
                balance++;
                await a.page.bringToFront();
                await a.page.evaluate(()=>window.__continueBootstrap());
            }
            const result=await starting;
            assert.equal(result.changed,legacyMode==='empty');
            if (legacyMode==='bootstrap') assert(result.attempts>=2);
            await waitStockSource(a,balance);
            assert.equal((await currentRoot()).count,null);
            await a.page.evaluate(()=>window.refreshInventoryHistory('fixture-legacy-confirm'));
            const confirmed=await waitCount(a,balance);
            assert.equal(confirmed.summary.inventoryCountRevision,result.revision);
            report('Khởi tạo revision trong fixture, sau đó đếm và đối chiếu nguồn trước khi công bố',
                {result,physical:await realCount(),confirmed});
        } else {
            assert.equal(legacyMode,'mixed');
            const initial=await waitCount(a,size);
            const b=await enter(origin,second,1280,{predecessor:true});devices.push(b);
            await b.page.evaluate(item=>window.InventoryService.addItem(item),stock(72));
            await a.page.bringToFront();
            await waitStockSource(a,size+1);
            await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.countEvidence===null);
            await a.page.evaluate(()=>window.refreshInventoryHistory('fixture-old-writer'));
            await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.countStatus==='source-unverified');
            const actual=await currentRoot();
            assert.equal(actual.count,size);
            assert.equal(actual.summary.inventoryCountRevision,initial.summary.inventoryCountRevision);
            assert.equal(await realCount(),size+1);
            report('Writer 69120 ghi phiếu cùng origin và giữ revision cũ. Ứng viên hạ bằng chứng',
                {predecessorRuntime:process.env.R15_PREDECESSOR_SHA,previous:initial,actual,physical:await realCount(),history:(await storeInfo(a.page)).history});
        }
    } else if(mode==='boundary') {
        const start=await storeInfo(a.page);
        if(size>=100) {
            assert.equal(start.history.loadedCount,100);
            assert.equal(start.history.hasMore,true);
            assert.equal(start.counts.length,0);
            await a.page.evaluate(()=>window.loadMoreInventoryHistory());
        }
        const missing=process.env.R151_STOCK_HISTORY_WITHOUT_DATE==='1';
        if(missing) {
            await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.countStatus==='count-mismatch');
            assert.equal((await currentRoot()).count,null);
        } else assert.equal((await waitCount(a,size)).count,size);
        report('Phân trang và kiểm count theo tập vật lý',{size,missing,start,final:await storeInfo(a.page),root:await currentRoot()});
        if (verifySession) {
            await a.context.setOffline(true);
            await a.page.waitForFunction(value=>{
                const pg=window.getInventoryHistoryPaginationState();
                return !navigator.onLine && pg.countEvidence===null && pg.lastVerifiedCount?.count===value;
            },size);
            assert.equal((await currentRoot()).count,size);
            await a.context.setOffline(false);
            const account=await a.page.evaluate(()=>window.__verifiedAuthContextState?.uid);
            const signIn=async (user, cid) => {
                await a.page.evaluate(()=>window._fb_init.signOut(window._fb_init.getAuth()));
                await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.lastVerifiedCount==null);
                // The normal logout action reloads the page after Firebase signs out.
                await a.page.reload();
                await a.page.locator('#emailInput').waitFor({state:'visible'});
                await a.page.locator('#emailInput').fill(user.email);
                await a.page.locator('#passInput').fill(password);
                await a.page.locator('#btnLogin').click();
                await a.page.waitForFunction(value=>window.__verifiedAuthContextState?.ready
                    && window.__store?.clubId===value && window.__store.profiles?.quick,cid);
                const own=await a.page.evaluate(()=>({uid:window.__verifiedAuthContextState?.uid,
                    previous:window.getInventoryHistoryPaginationState()?.lastVerifiedCount}));
                assert.equal(own.previous,null);
                return own.uid;
            };
            assert.equal(await signIn(first,club), account);
            assert.notEqual(await signIn(second,otherClub), account);
            await a.page.waitForFunction(()=>!!window.getInventoryHistoryPaginationState()?.sourceRevision);
            await visit(a);
            await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState()?.countEvidence?.count===1);
            assert.equal((await sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',otherClub))).data().cachedInvCount,1);
            assert.equal((await currentRoot()).count,size);
            report('Offline giữ bản đếm lịch sử, đăng nhập lại cùng UID và đổi CLB hủy chứng cứ cũ',
                { originalClubCount:size, otherClubCount:1 });
        }
    } else {
        assert.equal((await waitCount(a,2)).count,2);
        const b=await enter(origin,second,1280);devices.push(b);await enableProof(b);
        const started=performance.now();
        const added=await b.page.evaluate(item=>window.InventoryService.addItem(item),stock(22));
        const ack=performance.now();
        await a.page.waitForFunction(key=>window.__store.inventoryStats?.[key]===3,sku+'_balance');
        const arrival=performance.now();
        if (green) {
            await waitStockSource(a,3);
            await waitStockSource(b,3);
        }
        await visit(b); await waitCount(b,3);
        const prior=await storeInfo(a.page);
        await a.page.evaluate(data=>{
            const sdk=window._fb_init,st=window.__store;
            return sdk.setDoc(sdk.doc(st.db,'clubs',st.clubId,'profiles',data.id),data);
        },members('second-profile'));
        await a.page.waitForFunction(()=>window.getProfilesListenerMetrics().authorityFreshness==='fresh' &&
            window.__store.profiles['second-profile']);
        await sync(a.page);
        const after=await currentRoot(), saved=await storeInfo(a.page);
        assert.equal(after.count,green?3:2);
        assert.deepEqual([after.active,after.monthlyActive],[2,2]);
        assert.equal(after.summary.revenueTotal,800);
        assert.equal(await realCount(),3);
        const attempts=saved.statsReads.batches.flat().filter(x=>x.path==='clubs/'+club);
        if(green) {
            assert.equal(prior.history.countEvidence,null);
            assert.equal(prior.history.lastVerifiedCount.count,2);
            assert(attempts.every(x=>!('cachedInvCount'in x.patch)&&!x.patch.superAdminStats?.inventoryCountProof));
            const writesBefore=saved.statsReads.batches.length;
            const repeated=[(await sync(a.page)).reason,(await sync(a.page)).reason];
            assert(repeated.every(reason=>reason==='unchanged-payload'));
            assert.equal((await storeInfo(a.page)).statsReads.batches.length,writesBefore);
        } else {
            assert.equal(prior.history.countEvidence.count,2);
            assert(attempts.some(x=>x.patch.cachedInvCount===2&&x.patch.superAdminStats?.inventoryCount===2));
        }
        report('A đổi hội viên sau khi B công bố thêm phiếu',{beforePublicationA:prior,after,serverCount:3,rootWrites:attempts,
            callToAckMs:Math.round(ack-started),observerStockMs:Math.round(arrival-ack)});
        if(!green) {
            await a.page.bringToFront();await a.page.evaluate(()=>window.refreshInventoryHistory('fixture'));
            assert.equal((await waitCount(a,3)).count,3);
            report('Refresh đầu vào xác minh lại 3 phiếu',{root:await currentRoot()});
        } else {
            await a.page.bringToFront();
            await waitStockSource(a,3);
            await a.page.evaluate(()=>{window.__holdNextStockCount=true;});
            await a.page.evaluate(()=>window.refreshInventoryHistory('fixture-held-count'));
            await a.page.waitForFunction(()=>typeof window.__releaseHeldStockCount==='function');
            await b.page.bringToFront();
            const more=await b.page.evaluate(item=>window.InventoryService.addItem(item),stock(23));
            await waitStockSource(b,4);
            await b.page.evaluate(()=>window.refreshInventoryHistory('fixture-add'));
            await waitCount(b,4);
            await a.page.bringToFront();
            await waitStockSource(a,4);
            await a.page.evaluate(()=>window.refreshInventoryHistory('fixture-current-queued'));
            await a.page.evaluate(()=>window.__releaseHeldStockCount());
            const resolved=await waitCount(a,4);
            assert.equal(resolved.count,4);
            report('Kết quả count 3 đến muộn, owner hoàn tất yêu cầu mới với 4',{root:resolved,a:await storeInfo(a.page)});
            await b.page.evaluate(id=>window.InventoryService.deleteItem(id),more);
            await waitStockSource(b,3);
            await b.page.evaluate(()=>window.refreshInventoryHistory('fixture-delete'));
            await waitCount(b,3);
            await a.page.waitForFunction(()=>window.getInventoryHistoryPaginationState().stale===true);
            assert.equal((await currentRoot()).count,3);
            await sync(a.page);
            assert.equal((await currentRoot()).count,3);
            assert.equal(await realCount(),3);
            report('B xóa, A không ghi lùi sang 4',{root:await currentRoot(),a:await storeInfo(a.page)});
            await b.page.evaluate(id=>window.InventoryService.updateItem(id,{desc:'Demo điều chỉnh nội dung'}),added);
            assert.equal(await realCount(),3);
            assert.equal((await currentRoot()).count,3);
            report('Chỉnh nội dung phiếu giữ tổng 3',{root:await currentRoot(),b:await storeInfo(b.page)});
        }
    }
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL';proof.failure=String(error.stack||error);
    for(const info of devices) try {(proof.diagnostics ||= []).push(await storeInfo(info.page));} catch {}
    process.exitCode=1;console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
