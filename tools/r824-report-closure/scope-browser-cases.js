const secondClub = 'demo-report-scope-second';
const date = '2026-12-02';
const description = 'Demo form held in old session';
proof.runtimeSHA256 = process.env.R824_RUNTIME_SHA256;

async function seedScopeFixture(admin, other, coach) {
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const batch = sdk.writeBatch(db);
        for (const [clubId,user,amount] of [[club,admin,18000],[secondClub,other,25000]]) {
            const root = sdk.doc(db,'clubs',clubId);
            batch.set(root,{clubName:'CLB Demo '+clubId,accountStatus:'active',expiryDate:'2030-12-31'});
            batch.set(sdk.doc(db,'users',user.uid),{clubId,role:'admin',status:'active'});
            batch.set(sdk.doc(root,'settings','main_config'),{branchCount:2});
            for (const [id,branch] of [['quick','CS1'],['branch-two','CS2']]) {
                batch.set(sdk.doc(root,'profiles',id),{profileId:id,displayName:clubId+' '+id,
                    status:'active',branch,belt:'Đai vàng - Cấp 7',joinDate:'2026-10-01',tuitionFee:500000});
            }
            batch.set(sdk.doc(root,'transactions','seed-cash'),{type:'Thu khác',branch:'CS1',date,txMonth:'2026-12',amount});
        }
        const coachData = {clubId:club,role:'coach',status:'active',branch:'CS1',
            allowedBranches:['CS1','CS2'],assignmentVersion:'demo-scope-coach-v1'};
        batch.set(sdk.doc(db,'users',coach.uid),coachData);
        batch.set(sdk.doc(db,'clubs',club,'coaches',coach.uid),coachData);
        await batch.commit();
    });
}

async function loginInSameDocument(page, user, expectedClub) {
    await page.evaluate(async ({email,password}) => {
        const {getAuth,signInWithEmailAndPassword}=window._fb_init;
        await signInWithEmailAndPassword(getAuth(),email,password);
    },{email:user.email,password});
    await page.waitForFunction(({uid,expectedClub}) => window.__verifiedAuthContextState?.ready &&
        window.__verifiedAuthContextState.uid === uid && window.__verifiedAuthContextState.clubId === expectedClub &&
        Object.hasOwn(window.__store?.profiles || {},'quick'),{uid:user.uid,expectedClub});
}

async function guardExportAtAwait(page, method, reason, transition, downloadTrace) {
    const previous = downloadTrace.length;
    await page.evaluate(({method,reason}) => {
        const realEnsure=window.ensureXlsxReady;
        window.__scopeExportWait={reached:false,release:null,restore:()=>{window.ensureXlsxReady=realEnsure;}};
        window.ensureXlsxReady=async label => {
            if (label === reason) {
                await new Promise(resolve=>{
                    Object.assign(window.__scopeExportWait,{reached:true,release:resolve});
                });
            }
            return realEnsure(label);
        };
        window.__scopeExportWait.result=Promise.resolve().then(()=>window[method]())
            .then(result=>({result:result ?? null}),error=>({code:error.code ?? '',message:error.message}));
    },{method,reason});
    await page.waitForFunction(() => window.__scopeExportWait?.reached);
    await transition();
    const result=await page.evaluate(async () => {
        const test=window.__scopeExportWait;
        test.release();
        try { return await test.result; }
        finally { test.restore(); }
    });
    assert.equal(downloadTrace.length,previous);
    assert(result?.result?.skipped === 'stale-context' || result.code === 'reports/stale-context' ||
        /Phiên\/cơ sở đã thay đổi/u.test(result.message || ''),JSON.stringify(result));
    return result;
}

async function prepareExcel(page) {
    await page.evaluate(() => {
        window.openExcelExportModal();
        document.getElementById('excel_year').value='2026';
        document.getElementById('excel_periodType').value='month';
        window.updateExcelPeriodOptions();
        document.getElementById('excel_periodValue').value='12';
    });
    await page.locator('#excelExportModal').waitFor({state:'visible'});
}

async function receipts(clubId) {
    const snap=await sdk.getDocsFromServer(sdk.collection(operatorDb,'clubs',clubId,'transactions'));
    return snap.docs.map(doc=>({id:doc.id,amount:doc.data().amount}));
}

