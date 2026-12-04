import assert from 'node:assert/strict';
import { decodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';
import { prepareExamQuarter } from '../../js/services/examQuarterAutoPrepare.js';

const [webSdkDir, output, xlsxPath, baselineRoot] = process.argv.slice(2);
assert(webSdkDir && output && xlsxPath);
const readXlsx = createRequire(import.meta.url)(path.resolve(xlsxPath));
const xlsxCode = fs.readFileSync(xlsxPath, 'utf8');
const xlsxUrl = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
const firestoreAddress = process.env.FIRESTORE_EMULATOR_HOST;
const authAddress = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(firestoreAddress || '', /^127\.0\.0\.1:\d+$/u);
assert.match(authAddress || '', /^127\.0\.0\.1:\d+$/u);
const projectId = 'demo-exam-usability-r13-browser';
const club = 'exam-ui';
const period = '2026-Q4';
const password = 'Demo-Exam-Usability-2026';
const authOrigin = 'http://' + authAddress;
const firestoreOrigin = 'http://' + firestoreAddress;
const cdn = 'https://www.gstatic.com/firebasejs/10.7.1/';
const named = { history: 'Demo Tháng Mười', quick: 'Demo Thu Riêng', only: 'Demo Phí Thi', mixed: 'Demo Thu Hỗn Hợp', race: 'Demo Hai Thiết Bị', uncertain: 'Demo Cần Xác Minh' };
const payment = { type:'Lệ phí thi', amount:250000, examTitle:'Thi Quý 4/2026', profileId:'history', studentName:named.history,
    date:'2026-10-28', txMonth:'2026-10', timestamp:Date.UTC(2026,9,28), branch:'CS1',
    currentBeltAtPayment:'Đai vàng - Cấp 7', examTargetBelt:'Đai xanh lá - Cấp 6' };
const env = await initializeTestEnvironment({ projectId, firestore: { host:'127.0.0.1', port:+firestoreAddress.split(':')[1],
    rules:fs.readFileSync('firestore.rules','utf8') } });
const operatorDb = env.authenticatedContext('r9-test-observer',{role:'super_admin'}).firestore();
const proof = { firestore:'Emulator', auth:'Emulator', webSdk:'10.7.1', xlsx:'xlsx-js-style 1.2.0', cases:[] };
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
            const trace = ref.path==='clubs/exam-ui' || ref.path==='clubs/exam-ui/examObligations/2026-Q4';
            let snap;
            try { snap=await sdk.getDocFromServer(ref); }
            catch (error) {
                if (trace) (window.__examServerReads ||= []).push({path:ref.path, error:error.code || error.message});
                throw error;
            }
            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),
                cache:snap.metadata.fromCache, pending:snap.metadata.hasPendingWrites});
            if (ref.path==='clubs/exam-ui/examObligations/2026-Q4/participants/race' && !snap.exists()) await window.examRaceBeforeCommit();
            if (ref.path==='clubs/exam-ui' && window.__examTestPendingRoot) {
                window.__examTestPendingRoot=false;
                return {exists:()=>snap.exists(),data:()=>snap.data(),
                    metadata:{fromCache:snap.metadata.fromCache,hasPendingWrites:true}};
            }
            return snap;
        }
        export function runTransaction(db, callback, options) {
            return sdk.runTransaction(db, tx => {
                const get = tx.get.bind(tx);
                tx.get = async ref => {
                    const snap = await get(ref);
                    if (ref.path==='clubs/exam-ui') (window.__examCommittedRootReads ||= []).push({
                        cache:snap.metadata.fromCache,pending:snap.metadata.hasPendingWrites,exists:snap.exists(),
                    });
                    return snap;
                };
                return callback(tx);
            }, options);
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
        if (url.href === xlsxUrl) return route.fulfill({ contentType:'application/javascript', body:xlsxCode });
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
    let dismissReview = false;
    const deferReview = () => { dismissReview = true; };
    page.on('console', entry=>{ if (entry.type()==='error' || entry.type()==='warning') logs.push(entry.text()); });
    page.on('pageerror', error=>errors.push(error.message));
    page.on('dialog', async dialog=>{
        if (dialog.type()==='prompt') await dialog.accept('300000');
        else {
            prompts.push(dialog.message());
            if (dismissReview && dialog.type() === 'confirm' && dialog.message().startsWith('Đối chiếu phiếu cũ')) {
                dismissReview = false;
                await dialog.dismiss();
            } else await dialog.accept();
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
    return { page, context, mobile, prompts, errors, logs, deferReview };
}

async function openExam({page,mobile}) {
    if (mobile) {
        await page.locator('#mobileNavMore').tap();
        await page.locator('#mobileMoreExam').tap();
    } else await page.locator('#btn_exam').click();
    await page.waitForFunction(()=>window.__store?._lastExamRenderReason==='exam-quarter-evidence');
}
const row = (page,id) => page.locator(`#examList [data-exam-profile-id="${id}"]`);
const exportPaid = page => page.getByRole('button',{name:/Xuất DS Đăng Ký Thi/iu});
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
        const legacy = (id, data) => batch.set(sdk.doc(db,'clubs',club,'transactions',id),data);
        const { examTargetBelt, ...withoutTarget } = payment;
        legacy('historical',withoutTarget);
        for (const [ordinal,date] of ['2026-05-30','2026-05-31','2026-06-03'].entries()) {
            legacy('old-unmatched-'+ordinal,{type:'Lệ phí thi',amount:300000,date,txMonth:date.slice(0,7)});
        }
        legacy('linked-review',{type:'Lệ phí thi',studentName:named.uncertain,examTitle:'Thi Quý 4/2026',
            amount:170000, txMonth:'2026-10', date:'2026-10-28'});
        batch.set(sdk.doc(db,'clubs',club,'examObligations','2027-Q1'),{schema:'automatic-quarter-v1',
            historyDigest:'a'.repeat(64),blockedProfiles:[],incomplete:false});
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--disable-background-networking']});
    const quarterRef = value => sdk.doc(operatorDb,'clubs',club,'examObligations',value);
    if (baselineRoot) {
        const old = await enter(await serve(baselineRoot), first, 390);
        await openExam(old);
        assert.match(await row(old.page,'only').innerText(),/Chưa xác minh trạng thái/u);
        await configureBundle(old,'only');
        old.deferReview();
        const [blocked] = await Promise.all([old.page.waitForEvent('dialog'),pay(old.page).click()]);
        assert.equal(blocked.type(),'confirm');
        assert.match(blocked.message(),/Đối chiếu phiếu cũ · QUÝ IV\/2026/u);
        for (const date of ['2026-05-30','2026-05-31','2026-06-03']) assert(blocked.message().includes(date));
        await old.page.waitForFunction(()=>!window.processMultiItem.__atomicInFlight);
        assert.equal((await getClaim('only')).exists(),false);
        const coverage = (await sdk.getDocFromServer(quarterRef(period))).data();
        assert.equal(coverage.legacyReview.unassignedCount,3);
        await old.page.evaluate(()=>window.closeModal('multiItemModal'));
        await openExam(old);
        await exportPaid(old.page).click();
        await old.page.waitForFunction(()=>window.__examTestToasts.includes('Chưa đủ dữ liệu quý để xuất danh sách đã nộp.'));
        report('R12 reproduces the historical review dialog, unclear label and blocked export',{unassigned:3});
        await old.context.close();
    } else {
        const db = env.authenticatedContext(first.uid).firestore();
        const coverage = await prepareExamQuarter({ db, sdk, clubId:club, period, current:() => true });
        assert.equal(coverage.legacyReview.unassignedCount,3);
    }
    const origin=await serve(process.cwd());
    const mobile=await enter(origin,first,390), desktop=await enter(origin,second,1280);
    await desktop.page.evaluate(()=>{ window.__examTestPendingRoot=true; });
    await openExam(desktop);
    assert.equal(await row(desktop.page,'history').getAttribute('data-exam-payment-state'),'PAID');
    assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isEnabled(),true);
    assert.match(await row(desktop.page,'only').innerText(),/Chưa ghi nhận đóng phí/u);
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="uncertain"]')?.textContent.includes('Cần đối chiếu phiếu cũ'),null,{timeout:7000}).catch(async error=>{
        throw new Error(JSON.stringify({saved:(await sdk.getDocFromServer(quarterRef(period))).data(),
            view:await desktop.page.evaluate(()=>({state:window.FinanceService.getExamQuarterView()?.state,
                writeStatus:window.FinanceService.getExamQuarterView()?.writeStatus,
                queries:window.FinanceService.getExamQuarterView()?.queries,
                serverReads:window.__examServerReads,
                label:window.FinanceService.examUnpaidLabel('uncertain',window.FinanceService.getExamQuarterView())}))}),{cause:error});
    });
    const committedRootReads = await desktop.page.evaluate(()=>window.__examCommittedRootReads);
    assert(committedRootReads?.length >= 1);
    assert(committedRootReads.every(read=>!read.cache && !read.pending && read.exists));
    report('Exam renders the linked status while a local stats publication overlays the club snapshot');
    assert.doesNotMatch(await row(desktop.page,'only').innerText(),/Chưa xác minh trạng thái/u);
    await configureBundle(mobile,'only');
    const only=await submitBundle(mobile,'only');
    assert.equal(only.financialSchemaR14, 'typed-payment-parts-v1');
    assert.equal(Object.hasOwn(only, 'components'), false);
    assert.deepEqual(decodeFinancialDocument(only).components.map(c=>[c.kind,c.amount]),[['exam',300000]]);
    assert.deepEqual((await sdk.getDocFromServer(profileRef('only'))).data().paidMonths,['2026-11']);
    const printed=await mobile.page.evaluate(()=>window.__r9ReceiptCalls.at(-1));
    assert.equal(printed[1],300000);
    assert.equal(printed[8][0].kind,'exam');
    assert.equal((await sdk.getDocFromServer(quarterRef(period))).data().schema,'automatic-quarter-v1');
    assert.deepEqual((await getClaim('history')).data(),{receiptId:'historical',amount:250000,origin:'history'});
    assert.equal((await sdk.getDocFromServer(txRef('historical'))).data().amount,250000);
    assert.equal(Object.hasOwn(only,'examHistoryReview'),false);
    assert.equal(mobile.prompts.length,0);
    report('Mobile Thu gộp recorded the fee with no legacy dialog using existing R12 coverage',{width:390});

    await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).click();
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"]')?.dataset.examPaymentState==='PAID');
    const quick=(await getClaim('quick')).data();
    assert.equal(quick.amount,300000);
    assert.equal((await sdk.getDocFromServer(txRef(quick.receiptId))).data().examPeriod,period);
    assert.equal(desktop.prompts.length,0);
    assert.equal(Object.hasOwn((await sdk.getDocFromServer(txRef(quick.receiptId))).data(),'examHistoryReview'),false);
    report('Desktop Thi đai collected after the normal amount input without the legacy dialog',{width:1280});

    await configureBundle(mobile,'mixed',{tuition:true,other:true});
    const mixed=await submitBundle(mobile,'mixed');
    assert.equal(mixed.financialSchemaR14, 'typed-payment-parts-v1');
    assert.deepEqual(decodeFinancialDocument(mixed).components.map(c=>[c.kind,c.amount]),[['tuition',500000],['exam',300000],['other',50000]]);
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
    assert.equal(await mobile.page.locator('#sum_exam_tab').textContent(),'1.620.000 ₫');
    await mobile.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete===false);
    const [download] = await Promise.all([mobile.page.waitForEvent('download'),exportPaid(mobile.page).click()]);
    assert.equal(download.suggestedFilename(),'DS_DangKyThi_2026-Q4.xlsx');
    const book = readXlsx.read(fs.readFileSync(await download.path()), {type:'buffer'});
    assert.equal(book.SheetNames[0],'DS_ToanBo');
    const rows = readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1,defval:''});
    assert.match(rows[2][0],/Phần đã xác minh/u);
    assert.match(rows[2][0],/1\.450\.000 ₫/u);
    const paidRows = rows.filter(record=>Number.isInteger(record[0]));
    assert.deepEqual(paidRows.map(record=>record[1]).sort(),[named.history,named.only,named.quick,named.mixed,named.race].sort());
    assert(paidRows.every(record=>record[9].includes('Đã nộp phí')));
    assert.equal(paidRows.find(record=>record[1]===named.history)[7],'Chưa xác định');
    assert(!paidRows.some(record=>record[1]===named.uncertain));
    report('The real XLSX download contains exactly the confirmed paid rows and marks a missing target belt',{
        rows:5,total:1450000,file:download.suggestedFilename(),
    });

    await configureBundle(mobile,'uncertain');
    const inline = mobile.page.getByRole('group',{name:'Đối chiếu hồ sơ lệ phí thi'});
    await pay(mobile.page).click();
    await inline.waitFor({state:'visible'});
    assert.match(await inline.innerText(),/linked-review/u);
    assert.doesNotMatch(await inline.innerText(),/old-unmatched/u);
    assert.equal((await getClaim('uncertain')).exists(),false);
    await inline.getByRole('button',{name:'Đóng',exact:true}).click();
    await pay(mobile.page).click();
    await inline.getByRole('button',{name:'Xác nhận võ sinh chưa đóng quý này'}).click();
    const audited = await submitBundle(mobile,'uncertain');
    const coverage = (await sdk.getDocFromServer(quarterRef(period))).data();
    assert.deepEqual(audited.examHistoryReview,{uid:first.uid,digest:coverage.historyDigest});
    assert(!mobile.prompts.some(message=>message.includes('Đối chiếu phiếu cũ')));
    report('An actual linked case stays inline and scoped, with no write on dismissal and a verified review on collection');

    const upcoming='2027-Q1';
    await desktop.page.locator('#filterMonth').fill('2027-01');
    await desktop.page.locator('#filterMonth').dispatchEvent('change');
    await desktop.page.waitForFunction(()=>document.getElementById('examQuarterLabel')?.textContent==='QUÝ I/2027'
        && document.querySelector('#examList [data-exam-profile-id="quick"]')?.dataset.examPaymentState==='VERIFIED_UNPAID');
    assert.match(await row(desktop.page,'quick').innerText(),/Chưa đóng phí/u);
    report('A complete quarter displays Chưa đóng phí, distinct from a partial no-receipt label');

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
    assert.deepEqual(desktop.errors.concat(mobile.errors),[]);
    assert(!desktop.prompts.some(message=>message.includes('Đối chiếu phiếu cũ')));
    report('Thi đai prepares a fresh quarter with unassigned history without a legacy dialog',{period:spring});

    proof.status='PASS';
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
