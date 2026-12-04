async function verifyProfileIdentityInUI(desktop) {
    const page=desktop.page;
    await page.bringToFront();
    const display='Demo Tên Hiển Thị Trùng';
    const names=['history','race'];
    const before=await Promise.all(names.map(id=>sdk.getDocFromServer(profileRef(id))));
    const historicalBefore=(await sdk.getDocFromServer(txRef('historical'))).data();
    async function assertProfile(id, expectedStatus) {
        const snap=await sdk.getDocFromServer(profileRef(id));
        assert(snap.exists());
        assert.equal(snap.id,id);
        assert.equal(snap.data().displayName,display);
        if(expectedStatus) assert.equal(snap.data().status,expectedStatus);
        return snap.data();
    }
    for(const id of names) {
        await page.evaluate(id=>window.openProfile(id),id);
        assert.equal(await page.locator('#m_old_name').inputValue(),id);
        await page.waitForFunction(() => document.getElementById('m_shift')?.disabled === false);
        await page.locator('#m_name_input').fill(display);
        const priorDialogs=desktop.prompts.length;
        await page.evaluate(()=>window.updateProfile());
        assert.deepEqual(desktop.prompts.slice(priorDialogs),[],`Profile save ${id} showed an error`);
        await assertProfile(id,'active');
        await page.waitForFunction(({id,display})=>window.__store?.profiles?.[id]?.displayName===display,{id,display});
    }
    assert.equal((await sdk.getDocFromServer(profileRef(display))).exists(),false);
    await page.evaluate(async ()=>{
        document.getElementById('filterMonth').value='2026-12';
        await window.handleFilterMonthChange('2026-12','demo-stable-profile');
    });
    await page.locator('#btn_debt').click();
    const debt=page.locator('#debtList [data-debt-id="history"]');
    await debt.getByText(display,{exact:true}).click();
    assert.equal(await page.locator('#m_old_name').inputValue(),'history');
    await page.evaluate(()=>window.closeModal());
    const debtOther=page.locator('#debtList [data-debt-id="race"]');
    await debtOther.getByText(display,{exact:true}).waitFor({state:'visible'});
    await debt.getByRole('button',{name:'🚫 Nghỉ',exact:true}).click();
    await page.waitForFunction(()=>window.__store?.profiles?.history?.status==='quit');
    await assertProfile('history','quit');
    await assertProfile('race','active');
    await page.locator('#btn_quit').click();
    await page.locator('#quitList [data-quit-id="history"]').getByRole('button',{name:'🔄 Khôi phục'}).click();
    assert.equal(await page.locator('#m_old_name').inputValue(),'history');
    await page.waitForFunction(() => !document.getElementById('m_shift').disabled);
    await page.locator('#m_status').selectOption('active');
    await page.evaluate(()=>window.updateProfile());
    await page.waitForFunction(()=>window.__store?.profiles?.history?.status==='active');
    await assertProfile('history','active');
    await assertProfile('race','active');
    assert.deepEqual((await sdk.getDocFromServer(txRef('historical'))).data(),historicalBefore);
    await openExam(desktop);
    for (const id of names) {
        const participant=row(page,id);
        assert.equal(await participant.getByRole('checkbox').getAttribute('value'),id);
        await participant.getByRole('button',{name:display,exact:true}).click();
        assert.equal(await page.locator('#m_old_name').inputValue(),id);
        await page.evaluate(()=>window.closeModal());
    }
    const [download]=await Promise.all([page.waitForEvent('download'),exportPaid(page).click()]);
    const book=readXlsx.read(fs.readFileSync(await download.path()),{type:'buffer'});
    const list=readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1});
    const exported=list.filter(r=>r.includes(display));
    assert.equal(exported.length,2);
    const claims=await Promise.all(names.map(id=>getClaim(id)));
    assert(claims.every(claim=>claim.exists()));
    const raw=await Promise.all(claims.map(claim=>sdk.getDocFromServer(txRef(claim.data().receiptId))));
    assert.deepEqual(raw.map(snapshot=>snapshot.data().profileId),names);
    // The registration workbook is display-facing. Physical identity is anchored
    // by two distinct participant rows and separately verified claims/receipts.
    assert.equal(new Set(claims.map(claim=>claim.data().receiptId)).size,2);
    return {status:'PASS',profileIds:names,previousNames:before.map(snapshot=>snapshot.data().displayName),
        display,examRows:2,workbookRows:exported,workbookSheets:book.SheetNames,receiptIds:raw.map(snapshot=>snapshot.id),
        debtActions:'stable-id',restore:'verified',historicalReceiptUnchanged:true};
}
