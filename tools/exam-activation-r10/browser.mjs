import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';

const [webSdkDir, output, baselineRoot] = process.argv.slice(2);
assert(webSdkDir && output);
const firestoreAddress = process.env.FIRESTORE_EMULATOR_HOST;
const authAddress = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(firestoreAddress || '', /^127\.0\.0\.1:\d+$/u);
assert.match(authAddress || '', /^127\.0\.0\.1:\d+$/u);
const projectId = 'demo-exam-activation-r10-browser';
const club = 'exam-ui';
const period = '2026-Q4';
const password = 'Demo-Exam-Activation-2026';
const authOrigin = 'http://' + authAddress;
const firestoreOrigin = 'http://' + firestoreAddress;
const cdn = 'https://www.gstatic.com/firebasejs/10.7.1/';
const named = { history: 'Demo Tháng Mười', quick: 'Demo Thu Riêng', only: 'Demo Phí Thi', mixed: 'Demo Thu Hỗn Hợp', race: 'Demo Hai Thiết Bị' };
const payment = { type:'Lệ phí thi', amount:250000, examTitle:'Thi Quý 4/2026', profileId:'history', studentName:named.history,
    date:'2026-10-28', txMonth:'2026-10', timestamp:Date.UTC(2026,9,28), branch:'CS1',
    currentBeltAtPayment:'Đai vàng - Cấp 7', examTargetBelt:'Đai xanh lá - Cấp 6' };
const env = await initializeTestEnvironment({ projectId, firestore: { host:'127.0.0.1', port:+firestoreAddress.split(':')[1],
    rules:fs.readFileSync('firestore.rules','utf8') } });
const operatorDb = env.authenticatedContext('r9-test-observer',{role:'super_admin'}).firestore();
const proof = { firestore:'Emulator', auth:'Emulator', webSdk:'10.7.1', cases:[] };
const report = (test, fields = {}) => {
    proof.cases.push({ test, status:'PASS', ...fields });
    console.log(test);
};
const servers = [];
let browser;
let raceReads = 0;
let releaseRace;
const raceBarrier = new Promise(resolve => { releaseRace = resolve; });

const bridges = {
    'firebase-app.js': `import * as sdk from './firebase-app-vendor.js'; export * from './firebase-app-vendor.js';
        export function initializeApp(options, name) { return sdk.initializeApp({ ...options,
            projectId:${JSON.stringify(projectId)}, apiKey:'demo-key', authDomain:'localhost' }, name); }`,
    'firebase-auth.js': `import * as sdk from './firebase-auth-vendor.js'; export * from './firebase-auth-vendor.js';
        const refs = new WeakSet(); export function getAuth(app) { const auth=sdk.getAuth(app);
        if (!refs.has(auth)) sdk.connectAuthEmulator(auth,${JSON.stringify(authOrigin)},{disableWarnings:true});
        refs.add(auth); return auth; }`,
    'firebase-firestore.js': `import * as sdk from './firebase-firestore-vendor.js'; export * from './firebase-firestore-vendor.js';
        const refs = new WeakSet(); export function getFirestore(app) { const db=sdk.getFirestore(app);
        if (!refs.has(db)) sdk.connectFirestoreEmulator(db,'127.0.0.1',${+firestoreAddress.split(':')[1]});
        refs.add(db); return db; }
        export async function getDocFromServer(ref) {
            const snap=await sdk.getDocFromServer(ref);
            if (ref.path==='clubs/exam-ui/examObligations/2026-Q4/participants/race' && !snap.exists()) await window.examRaceBeforeCommit();
            return snap;
        }`,
};
for (const name of Object.keys(bridges)) {
    bridges[name.replace('.js','-vendor.js')] = fs.readFileSync(path.join(webSdkDir,name),'utf8');
}

async function serve(root) {
    const dir = path.resolve(root, 'public');
    const server = http.createServer((request,response)=>{
        const route = new URL(request.url, 'http://qa.local').pathname;
        const file = path.resolve(dir, route === '/' ? 'index.html' : '.' + route);
        if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
        const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'};
        response.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'});
        response.end(fs.readFileSync(file));
    });
    servers.push(server);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return 'http://127.0.0.1:'+server.address().port;
}

async function register(alias) {
    const email = `${alias}@example.test`;
    const request = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    const response = await request.json();
    assert(request.ok, 'Auth Emulator account setup failed');
    return { uid:response.localId, email };
}

