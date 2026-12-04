import assert from 'node:assert/strict';
import { decodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';
import { certifyExamQuarter } from '../../js/services/examQuarterCertification.js';
import { buildImportGraph } from '../v11r2/import-graph.mjs';

const [webSdkDir, output, xlsxPath] = process.argv.slice(2);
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
const named = { history: 'Demo Tháng Mười', quick: 'Demo Thu Riêng', only: 'Demo Phí Thi', mixed: 'Demo Thu Hỗn Hợp', race: 'Demo Hai Thiết Bị', uncertain: 'Demo Cần Xác Minh', small: 'Demo 320', wide: 'Demo 430', debt: 'Demo Còn Nợ', tuition: 'Demo Học Phí', form: 'Demo Biểu Mẫu',
    crossInventory: 'Demo Thi Kho', allThree: 'Demo Thi Học Kho', 'Demo Anh': 'Demo Anh', 'Demo Em': 'Demo Em' };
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
    const email = alias.includes('@') ? alias : `${alias}@example.test`;
    const request = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    const response = await request.json();
    assert(request.ok, 'Auth Emulator account setup failed');
    return { uid:response.localId, email };
}

async function enter(origin, user, width, { operator = false, unproxied = false } = {}) {
    const mobile = width < 600;
    const context = await browser.newContext({ viewport:{width,height:900}, timezoneId:'Asia/Ho_Chi_Minh',
        isMobile:mobile, hasTouch:mobile, serviceWorkers:'block' });
    if (!unproxied) await context.route('**/*', route=>{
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
    page.on('console', entry=>{ if (entry.type()==='error' || entry.type()==='warning') logs.push(entry.text()); });
    page.on('pageerror', error=>errors.push(error.message));
    page.on('dialog', async dialog=>{
        if (dialog.type()==='prompt') await dialog.accept('300000');
        else {
            prompts.push(dialog.message());
            await dialog.accept();
        }
    });
    if (!operator) await page.clock.setFixedTime(new Date('2026-12-02T05:00:00Z'));
    await page.goto(origin);
    await page.waitForFunction(()=>window.MAIN_JS_LOADED && window.__appLoaded).catch(error => {
        throw new Error('Boot failed: ' + JSON.stringify({ errors, logs: logs.slice(-10) }), { cause: error });
    });
    await page.locator('#emailInput').fill(user.email);
    await page.locator('#passInput').fill(password);
    await page.locator('#btnLogin').click();
    if (operator) {
        await page.locator('#superAdminView').waitFor({ state:'visible' });
        await page.waitForFunction(()=>window.__verifiedAuthContextState?.role === 'super_admin');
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
const exportPaid = page => page.getByRole('button',{name:/Xuất DS Đăng Ký Thi/iu});
const pay = page => page.locator('#multiItemModal button[onclick="processMultiItem(\'pay\')"]');
const claim = (id, quarter = period) => sdk.doc(operatorDb,'clubs',club,'examObligations',quarter,'participants',id);
const profileRef = id => sdk.doc(operatorDb,'clubs',club,'profiles',id);
const getClaim = id => sdk.getDocFromServer(claim(id));
const txRef = id => sdk.doc(operatorDb,'clubs',club,'transactions',id);

async function configureBundle(info, id, { tuition = false, other = false, exam = true, inventory = false } = {}) {
    const { page, mobile } = info;
    if (mobile) await page.locator('#mobileNavTuition').tap();
    else await page.locator('#btn_tx').click();
    await page.locator('#btnMultiItem').click();
    await page.locator('#mi_name_search').fill(named[id]);
    await page.locator('#mi-autocomplete-list').getByText(named[id],{exact:true}).click();
    assert.equal(await page.locator('#mi_name').inputValue(), id);
    await page.locator('#mi_tuition_enabled').setChecked(tuition);
    if (exam) {
        await page.locator('#mi_exam_toggle').check();
        await page.locator('#mi_exam_title').fill('Thi Quý 4/2026');
        await page.locator('#mi_exam_display').fill('300000');
    }
    if (other) {
        await page.locator('#mi_other_toggle').check();
        await page.locator('#mi_other_desc').fill('Tài liệu');
        await page.locator('#mi_other_display').fill('50000');
    }
    if (inventory) {
        await page.locator('#mi_inv_toggle').check();
        await page.locator('#mi_inv_category').selectOption('Võ phục');
        await page.locator('#mi_inv_size_select').selectOption('Size 1m');
        await page.locator('#mi_inv_qty').fill('1');
        await page.locator('#mi_inv_price_display').fill('150000');
        assert.equal(await page.locator('#mi_inv_total_actual').inputValue(),'150000');
    }
    if (exam) assert.equal(await page.locator('#mi_exam_actual').inputValue(),'300000');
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


const quarterRef = value => sdk.doc(operatorDb,'clubs',club,'examObligations',value);
const captureExamState = info => info.page.evaluate(() => ({
    period: window.FinanceService?.getExamQuarterView()?.period,
    state: window.FinanceService?.getExamQuarterView()?.state,
    writeStatus: window.FinanceService?.getExamQuarterView()?.writeStatus,
    search: window.__store?._globalSearchTerm,
    rows: document.getElementById('examList')?.innerText,
    toast: document.getElementById('toastMessage')?.textContent,
}));
const changeMonth = async (page, month) => {
    await page.locator('#filterMonth').fill(month);
    await page.locator('#filterMonth').dispatchEvent('change');
    await page.waitForFunction(value => window.FinanceService?.getExamQuarterView()?.period === value.period
        && window.__store?.selectedMonth === value.month
        && !['LOADING','WAITING'].includes(window.FinanceService?.getExamQuarterView()?.state),
    { month, period: month.slice(0,4)+'-Q'+Math.ceil(Number(month.slice(5))/3) });
};
async function quickCollect(info, id) {
    await info.page.bringToFront();
    await row(info.page,id).getByRole('button',{name:'Thu phí'}).click();
    await info.page.waitForFunction(name => window.__examTestToasts.some(message => message.includes('Đã thu lệ phí thi cho '+name)), named[id]);
    await info.page.waitForFunction(profileId => document.querySelector('#examList [data-exam-profile-id="'+profileId+'"]')
        ?.dataset.examPaymentState === 'PAID', id, { timeout: 30000 }).catch(async error => {
        throw new Error('Quick collection failed for '+id+' '+JSON.stringify(await captureExamState(info)), {cause:error});
    });
    const found = (await getClaim(id)).data();
    const raw = (await sdk.getDocFromServer(txRef(found.receiptId))).data();
    assert.equal(found.amount,300000);
    assert.equal(raw.examPeriod,period);
    assert.equal(raw.financialSchemaR14,'typed-payment-parts-v2');
    assert.equal(found.authorityRevision,raw.examWriteRevision);
    assert.equal(Object.hasOwn(raw,'examHistoryReview'),false);
}

async function testOperatorReconciliation(origin, ordinaryPage) {
    const target = 'operator-reconciliation';
    const operator = await register('admin@tstquynhon.com');
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const writes = sdk.writeBatch(db);
        writes.set(sdk.doc(db, 'super_admins', operator.uid), { enabled: true });
        const ref = sdk.doc(db, 'clubs', target);
        writes.set(ref, { clubName: 'CLB Đối Soát Demo', accountStatus: 'active', expiryDate: '2030-12-31' });
        writes.set(sdk.doc(ref, 'profiles', 'p-demo'), { displayName: 'Võ sinh Demo', branch: 'CS1', status: 'active' });
        writes.set(sdk.doc(ref, 'transactions', 'demo-verified'), {
            type: 'Lệ phí thi', amount: 250000, examTitle: 'Thi Quý 4/2026', profileId: 'p-demo',
        });
        writes.set(sdk.doc(ref, 'transactions', 'demo-unassigned'), {
            type: 'Lệ phí thi', amount: 320000, examTitle: 'Thi Quý 4/2026',
        });
        await writes.commit();
    });
    await ordinaryPage.evaluate(() => window.SuperAdminModule?.openExamReconciliation('operator-reconciliation'));
    assert.equal(await ordinaryPage.locator('#examReconciliationDialog').count(), 0);
    const { page, context, errors } = await enter(origin, operator, 1280, { operator: true });
    try {
        const config = page.locator('.sa-cfg-btn[onclick*="operator-reconciliation"]').filter({ visible: true });
        await config.click();
        await page.getByRole('button', { name: 'Đối soát lệ phí quý', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Đối soát lệ phí thi theo quý' });
        await dialog.waitFor({ state: 'visible' });
        await dialog.getByLabel('Quý thi').fill(period);
        await dialog.getByRole('button', { name: 'Mở hoặc tiếp tục phiên' }).click();
        await dialog.getByText('Đã đọc chứng cứ của 2 phiếu.', { exact: true }).waitFor();
        await dialog.getByLabel('Tìm theo mã phiếu gốc').fill('demo-verified');
        await dialog.getByRole('button', { name: 'Tìm phiếu', exact: true }).click();
        await dialog.getByText('p-demo',{ exact: true }).waitFor();
        await dialog.getByText('VERIFIED_EXAM',{ exact: true }).waitFor();
        assert.match(await dialog.locator('dl').innerText(), /250[. ]000/u);
        const revision = (await dialog.locator('#examReconciliationRevision').innerText()).split(' ').at(-1);
        await dialog.getByLabel('Tham chiếu chứng từ').fill('DEMO-HO-SO-42');
        await dialog.getByRole('button', { name: 'Xác nhận phiếu thi của quý này' }).click();
        await dialog.getByText('Máy chủ đã xác nhận lưu quyết định.', { exact: true }).waitFor();
        const record = sdk.doc(operatorDb, 'clubs', target, 'examObligations', period, 'reviewRuns', revision, 'receipts', 'demo-verified');
        const decision = (await sdk.getDocFromServer(record)).data();
        assert.equal(decision.operatorUid, operator.uid);
        assert.equal(decision.profileId, 'p-demo');
        assert.equal(decision.evidenceRef, 'DEMO-HO-SO-42');
        assert.match(decision.sourceDigest, /^[a-f0-9]{64}$/u);
        await dialog.getByRole('button', { name: 'Chốt đối soát quý' }).click();
        await dialog.getByText('Quý còn 1 phiếu cần xác minh.', { exact: true }).waitFor();
        const certificate = (await sdk.getDocFromServer(sdk.doc(operatorDb, 'clubs', target, 'examObligations', period))).data();
        assert.equal(certificate.phase, 'REVIEW_REQUIRED');
        assert.equal(certificate.unresolved, 1);
        assert.equal(certificate.revision, revision);
        assert.deepEqual(errors, []);
        return { status: 'PASS', actor: 'verified synthetic SuperAdmin', ordinaryAdminUI: 'DENIED',
            evidenceSaved: true, verifiedAmount: 250000, unresolved: certificate.unresolved, viewport: 1280 };
    } finally {
        await context.close();
    }
}

async function testMalformedFinancialPresentation(page) {
    const id = 'demo-unsupported-financial-schema';
    await env.withSecurityRulesDisabled(async context => {
        await sdk.setDoc(sdk.doc(context.firestore(), 'clubs', club, 'transactions', id), {
            type: 'Thu khác', description: 'Fixture kiểm đường đọc', financialSchemaR14: 'future-test',
            amount: 57000, date: '2026-12-22', txMonth: '2026-12', branch: 'CS1',
        });
    });
    await page.bringToFront();
    await page.waitForFunction(physical => window.__store?.transactionCoverage?.financialIntegrityIssues
        ?.some(issue => issue.id === physical && issue.recordedAmount === 57000), id);
    await page.evaluate(() => window.switchTab('dashboard'));
    await page.waitForFunction(() => document.getElementById('totalIncomeDashboard')?.innerText === 'Cần đối soát').catch(async error => {
        const context = await page.evaluate(() => ({ summary: window.__store?._lastSummaryNumbers?.financeNeedsReview,
            income: document.getElementById('totalIncomeDashboard')?.innerText, month: window.__store?.selectedMonth,
            coverageMonth: window.__store?.transactionCoverage?.month }));
        throw new Error('Dashboard integrity not rendered: ' + JSON.stringify(context), { cause: error });
    });
    await page.evaluate(() => window.openExcelExportModal());
    await page.locator('#excel_year').fill('2026');
    await page.locator('#excel_periodType').selectOption('month');
    await page.evaluate(() => window.updateExcelPeriodOptions());
    await page.locator('#excel_periodValue').selectOption('12');
    let downloads = 0;
    const onDownload = () => { downloads++; };
    page.on('download', onDownload);
    try {
        await page.evaluate(() => window.executeExcelExport());
        await page.waitForFunction(() => window.__examTestToasts
            .some(message => message.includes('có phiếu tài chính cần đối soát trong kỳ đã chọn')));
        assert.equal(downloads, 0);
        const raw = (await sdk.getDocFromServer(txRef(id))).data();
        assert.equal(raw.amount, 57000);
        assert.equal(raw.financialSchemaR14, 'future-test');
    } finally {
        page.off('download', onDownload);
    }
    return { status: 'PASS', monthlyDashboard: 'REVIEW_REQUIRED', summaryXlsx: 'HELD',
        storedEvidencePreserved: true, seededByPrivilegedFixtureForReadOnlyTest: true };
}

async function testAttendanceCache(previousRoot, first) {
    const served = [];
    let currentRoot = previousRoot;
    const server = http.createServer((request, response) => {
        const requestUrl = new URL(request.url, 'http://127.0.0.1');
        const route = requestUrl.pathname;
        const key = route.startsWith('/vendor/') ? route.slice('/vendor/'.length) : '';
        if (Object.hasOwn(bridges, key)) {
            return response.writeHead(200, { 'Content-Type': 'application/javascript' }).end(bridges[key].replaceAll(cdn, '/vendor/'));
        }
        if (route === '/demo-xlsx.js') return response.writeHead(200, { 'Content-Type': 'application/javascript' }).end(xlsxCode);
        const dir = path.resolve(currentRoot, 'public');
        const filename = path.resolve(dir, route === '/' ? 'index.html' : '.' + route);
        if (!filename.startsWith(dir + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
            return response.writeHead(404).end();
        }
        served.push({ url: request.url, trial: currentRoot === process.cwd() });
        const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
        const cache = route.endsWith('.js') && requestUrl.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-store';
        response.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': cache });
        const raw = fs.readFileSync(filename);
        if (route === '/') return response.end(raw.toString().replaceAll(cdn, '/vendor/'));
        // Use the provided workbook asset locally while exercising the real lazy loader.
        if (route.endsWith('.js') && raw.includes(xlsxUrl)) return response.end(raw.toString().replaceAll(xlsxUrl, '/demo-xlsx.js'));
        return response.end(raw);
    });
    servers.push(server);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const info = await enter(origin, first, 1280, { unproxied: true });
    try {
        const { page } = info;
        await page.evaluate(() => { window.__warmLegacyAttendanceOwner = window.AttendanceModule?.getHistoryReadOwner?.(); });
        const oldLoader = served.find(entry => entry.url.startsWith('/js/main.js?v='));
        assert(oldLoader && oldLoader.trial === false);
        currentRoot = process.cwd();
        await page.goto(origin);
        await page.waitForFunction(() => window.__verifiedAuthContextState?.ready && window.__store?.profiles?.quick);
        const newLoader = served.find(entry => entry.trial && entry.url.startsWith('/js/main.js?v='));
        assert(newLoader && newLoader.url !== oldLoader.url, 'warm cache must request the new main loader URL');
        await page.evaluate(async () => {
            await window.switchTab('attendance');
            await window.switchAttSubTab('month');
        });
        const exportButton = page.getByRole('button', { name: '📊 Xuất Excel Điểm Danh' });
        await exportButton.waitFor({ state: 'visible' });
        await page.locator('#att_month').fill('2026-12');
        const workbook = page.waitForEvent('download', { timeout: 20000 });
        await exportButton.click();
        const download = await workbook.catch(error => {
            throw new Error('Attendance workbook failed: ' + JSON.stringify({ logs: info.logs.slice(-12), errors: info.errors }), { cause: error });
        });
        const workbookName = download.suggestedFilename();
        assert.match(workbookName, /^DiemDanh_DaXacMinh_.*\.xlsx$/u);
        const parsed = readXlsx.read(fs.readFileSync(await download.path()), { type: 'buffer' });
        assert(parsed.SheetNames.length >= 2);
        const facadePath = served.find(entry => entry.trial && entry.url.includes('/reportExportFacade.js?v='))?.url;
        assert(facadePath?.includes('a9r18-exam-history-r14-r4-20261203'), 'new facade URL fetched from the same HTTP origin');
        const graph = buildImportGraph(process.cwd());
        const service = graph.edges.find(edge => edge.from === 'js/modules/attendance.js' && edge.to === 'js/services/attendance.service.js');
        assert(service);
        const cached = await page.evaluate(async specifier => {
            const { AttendanceService, AttendanceHistoryReadOwner } = await import(specifier);
            return { ownerSame: window.AttendanceModule.getHistoryReadOwner() === AttendanceHistoryReadOwner,
                serviceHasMonth: typeof AttendanceService.loadByMonth === 'function', sdkDocumentId: typeof window._fb_init.documentId === 'function' };
        }, new URL(service.url, origin + '/js/modules/attendance.js').href);
        assert(cached.ownerSame && cached.serviceHasMonth && cached.sdkDocumentId);
        return { status: 'PASS', browserHttpCacheEnabled: true, oldLoader: oldLoader.url, newLoader: newLoader.url,
            facadePath, workbookName, worksheets: parsed.SheetNames.length, ...cached };
    } finally {
        await info.context.close();
    }
}

const devices = [];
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
            const belt = profileId === 'quick' ? 'Đai xanh lá - Cấp 6' : payment.currentBeltAtPayment;
            batch.set(sdk.doc(db,'clubs',club,'profiles',profileId),{profileId,displayName,status:'active',branch:'CS1',
                belt,joinDate:'2026-11-01',tuitionFee:500000,paidUntil:'2026-11',paidMonths:['2026-11']});
        }
        const legacy = (id, data) => batch.set(sdk.doc(db,'clubs',club,'transactions',id),data);
        const { examTargetBelt, ...withoutTarget } = payment;
        legacy('historical',withoutTarget);
        legacy('unresolved-in-other-quarter',{type:'Lệ phí thi',amount:170000,date:'2026-06-03',
            txMonth:'2026-06',examTitle:'Thi Quý 2/2026',profileId:'no-profile'});
        legacy('ordinary-anchor',{type:'Thu khác',amount:45000,date:'2026-12-02',txMonth:'2026-12',branch:'CS1'});
        legacy('partial-confirmed',{...withoutTarget,date:'2026-07-10',txMonth:'2026-07',timestamp:Date.UTC(2026,6,10),examTitle:'Thi Quý 3/2026'});
        legacy('partial-unassigned',{type:'Lệ phí thi',date:'2026-07-10',txMonth:'2026-07',amount:160000,examTitle:'Thi Quý 3/2026'});
        batch.set(sdk.doc(db,'clubs',club,'examObligations',period,'participants','uncertain'),
            {receiptId:'ordinary-anchor',amount:45000,origin:'history'});
        batch.set(sdk.doc(db,'clubs',club,'examObligations','2027-Q1'),{schema:'automatic-quarter-v1',
            historyDigest:'a'.repeat(64),blockedProfiles:[],incomplete:false});
        await batch.commit();
    });
    const result = await certifyExamQuarter({ db:operatorDb,sdk,clubId:club,period,operatorUid:'r9-test-observer' });
    assert.equal(result.certificate.phase,'ACTIVE');
    assert.equal(result.certificate.blockedProfiles.uncertain,'HISTORICAL_CLAIM_MISMATCH');
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
    const origin=await serve(process.cwd());
    if (process.env.R14_R4_CACHE_ONLY === '1') {
        proof.attendanceCache = await testAttendanceCache(process.env.R14_R4_CACHE_PREDECESSOR, first);
    } else {
    if (process.env.R14_R4_PRESENTATION_ONLY === '1') {
        const desktop = await enter(origin, second, 1280);
        devices.push(desktop);
        proof.malformedPresentation = await testMalformedFinancialPresentation(desktop.page);
    } else {
    const mobile=await enter(origin,first,390), desktop=await enter(origin,second,1280);
    devices.push(mobile,desktop);
    await desktop.page.evaluate(()=>{ window.__examTestPendingRoot=true; });
    await openExam(desktop);
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="history"]')?.dataset.examPaymentState==='PAID');
    assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isEnabled(),true);
    assert.match(await row(desktop.page,'uncertain').innerText(),/Cần đối chiếu phiếu cũ/u);
    assert.equal(await row(desktop.page,'uncertain').getByRole('button',{name:'Thu phí'}).isEnabled(),false);
    assert.equal(await desktop.page.locator('#sum_exam_tab').textContent(),'250.000 ₫');
    assert.equal((await sdk.getDocFromServer(quarterRef(period))).data().schema,'trusted-exam-quarter-v2');
    const quarterCost=await desktop.page.evaluate(()=>({
        coverageReadPasses:window.FinanceService.getExamQuarterView().coverageReads,
        queries:window.FinanceService.getExamQuarterView().queries,
    }));
    report('Quarter auto-loads the October payment in December and restricts a disputed claim',{width:1280,quarterCost});
    await desktop.page.locator('#exam_filter_belt').selectOption(payment.currentBeltAtPayment);
    assert.equal(await row(desktop.page,'quick').count(),0);
    await desktop.page.locator('#searchInput').fill(named.quick);
    await row(desktop.page,'quick').waitFor();
    await quickCollect(desktop,'quick');
    await desktop.page.locator('#searchInput').fill('');
    await desktop.page.locator('#exam_filter_belt').selectOption('');
    report('Name finds a different belt and the real Exam button records one fee',{width:1280});

    await configureBundle(mobile,'only');
    const only=await submitBundle(mobile,'only');
    assert.equal(only.financialSchemaR14,'typed-payment-parts-v2');
    assert.equal(Object.hasOwn(only,'components'),false);
    assert.deepEqual(decodeFinancialDocument(only).components.map(c=>[c.kind,c.amount]),[['exam',300000]]);
    assert.deepEqual((await sdk.getDocFromServer(profileRef('only'))).data().paidMonths,['2026-11']);
    const printed=await mobile.page.evaluate(()=>window.__r9ReceiptCalls.at(-1));
    assert.equal(printed[1],300000);
    assert.equal(printed[8][0].kind,'exam');
    assert.equal(mobile.prompts.length,0);
    report('Thu gộp creates the standalone Exam fee without an audit dialog',{width:390});

    await configureBundle(mobile,'mixed',{tuition:true,other:true});
    const mixed=await submitBundle(mobile,'mixed');
    assert.deepEqual(decodeFinancialDocument(mixed).components.map(c=>[c.kind,c.amount]),[['tuition',500000],['exam',300000],['other',50000]]);
    assert.equal(mixed.amount,850000);
    assert.equal(mixed.ordinaryAmountR14,550000);
    assert.equal(mixed.examAmount,300000);
    assert.equal((await sdk.getDocFromServer(profileRef('mixed'))).data().paidUntil,'2026-12');
    report('Tuition, Exam and other fees settle within one Thu gộp commit',{width:390,total:mixed.amount});

    await configureBundle(mobile,'race');
    await Promise.all([row(desktop.page,'race').getByRole('button',{name:'Thu phí'}).click(),pay(mobile.page).click()]);
    await Promise.all([desktop.page,mobile.page].map(page=>page.waitForFunction(()=>!window.quickCollectExam?.__inFlight
        && !window.processMultiItem?.__atomicInFlight)));
    assert.equal(raceReads,2);
    const paid = await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('profileId','==','race')));
    assert.equal(paid.size,1);
    assert.equal((await getClaim('race')).data().receiptId,paid.docs[0].id);
    report('Concurrent Exam and Thu gộp across two devices create one fee and one claim',{clients:2});
    if (await mobile.page.locator('#multiItemModal').isVisible()) {
        await mobile.page.evaluate(()=>window.closeModal('multiItemModal'));
    }
    for (const [width,id] of [[320,'small'],[430,'wide']]) {
        const info = await enter(origin,first,width);
        devices.push(info);
        await openExam(info);
        await info.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="history"]')?.dataset.examPaymentState==='PAID');
        await quickCollect(info,id);
        report('Mobile Exam auto-load and direct collection',{width});
        await info.context.close();
    }

    await mobile.page.bringToFront();
    await configureBundle(mobile,'tuition',{tuition:true,exam:false});
    await pay(mobile.page).click();
    await mobile.page.locator('#multiItemModal').waitFor({state:'hidden',timeout:12000});
    const tuitionDocs = await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('profileId','==','tuition')));
    assert.equal(tuitionDocs.size,1);
    assert.equal(tuitionDocs.docs[0].data().amount,500000);
    assert.equal((await sdk.getDocFromServer(profileRef('tuition'))).data().paidUntil,'2026-12');
    assert.equal((await getClaim('tuition')).exists(),false);
    report('Ordinary tuition updates the paid month and creates no Exam claim',{width:390});

    await openExam(mobile);
    await mobile.page.waitForFunction(()=>document.getElementById('exam_registered_count_tab').textContent==='7 người');
    assert.equal(await mobile.page.locator('#sum_exam_tab').textContent(),'2.050.000 ₫');
    const [download] = await Promise.all([mobile.page.waitForEvent('download'),exportPaid(mobile.page).click()]);
    assert.equal(download.suggestedFilename(),'DS_DangKyThi_2026-Q4.xlsx');
    const book = readXlsx.read(fs.readFileSync(await download.path()), {type:'buffer'});
    assert.equal(book.SheetNames[0],'DS_ToanBo');
    const rows = readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1,defval:''});
    const paidRows = rows.filter(record=>Number.isInteger(record[0]));
    assert.deepEqual(paidRows.map(record=>record[1]).sort(),
        [named.history,named.only,named.quick,named.mixed,named.race,named.small,named.wide].sort());
    assert(paidRows.every(record=>record[9].includes('Đã nộp phí')));
    assert.equal(paidRows.find(record=>record[1]===named.history)[7],'Chưa xác định');
    report('Actual Excel download agrees with the Exam revenue and paid roster',{rows:7,total:2050000,file:download.suggestedFilename()});

    await desktop.page.bringToFront();
    await changeMonth(desktop.page,'2026-10');
    assert.equal(await row(desktop.page,'history').getAttribute('data-exam-payment-state'),'PAID');
    assert.equal(await row(desktop.page,'quick').getAttribute('data-exam-payment-state'),'PAID');
    assert.equal(await desktop.page.locator('#sum_exam_tab').textContent(),'2.050.000 ₫');
    await changeMonth(desktop.page,'2027-01');
    assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isEnabled(),false);
    assert.equal((await sdk.getDocFromServer(claim('quick','2027-Q1'))).exists(),false);
    assert.equal((await sdk.getDocFromServer(quarterRef('2027-Q1'))).data().schema,'automatic-quarter-v1');
    const next = await certifyExamQuarter({ db:operatorDb,sdk,clubId:club,period:'2027-Q1',operatorUid:'r9-test-observer' });
    assert.equal(next.certificate.phase,'ACTIVE');
    await desktop.page.locator('#examQuarterRefresh').click();
    await desktop.page.waitForFunction(()=>document.querySelector('#examList [data-exam-profile-id="quick"] button.btn-sm')?.disabled===false);
    assert.equal((await sdk.getDocFromServer(claim('quick','2027-Q1'))).exists(),false);
    report('Month navigation preserves quarterly totals and the next quarter needs its own certificate');

    const recordCase = async (name, test) => {
        try {
            await test();
            report(name);
        } catch (error) {
            proof.cases.push({test:name,status:'FAIL',error:String(error)});
            console.error(name,error);
        }
    };
    await recordCase('Thu from Báo nợ updates tuition without an Exam claim',async()=>{
        await mobile.page.bringToFront();
        await mobile.page.locator('#mobileNavDebt').tap();
        const debtRow=mobile.page.locator('#debtList [data-debt-id="debt"]');
        await debtRow.locator('button[onclick^="openQuickPayModal("]').click({timeout:12000}).catch(async error=>{
            throw new Error('Debt list: '+await mobile.page.locator('#debtList').innerText(),{cause:error});
        });
        await mobile.page.locator('#qpm_options').getByRole('button',{name:/1 tháng/u}).click();
        await mobile.page.waitForFunction(()=>window.__store?.profiles?.debt?.paidUntil==='2026-12');
        const after = (await sdk.getDocFromServer(profileRef('debt'))).data();
        assert.equal(after.paidUntil,'2026-12');
        assert.equal((await getClaim('debt')).exists(),false);
    });
    await recordCase('Inventory intake, sale on credit, debt payment and zero-price gift',async()=>{
        await desktop.page.bringToFront();
        await changeMonth(desktop.page,'2026-12');
        await desktop.page.locator('#btn_inventory').click();
        const {page}=desktop;
        const items = sdk.collection(operatorDb,'clubs',club,'inventory');
        const itemBy = async desc => (await sdk.getDocsFromServer(sdk.query(items,sdk.where('desc','==',desc)))).docs[0];
        async function stockForm(type, qty, price, desc, credit=false) {
            await page.locator('#inv_category').selectOption('Võ phục');
            await page.locator('#inv_type').selectOption(type);
            await page.locator('#inv_size').selectOption('Size 1m');
            await page.locator('#inv_qty').fill(String(qty));
            await page.locator('#inv_desc').fill(desc);
            await page.locator('#inv_date').fill('2026-12-02');
            await page.locator('#inv_priceDisplay').fill(String(price));
            if (credit) await page.locator('#inv_unpaid').check();
            assert.equal(await page.locator('#inv_totalActual').inputValue(),String(qty*price));
            await page.locator('#inventoryForm button[type="submit"]').click();
            await page.waitForFunction(()=>document.getElementById('inv_desc').value==='');
            const found=await itemBy(desc);
            assert(found);
            return found;
        }
        await stockForm('Nhập kho',4,100000,'Nguồn Kho demo');
        const sale = await stockForm('Xuất bán',1,150000,'Bán nợ demo',true);
        assert.equal(sale.data().unpaid,true);
        const action=page.locator('#uniformTxList [data-inv-id="'+sale.id+'"]').getByRole('button',{name:/Đã thu/u});
        await action.click({timeout:15000});
        await page.waitForFunction(()=>window.__examTestToasts.includes('✅ Đã thu tiền và ghi nhận doanh thu kho!'));
        const paid=await itemBy('Bán nợ demo');
        assert.equal(paid.data().unpaid,false);
        const transactions = sdk.collection(operatorDb,'clubs',club,'transactions');
        const financeBy = async id => (await sdk.getDocsFromServer(sdk.query(transactions,sdk.where('relatedInvId','==',id)))).docs;
        const settlement=await financeBy(sale.id);
        assert.equal(settlement.length,1);
        assert.equal(settlement[0].data().amount,150000);
        const correction = await page.evaluate(async ({saleId,receiptId})=>{
            const {InventoryService}=await import('./js/services/inventory.service.js?v=a9r18-exam-financial-authority-r14-r3-20261203');
            const item=await InventoryService.getItem(saleId);
            const receipt=await InventoryService.getTransaction(receiptId);
            return InventoryService.updateItem(saleId,{amount:160000},{
                previous:item,relatedTransaction:{id:receiptId,data:{amount:160000},previous:receipt},
            });
        },{saleId:sale.id,receiptId:settlement[0].id});
        assert.equal(correction.amount,160000);
        const revised=await financeBy(sale.id);
        assert.equal(revised[0].data().ordinaryAmountR14,160000);
        assert.equal(revised[0].data().amount,160000);
        const gift=await stockForm('Xuất bán',1,0,'Võ phục tặng demo');
        const giftFinance=await financeBy(gift.id);
        assert.equal(giftFinance.length,1);
        assert.equal(giftFinance[0].data().amount,0);
    });

    await recordCase('Registered transactionForm handler settles both original charges', async()=>{
        await desktop.page.bringToFront();
        await desktop.page.locator('#btn_tx').click();
        const acceptedForm = await desktop.page.evaluate(async () => {
            const fields = {
                type:'Học phí + Lệ phí thi', description:'form', amountActual:'500000', date:'2026-12-02',
                branch:'CS1', tx_package:'1', tx_exam_amountActual:'300000', tx_exam_title:'Thi Quý 4/2026',
            };
            for (const [id,value] of Object.entries(fields)) document.getElementById(id).value=value;
            const form=document.getElementById('transactionForm');
            return await form.onsubmit({preventDefault(){},target:form});
        });
        assert.equal(acceptedForm,true);
        const confirmed = (await getClaim('form')).data();
        assert.equal(confirmed.amount,300000);
        const formReceipt=decodeFinancialDocument((await sdk.getDocFromServer(txRef(confirmed.receiptId))).data());
        assert.equal(formReceipt.amount,800000);
        assert.deepEqual(formReceipt.components.map(part=>[part.kind,part.amount]),[['tuition',500000],['exam',300000]]);
    });

    await recordCase('R3 partial Excel shows the verified subset with explicit incomplete coverage',async()=>{
        const q3 = await certifyExamQuarter({db:operatorDb,sdk,clubId:club,period:'2026-Q3',operatorUid:'r9-test-observer'});
        assert.equal(q3.certificate.phase,'REVIEW_REQUIRED');
        await openExam(desktop);
        await changeMonth(desktop.page,'2026-07');
        await desktop.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.byProfile?.history);
        assert.equal(await desktop.page.evaluate(()=>window.FinanceService.getExamQuarterView().verifiedComplete),false);
        assert.equal(await row(desktop.page,'quick').getByRole('button',{name:'Thu phí'}).isEnabled(),false);
        const [download]=await Promise.all([desktop.page.waitForEvent('download'),exportPaid(desktop.page).click()]);
        const book=readXlsx.read(fs.readFileSync(await download.path()),{type:'buffer'});
        assert.equal(download.suggestedFilename(),'DS_DangKyThi_2026-Q3.xlsx');
        const rows=readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1,defval:''});
        assert.match(rows[2][0],/Phần đã xác minh/u);
        const paid=rows.filter(r=>Number.isInteger(r[0]));
        assert.deepEqual(paid.map(r=>r[1]),[named.history]);
        assert.match(rows[2][0],/250\.000 ₫/u);
    });
    await recordCase('R3 mixed Exam and Inventory with or without Tuition preserve all actual effects',async()=>{
        await changeMonth(desktop.page,'2026-12');
        const {page}=desktop;
        for (const [id,tuition] of [['crossInventory',false],['allThree',true]]) {
            await configureBundle(desktop,id,{inventory:true,tuition});
            const raw=await submitBundle(desktop,id);
            const row=decodeFinancialDocument(raw);
            assert.deepEqual(row.components.map(part=>part.kind),tuition?['tuition','exam','inventory']:['exam','inventory']);
            assert.equal(row.amount,tuition?950000:450000);
            const stock=await sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'inventory',row.components.at(-1).relatedInvId));
            assert.equal(stock.data().amount,150000);
            assert.equal(stock.data().paymentBundleId,(await getClaim(id)).data().receiptId);
            assert.equal((await sdk.getDocFromServer(profileRef(id))).data().paidUntil,tuition?'2026-12':'2026-11');
        }
    });

    await recordCase('R3 actual Gia đình payment creates two Tuition receipts and settles both profiles',async()=>{
        await mobile.page.bringToFront();
        const {page}=mobile;
        await page.locator('#mobileNavTuition').tap();
        await page.locator('#btnComboPay').click();
        for (const [slot,id] of [[1,'Demo Anh'],[2,'Demo Em']]) {
            await page.locator('#combo_name'+slot).fill(named[id]);
            await page.locator('#combo-autocomplete-'+slot).getByText(named[id],{exact:true}).click();
            await page.locator('#combo_month'+slot).fill('2026-12');
            await page.locator('#combo_fee'+slot+'_display').fill('500000');
            assert.equal(await page.locator('#combo_fee'+slot+'_actual').inputValue(),'500000');
        }
        await page.locator('#comboModal button[onclick="processCombo(\'pay\')"]').click();
        await page.waitForFunction(()=>window.__examTestToasts.includes('✅ Đã ghi sổ gộp thành công!'));
        for (const id of ['Demo Anh','Demo Em']) {
            const found=await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),
                sdk.where('description','==',id)));
            assert.equal(found.size,1);
            assert.equal(found.docs[0].data().amount,500000);
            assert.equal((await sdk.getDocFromServer(profileRef(id))).data().paidUntil,'2026-12');
            assert.equal((await getClaim(id)).exists(),false);
        }
    });

    assert.deepEqual(devices.flatMap(d=>d.errors),[]);
    assert(!devices.flatMap(d=>d.prompts).some(message=>message.includes('Đối chiếu phiếu cũ')));
    proof.serverEvidence = await desktop.page.evaluate(() => ({
        rootCommittedReads: (window.__examCommittedRootReads || []).filter(e => !e.cache && !e.pending && e.exists).length,
        observedQuarterPointReads: (window.__examServerReads || []).filter(e => e.path.includes('/examObligations/')).length,
        paidRowsAfterCommit: document.querySelectorAll('#examList [data-exam-payment-state="PAID"]').length,
    }));
    if (process.env.R14_R4_BROWSER_OPERATIONS === '1') {
        proof.operator = await testOperatorReconciliation(origin, desktop.page);
        if (process.env.R14_R4_CACHE_PREDECESSOR) {
            proof.attendanceCache = await testAttendanceCache(process.env.R14_R4_CACHE_PREDECESSOR, first);
        }
    }
    }
    }
    proof.status=proof.cases.every(c=>c.status==='PASS')?'PASS':'FAIL';
    if (proof.status==='FAIL') process.exitCode=1;
} catch (error) {
    proof.status='FAIL';
    proof.failure=String(error);
    console.error(error);
    if (devices[1]) proof.lastExamState=await captureExamState(devices[1]).catch(()=>null);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