try {
    const [admin,other,coach]=await Promise.all(['scope-primary','scope-other','scope-coach'].map(register));
    await seedScopeFixture(admin,other,coach);
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    const origin=await serve(process.cwd());
    const desktop=await enter(origin,admin,1280);
    const {page}=desktop;
    const downloadTrace=[];
    page.on('download',download=>downloadTrace.push(download.suggestedFilename()));
    for (const [target,clubId,label] of [[admin,club,'same-user new session'],[other,secondClub,'different Admin and club']]) {
        const prior=await page.evaluate(() => ({...window.__verifiedAuthContextState}));
        await page.evaluate(()=>window.openProfile('quick'));
        await page.locator('#profileModal').waitFor({state:'visible'});
        await page.locator('#m_name_input').fill(description);
        await prepareExcel(page);
        const exportResult=await guardExportAtAwait(page,'executeExcelExport','reports-excel-export',async () => {
            await page.evaluate(async () => {
                const {getAuth,signOut}=window._fb_init;
                await signOut(getAuth());
            });
            await page.waitForFunction(() => !window.__verifiedAuthContextState?.ready);
            await page.locator('#mainApp').waitFor({state:'hidden'});
            await page.locator('#excelExportModal').waitFor({state:'hidden'});
            await page.locator('#profileModal').waitFor({state:'hidden'});
            await page.evaluate(()=>window.updateProfile());
            await loginInSameDocument(page,target,clubId);
        },downloadTrace);
        const next=await page.evaluate(() => ({...window.__verifiedAuthContextState}));
        assert(next.generation > prior.generation);
        assert.equal(await page.locator('#m_name_input').inputValue(),'');
        assert.deepEqual(await receipts(club),[{id:'seed-cash',amount:18000}]);
        assert.deepEqual(await receipts(secondClub),[{id:'seed-cash',amount:25000}]);
        for (const id of [club,secondClub]) {
            const row=await sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',id,'profiles','quick'));
            assert.equal(row.data().displayName,id+' quick');
        }
        await prepareExcel(page);
        const [actual]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>window.executeExcelExport())]);
        const book=readXlsx.read(fs.readFileSync(await actual.path()),{type:'buffer'});
        const cash=readXlsx.utils.sheet_to_json(book.Sheets['2. Thu Chi'],{header:1});
        const anchor=cash.find(row=>row.includes('seed-cash'));
        const amount=clubId===club ? 18000 : 25000;
        assert(anchor?.includes(amount));
        report('Admin '+label,{formCleared:true,staleSubmitRefused:true,oldExport:exportResult,newWorkbookCash:amount});
    }

    const mobile=await enter(origin,coach,390,{coach:true});
    const coachPage=mobile.page;
    await coachPage.bringToFront();
    const actualBranch=await coachPage.evaluate(() => window.__verifiedAuthContextState?.activeBranch);
    assert.equal(actualBranch,'CS1');
    await coachPage.locator('#btn_tx').waitFor({state:'hidden'});
    const refused=await coachPage.evaluate(async () => {
        await window.executeExcelExport();
        return {message:window.__examTestToasts.at(-1),requested:window.ReportExportFacade.getMetrics().reportsModuleRequested};
    });
    assert.deepEqual(refused,{message:'HLV chỉ được xuất báo cáo Điểm danh.',requested:false});
    const coachDownloads=[];
    coachPage.on('download',download=>coachDownloads.push(download.suggestedFilename()));
    await coachPage.evaluate(()=>{document.getElementById('att_month').value='2026-12';});
    const oldAttendance=await guardExportAtAwait(coachPage,'exportAttendanceExcel','export-attendance-excel',async () => {
        const selected=await coachPage.evaluate(()=>window.selectCoachBranch('CS2'));
        assert.deepEqual(selected,{ok:true,activeBranch:'CS2'});
        await coachPage.waitForFunction(()=>window.__store?.profiles?.['branch-two'] && !window.__store?.profiles?.quick);
    },coachDownloads);
    assert.equal(await coachPage.evaluate(() => window.__verifiedAuthContextState.activeBranch),'CS2');
    report('Coach CS1 to CS2 during attendance workbook preparation',{oldAttendance,financeDenied:refused,
        oldRosterCleared:true,oldDownloads:coachDownloads.length});
    proof.status='PASS';
} catch (error) {
    proof.status='FAIL';
    proof.failure=error.stack;
    console.error(error);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