async function enter(origin, user, width, superAdmin = false) {
    const mobile = width < 600;
    const context = await browser.newContext({ viewport:{width,height:900}, timezoneId:'Asia/Ho_Chi_Minh',
        isMobile:mobile, hasTouch:mobile, serviceWorkers:'block' });
    await context.route('**/*', route=>{
        const url = new URL(route.request().url());
        if ([origin, authOrigin, firestoreOrigin].includes(url.origin)) return route.continue();
        const key = url.href.startsWith(cdn) && url.href.slice(cdn.length);
        if (key && Object.hasOwn(bridges,key)) return route.fulfill({
            contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:bridges[key],
        });
        return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    await page.exposeFunction('examRaceBeforeCommit', async ()=>{
        if (++raceReads === 2) releaseRace();
        await raceBarrier;
    });
    const prompts = [], errors = [], logs = [];
    page.on('console', entry=>{ if (entry.type()==='error' || entry.type()==='warning') logs.push(entry.text()); });
    page.on('pageerror', error=>errors.push(error.message));
    page.on('dialog', async dialog=>{
        if (dialog.type()==='prompt') await dialog.accept('300000');
        else {
            prompts.push(dialog.message());
            await dialog.accept();
        }
    });
    await page.clock.setFixedTime(new Date('2026-12-02T05:00:00Z'));
    await page.goto(origin);
    await page.waitForFunction(()=>window.MAIN_JS_LOADED && window.__appLoaded);
    await page.locator('#emailInput').fill(user.email);
    await page.locator('#passInput').fill(password);
    await page.locator('#btnLogin').click();
    if (superAdmin) {
        await page.locator('#sysClubListMain .sa-cfg-btn:visible').first().waitFor({state:'visible',timeout:20000});
        await page.waitForFunction(()=>window.__verifiedAuthContextState?.ready && window.userRole==='super_admin');
        return { page, context, mobile, prompts, errors, logs };
    }
    await page.locator('#mainApp').waitFor({ state:'visible' });
    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);
    // Capture the post-commit receipt call. The test has no external QR or printer.
    await page.evaluate(()=>{
        const originalToast = window.showToast;
        window.__examTestToasts=[];
        window.showToast=(...args)=>{ window.__examTestToasts.push(String(args[0])); return originalToast(...args); };
        window.__r9ReceiptCalls=[];
        window.exportReceipt=async (...args)=>{ window.__r9ReceiptCalls.push(args.slice(0,9)); return {ok:true}; };
    });
    return { page, context, mobile, prompts, errors, logs };
}

async function openExam({page,mobile}) {
    if (mobile) {
        await page.locator('#mobileNavMore').tap();
        await page.locator('#mobileMoreExam').tap();
    } else await page.locator('#btn_exam').click();
    await page.waitForFunction(()=>window.__store?._lastExamRenderReason==='exam-quarter-evidence');
}
const row = (page,id) => page.locator(`#examList [data-exam-profile-id="${id}"]`);
const pay = page => page.locator('#multiItemModal button[onclick="processMultiItem(\'pay\')"]');
const claim = (id, quarter = period) => sdk.doc(operatorDb,'clubs',club,'examObligations',quarter,'participants',id);
const profileRef = id => sdk.doc(operatorDb,'clubs',club,'profiles',id);
const getClaim = id => sdk.getDocFromServer(claim(id));
const txRef = id => sdk.doc(operatorDb,'clubs',club,'transactions',id);

async function configureBundle(info, id, { tuition = false, other = false } = {}) {
    const { page, mobile } = info;
    if (mobile) await page.locator('#mobileNavTuition').tap();
    else await page.locator('#btn_tx').click();
    await page.locator('#btnMultiItem').click();
    await page.locator('#mi_name_search').fill(named[id]);
    await page.locator('#mi-autocomplete-list').getByText(named[id],{exact:true}).click();
    assert.equal(await page.locator('#mi_name').inputValue(), id);
    await page.locator('#mi_tuition_enabled').setChecked(tuition);
    await page.locator('#mi_exam_toggle').check();
    await page.locator('#mi_exam_title').fill('Thi Quý 4/2026');
    await page.locator('#mi_exam_display').fill('300000');
    if (other) {
        await page.locator('#mi_other_toggle').check();
        await page.locator('#mi_other_desc').fill('Tài liệu');
        await page.locator('#mi_other_display').fill('50000');
    }
    assert.equal(await page.locator('#mi_exam_actual').inputValue(),'300000');
}

async function submitBundle(info,id) {
    await pay(info.page).click();
    await info.page.locator('#multiItemModal').waitFor({state:'hidden',timeout:12000}).catch(async error=>{
        throw new Error('Bundle ' + id + ' remained open. ' + info.prompts.join(' | ') + ' ' + (await info.page.locator('#toastMessage').textContent()), {cause:error});
    });
    const saved = await getClaim(id);
    assert(saved.exists());
    return (await sdk.getDocFromServer(txRef(saved.data().receiptId))).data();
}


try {
    const [first,second,operator] = await Promise.all([register('exam-admin'),register('exam-second'),register('exam-operator')]);
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), batch=sdk.writeBatch(db);
        for (const user of [first,second,operator]) batch.set(sdk.doc(db,'users',user.uid),{
            clubId:club, role:user===operator?'super_admin':'admin', status:'active',
        });
        batch.set(sdk.doc(db,'clubs',club),{clubName:'CLB kiểm tra',expiryDate:'2030-12-31',accountStatus:'active'});
        batch.set(sdk.doc(db,'clubs',club,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(db,'clubs',club,'settings','general'),{examFee:300000});
        for (const [profileId,displayName] of Object.entries(named)) {
            batch.set(sdk.doc(db,'clubs',club,'profiles',profileId),{profileId,displayName,status:'active',branch:'CS1',
                belt:payment.currentBeltAtPayment,joinDate:'2026-11-01',tuitionFee:500000,
                paidUntil:'2026-11',paidMonths:['2026-11']});
        }
        batch.set(sdk.doc(db,'clubs',club,'transactions','historical'),{
            ...payment, oldAuditAt:sdk.Timestamp.fromMillis(payment.timestamp),
        });
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--disable-background-networking']});
    if (baselineRoot) {
        const old = await enter(await serve(baselineRoot), first, 390);
        await openExam(old);
        assert(await row(old.page,'quick').getByRole('button',{name:'Thu phí'}).isDisabled());
        await configureBundle(old,'only');
        const [incident] = await Promise.all([old.page.waitForEvent('dialog'), pay(old.page).click()]);
        assert.equal(incident.message(),'Lỗi: Quý thi chưa được đối soát và mở thu lệ phí tại CLB này.');
        assert.equal((await getClaim('only')).exists(),false);
        report('R9 reproduced the incident toast on Thu gộp before any receipt or claim was written');
        await old.context.close();
    }
    const origin=await serve(process.cwd());
    const before=await enter(origin,first,390);
    await openExam(before);
    assert(await row(before.page,'quick').getByRole('button',{name:'Thu phí'}).isDisabled());
    await configureBundle(before,'only');
    const [closed] = await Promise.all([before.page.waitForEvent('dialog'), pay(before.page).click()]);
    assert.match(closed.message(),/QUÝ IV\/2026 chưa mở thu/);
    await before.page.waitForFunction(()=>!window.processMultiItem.__atomicInFlight);
    assert.equal((await getClaim('only')).exists(),false);
    const desktop=await enter(origin,first,1280);
    await openExam(desktop);
    assert(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isDisabled());
    const sa = await enter(origin,operator,390,true);
    await sa.page.locator('#sysClubListMain .sa-cfg-btn:visible').first().click();
    await sa.page.locator('#sysClubListMain [data-sa-exam-activate]:visible').click();
    const panel = sa.page.locator('#saExamActivationDialog');
    await panel.waitFor({state:'visible',timeout:8000}).catch(async error=>{
        const diagnostics = await sa.page.evaluate(async ()=>{
            const s = window.__store, a = window.__verifiedAuthContextState;
            const result = { ready:a?.ready, matchingUser:a?.uid===s?.auth?.currentUser?.uid,
                role:a?.role, hasDb:!!s?.db, loadedClubs:window._saClubData?.clubDataList?.length,
                dialog:!!document.getElementById('saExamActivationDialog'), currentUser:!!s?.currentUser?.uid,
                toast:window.__examTestToasts?.at(-1) };
            try { await import('/js/modules/examActivationPanel.js?v=a9r18-exam-activation-r10-20261202'); }
            catch (failure) { result.importError = failure.message; }
            return result;
        });
        throw new Error(JSON.stringify(diagnostics) + ' errors ' + JSON.stringify(sa.errors)
            + ' console ' + JSON.stringify(sa.logs.slice(-5)), {cause:error});
    });
    assert.equal(await panel.locator('#saExamActivationQuarter').inputValue(),'4');
    assert.equal(await panel.locator('#saExamActivationYear').inputValue(),'2026');
    await panel.getByRole('button',{name:'Kiểm tra dữ liệu'}).click();
    await panel.getByRole('button',{name:'Mở thu quý này'}).waitFor({state:'visible',timeout:15000}).catch(async error=>{
        throw new Error(await panel.locator('#saExamActivationStatus').textContent(), {cause:error});
    });
    assert.match(await panel.locator('#saExamActivationStatus').textContent(),/1 võ sinh đã nộp · 0 phiếu cần đối soát/);
    assert.equal((await getClaim('history')).exists(),false);
    assert.equal((await sdk.getDocFromServer(txRef('historical'))).data().examPeriod,undefined);
    await panel.getByRole('button',{name:'Mở thu quý này'}).click();
    await sa.page.waitForFunction(()=>/QUÝ IV\/2026 đã mở thu/.test(document.getElementById('saExamActivationStatus')?.textContent),{timeout:20000});
    assert.equal((await sdk.getDocFromServer(txRef('historical'))).data().amount,250000);
    assert.equal((await getClaim('history')).data().receiptId,'historical');
    report('SuperAdmin reviewed and opened the quarter through the signed-in application without running a command');
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"] button')?.disabled === false
        && document.querySelector('#examList [data-exam-profile-id="history"]')?.dataset.examPaymentState === 'PAID');

    const mobile=before;
    await mobile.page.locator('#mi_exam_title').fill('Thi Quý 1/2027');
    const [otherQuarter] = await Promise.all([mobile.page.waitForEvent('dialog'), pay(mobile.page).click()]);
    assert.match(otherQuarter.message(),/QUÝ I\/2027 chưa mở thu/);
    await mobile.page.waitForFunction(()=>!window.processMultiItem.__atomicInFlight);
    assert.equal((await getClaim('only')).exists(),false);
    report('Opening Quý IV leaves a different quarter closed');
    await mobile.page.locator('#mi_exam_title').fill('Thi Quý 4/2026');
    await mobile.page.evaluate(()=>{ delete window.__store.clubData.examQuarterSealV1; });
    const only=await submitBundle(mobile,'only');
    assert.deepEqual(only.components.map(c=>[c.kind,c.amount]),[['exam',300000]]);
    assert.deepEqual((await sdk.getDocFromServer(profileRef('only'))).data().paidMonths,['2026-11']);
    const printed=await mobile.page.evaluate(()=>window.__r9ReceiptCalls.at(-1));
    assert.equal(printed[1],300000);
    assert.equal(printed[8][0].kind,'exam');
    report('Same Admin session retried the blocked Thu gộp payment with stale clubData and collected 300000 VND',{width:390});
    assert(await row(desktop.page,'history').getByRole('button',{name:'Hủy'}).isDisabled());
    await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).click();
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"]')?.dataset.examPaymentState==='PAID');
    const quick=(await getClaim('quick')).data();
    assert.equal(quick.amount,300000);
    assert.equal((await sdk.getDocFromServer(txRef(quick.receiptId))).data().examPeriod,period);
    report('The already-open Exam tab unlocked and collected a standalone 300000 VND fee',{width:1280});

    await configureBundle(mobile,'mixed',{tuition:true,other:true});
    const mixed=await submitBundle(mobile,'mixed');
    assert.deepEqual(mixed.components.map(c=>[c.kind,c.amount]),[['tuition',500000],['exam',300000],['other',50000]]);
    assert.equal(mixed.amount,850000);
    assert.equal(mixed.examAmount,300000);
    assert.equal((await sdk.getDocFromServer(profileRef('mixed'))).data().paidUntil,'2026-12');
    report('Thu gộp preserved tuition and the other fee within the same commit',{kind:mixed.type,total:mixed.amount,exam:mixed.examAmount});

    await configureBundle(mobile,'race');
    await Promise.all([row(desktop.page,'race').getByRole('button',{name:'Thu phí'}).click(),pay(mobile.page).click()]);
    await Promise.all([desktop.page,mobile.page].map(page=>page.waitForFunction(()=>!window.quickCollectExam?.__inFlight
        && !window.processMultiItem?.__atomicInFlight)));
    assert.equal(raceReads,2);
    const paid = await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('profileId','==','race')));
    assert.equal(paid.size,1);
    assert.equal((await getClaim('race')).data().receiptId,paid.docs[0].id);
    report('Concurrent Exam and Thu gộp submissions across devices created one fee',{clients:2,receipts:paid.size});
    if (await mobile.page.locator('#multiItemModal').isVisible()) {
        await mobile.page.evaluate(()=>window.closeModal('multiItemModal'));
    }
    await openExam(mobile);
    await mobile.page.waitForFunction(()=>document.getElementById('exam_registered_count_tab').textContent==='5 người');
    const revenue=await mobile.page.locator('#sum_exam_tab').textContent();
    assert.equal(revenue,'1.450.000 ₫');
    assert.deepEqual(desktop.errors.concat(mobile.errors),[]);
    report('Quarter report includes history and four new payments',{revenue,registered:5});

    proof.status='PASS';
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
