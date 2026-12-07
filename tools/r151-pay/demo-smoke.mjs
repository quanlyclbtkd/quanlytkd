import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { decodeFinancialDocument } from '../../js/core/examFinancialDocument.js';

const [output] = process.argv.slice(2);
const projectId='demo-a9r18-r151-check', origin='http://127.0.0.1:4173', club='demo-r151-clb';
assert(output);
assert.equal(process.env.GCLOUD_PROJECT,projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8180');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const expected=runtimeHash(process.cwd()), cases=[], diagnostics=[];
let browser, env;
const record=(test,properties={})=>cases.push({test,status:'PASS',...properties});
try {
    let ready;
    const deadline=Date.now()+35000;
    while (!ready && Date.now() < deadline) {
        ready=await fetch(origin+'/demo-status.json').then(r=>r.ok?r.json():null).catch(()=>null);
        if (!ready) await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.deepEqual(ready,{projectId,runtimeSHA256:expected,origin,period:'2026-Q4'});
    env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8180}});
    const observer=env.authenticatedContext('demo-smoke-observer',{role:'super_admin'}).firestore();
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),
        args:['--no-sandbox','--disable-background-networking']});
    const page=await browser.newPage({timezoneId:'Asia/Ho_Chi_Minh',viewport:{width:1280,height:900}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{
        if (message.type()==='warning' || message.type()==='error') diagnostics.push(message.text());
    });
    page.on('dialog',async dialog=>{
        diagnostics.push(dialog.message());
        if (dialog.type()==='prompt') {
            await dialog.accept(/lý do/iu.test(dialog.message())?'Demo: đối chiếu ghi nhận':'300000');
        } else await dialog.accept();
    });
    await page.clock.setFixedTime(new Date('2026-12-05T05:00:00Z'));
    await page.goto(origin);
    await page.locator('#emailInput').fill('admin-r151@example.test');
    await page.locator('#passInput').fill('R151-Demo-Thu-2026!');
    await page.locator('#btnLogin').click();
    await page.locator('#mainApp').waitFor({state:'visible'});
    await page.waitForFunction(()=>window.__verifiedAuthContextState?.ready && window.__store?.profiles?.['demo-hoc']);
    assert.equal(await page.evaluate(()=>window._fb_init.getFirestore && window.__store.db.app.options.projectId),projectId);
    record('Đăng nhập Admin demo và mở mã trong public/', {origin});
    await page.evaluate(async () => window.quickPay('demo-hoc','2026-12','CS1','100000',true));
    const profile = await sdk.getDocFromServer(sdk.doc(observer,'clubs',club,'profiles','demo-hoc'));
    assert.equal(profile.data().paidUntil,'2026-12');
    const txs=sdk.collection(observer,'clubs',club,'transactions');
    const fetched=await sdk.getDocsFromServer(txs);
    const tuition=fetched.docs.filter(doc=>doc.data().type==='Học phí');
    assert.equal(tuition.length,1);
    assert.equal(tuition[0].data().amount,100000);
    assert.deepEqual(tuition[0].data().packageMonths,['2026-12']);
    record('Thu nhanh Học phí cập nhật đúng một phiếu và tháng',{amount:100000,paidUntil:'2026-12'});
    const dismissReceipt=async()=>{
        const modal=page.locator('#receiptModal');
        if (await modal.isVisible()) await modal.getByRole('button',{name:/^đóng$/iu}).click();
    };
    await dismissReceipt();
    const row=id=>page.locator(`#examList [data-exam-profile-id="${id}"]`);
    await page.locator('#btn_exam').click();
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    await row('demo-thi').getByRole('button',{name:/Thu phí/u}).click();
    await page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="demo-thi"]')?.dataset.examPaymentState==='PAID',null,
        {timeout:18000}).catch(async error=>{
        diagnostics.push(await page.locator('#toastMessage').textContent());
        diagnostics.push(await row('demo-thi').textContent());
        throw error;
    });
    const quarter=sdk.doc(observer,'clubs',club,'examObligations','2026-Q4');
    const claim=sdk.doc(quarter,'participants','demo-thi');
    const paid=(await sdk.getDocFromServer(claim)).data();
    assert.equal(paid.amount,300000);
    assert.equal((await sdk.getDocFromServer(sdk.doc(txs,paid.receiptId))).data().examPeriod,'2026-Q4');
    record('Thu lệ phí Thi đai gắn claim và phiếu của Q4/2026',{amount:300000,quarter:'2026-Q4'});
    await dismissReceipt();
    await page.locator('#btn_tx').click();
    await page.locator('#btnMultiItem').click();
    await page.locator('#mi_name_search').fill('Demo Thu gộp');
    await page.locator('#mi-autocomplete-list').getByText('Demo Thu gộp',{exact:true}).click();
    await page.locator('#mi_tuition_enabled').check();
    await page.locator('#mi_tuition_month').fill('2026-12');
    await page.locator('#mi_tuition_pkg').selectOption('1');
    await page.locator('#mi_exam_toggle').check();
    await page.locator('#mi_exam_title').fill('Thi Quý 4/2026');
    await page.locator('#mi_exam_display').fill('300000');
    await page.locator('#multiItemModal button[onclick="processMultiItem(\'pay\')"]').click();
    await page.locator('#multiItemModal').waitFor({state:'hidden'});
    const bundleClaim=(await sdk.getDocFromServer(sdk.doc(quarter,'participants','demo-gop'))).data();
    const bundleDoc=(await sdk.getDocFromServer(sdk.doc(txs,bundleClaim.receiptId))).data();
    assert.equal(bundleDoc.amount,400000);
    assert.deepEqual(decodeFinancialDocument(bundleDoc).components.map(part=>[part.kind,part.amount]),
        [['tuition',100000],['exam',300000]]);
    assert.equal((await sdk.getDocFromServer(sdk.doc(observer,'clubs',club,'profiles','demo-gop'))).data().paidUntil,'2026-12');
    record('Thu gộp tạo một phiếu 400.000 đồng, đúng Học phí và Thi đai',{amount:400000,paidUntil:'2026-12',quarter:'2026-Q4'});
    await dismissReceipt();
    await page.locator('#btn_exam').click();
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    await row('demo-huy').getByRole('button',{name:'Hủy ghi nhận',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="demo-huy"]')?.dataset.examPaymentState==='CANCELLED');
    assert((await sdk.getDocFromServer(sdk.doc(quarter,'cancellations','demo-exam-original'))).exists());
    assert.equal((await sdk.getDocFromServer(sdk.doc(txs,'demo-exam-original'))).data().amount,300000);
    record('Hủy demo giữ số tiền phiếu và có bản ghi kiểm toán',{quarter:'2026-Q4'});
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    const releaseChecks=[];
    page.on('request',request=>{
        if(new URL(request.url()).pathname==='/js/core/exam-export-release.json') releaseChecks.push(request.url());
    });
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:35000}),page.evaluate(()=>window.exportExamPaidList())]);
    const xlsx=createRequire(import.meta.url)('../exam-participant-identity-r14/fixtures/xlsx.bundle.js');
    const workbook=xlsx.read(fs.readFileSync(await file.path()),{type:'buffer'});
    const sheet=xlsx.utils.sheet_to_json(workbook.Sheets.DS_ToanBo,{header:1});
    assert.equal(sheet.filter(row=>typeof row[0]==='number').length,2);
    assert(sheet[2][0].includes('600.000 ₫'));
    assert.equal(releaseChecks.length,2);
    record('XLSX sau Hủy kiểm dấu phát hành hai lần và còn hai hồ sơ',{quarter:'2026-Q4',amount:600000,rows:2,releaseChecks:2});
    assert.deepEqual(errors,[]);
    fs.writeFileSync(output,JSON.stringify({status:'PASS',runtimeSHA256:expected,cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(output,JSON.stringify({status:'FAIL',runtimeSHA256:expected,cases,diagnostics:diagnostics.slice(-12),failure:String(error.stack || error)},null,2)+'\n');
    throw error;
} finally {
    await browser?.close();
    await env?.cleanup();
}
