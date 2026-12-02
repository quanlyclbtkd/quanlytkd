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
const projectId = 'demo-exam-auto-r11-browser';
const club = 'exam-ui';
const period = '2026-Q4';
const password = 'Demo-Exam-Automatic-2026';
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

async function enter(origin, user, width) {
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
    const [first,second] = await Promise.all([register('exam-admin'),register('exam-second')]);
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), batch=sdk.writeBatch(db);
        for (const user of [first,second]) batch.set(sdk.doc(db,'users',user.uid),{
            clubId:club, role:'admin', status:'active',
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
        const [blocked] = await Promise.all([old.page.waitForEvent('dialog'),pay(old.page).click()]);
        assert.match(blocked.message(),/chưa mở thu/);
        assert.equal((await getClaim('only')).exists(),false);
        report('R10 predecessor required a manual opening before collection');
        await old.context.close();
    }
    const origin=await serve(process.cwd());
    const mobile=await enter(origin,first,390), desktop=await enter(origin,second,1280);
    await openExam(desktop);
    assert.equal(await row(desktop.page,'history').getAttribute('data-exam-payment-state'),'PAID');
    assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isEnabled(),true);
    const quarterRef = value => sdk.doc(operatorDb,'clubs',club,'examObligations',value);
    assert.equal((await sdk.getDocFromServer(quarterRef(period))).exists(),false);
    await configureBundle(mobile,'only');
    const only=await submitBundle(mobile,'only');
    assert.deepEqual(only.components.map(c=>[c.kind,c.amount]),[['exam',300000]]);
    assert.deepEqual((await sdk.getDocFromServer(profileRef('only'))).data().paidMonths,['2026-11']);
    const printed=await mobile.page.evaluate(()=>window.__r9ReceiptCalls.at(-1));
    assert.equal(printed[1],300000);
    assert.equal(printed[8][0].kind,'exam');
    assert.equal((await sdk.getDocFromServer(quarterRef(period))).data().schema,'automatic-quarter-v1');
    assert.deepEqual((await getClaim('history')).data(),{receiptId:'historical',amount:250000,origin:'history'});
    assert.equal((await sdk.getDocFromServer(txRef('historical'))).data().amount,250000);
    report('An ordinary Admin self-prepared the quarter and collected on the first Thu gộp submission',{width:390});

    await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).click();
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"]')?.dataset.examPaymentState==='PAID');
    const quick=(await getClaim('quick')).data();
    assert.equal(quick.amount,300000);
    assert.equal((await sdk.getDocFromServer(txRef(quick.receiptId))).data().examPeriod,period);
    report('Thi đai collected the same quarter without a settings flow',{width:1280});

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

    const upcoming='2027-Q1';
    assert.equal((await sdk.getDocFromServer(quarterRef(upcoming))).exists(),false);
    await configureBundle(mobile,'only');
    await mobile.page.locator('#mi_exam_title').fill('Thi Quý 1/2027');
    await pay(mobile.page).click();
    await mobile.page.locator('#multiItemModal').waitFor({state:'hidden',timeout:15000});
    const later = await sdk.getDocFromServer(claim('only',upcoming));
    assert.equal(later.data().amount,300000);
    assert.equal((await sdk.getDocFromServer(txRef(later.data().receiptId))).data().examPeriod,upcoming);
    assert.equal((await sdk.getDocFromServer(quarterRef(upcoming))).data().schema,'automatic-quarter-v1');
    report('The next quarter opened from the first ordinary Admin payment',{period:upcoming});

    const spring='2027-Q2';
    assert.equal((await sdk.getDocFromServer(quarterRef(spring))).exists(),false);
    await desktop.page.locator('#filterMonth').fill('2027-04');
    await desktop.page.locator('#filterMonth').dispatchEvent('change');
    await desktop.page.waitForFunction(()=>document.getElementById('examQuarterLabel')?.textContent==='QUÝ II/2027'
        && document.querySelector('#examList [data-exam-profile-id="quick"] button')?.disabled === false);
    await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).click();
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"]')?.dataset.examPaymentState==='PAID');
    const laterQuick=await sdk.getDocFromServer(claim('quick',spring));
    assert.equal(laterQuick.data().amount,300000);
    assert.equal((await sdk.getDocFromServer(quarterRef(spring))).data().schema,'automatic-quarter-v1');
    report('Thi đai can also prepare a fresh quarter on its first payment',{period:spring});

    proof.status='PASS';
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
