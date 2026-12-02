import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';

const [source, webSdkDir, output, mode = 'fixed'] = process.argv.slice(2);
assert(source && webSdkDir && output && ['baseline', 'fixed'].includes(mode));
const fixed = mode === 'fixed';
const sourceRoot = path.resolve(source);
const publicRoot = path.join(sourceRoot, 'public');
const host = '127.0.0.1';
const firestoreAddress = process.env.FIRESTORE_EMULATOR_HOST;
const authAddress = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(firestoreAddress || '', /^127\.0\.0\.1:\d+$/);
assert.match(authAddress || '', /^127\.0\.0\.1:\d+$/);
const firestorePort = Number(firestoreAddress.split(':')[1]);
const projectId = 'demo-exam-quarter-recovery';
const authOrigin = 'http://' + authAddress;
const firestoreOrigin = 'http://' + firestoreAddress;
const cdn = 'https://www.gstatic.com/firebasejs/10.7.1/';
const quarter = '2026-Q4';
const club = 'exam-quarter-demo';
const email = `quarter-${mode}@example.test`;
const password = 'Demo-Exam-Quarter-2026';
const amountLabels = ['sum_exam_tab', 'sum_exam_expense_tab', 'sum_exam_profit_tab', 'exam_registered_count_tab'];
const belt = 'Đai đỏ - Cấp 4';
const target = 'Đai đỏ 1 vạch - Cấp 3';
const standardTitle = 'Thi Quý 4/2026';
const profiles = Object.fromEntries([
    ['oct', 'Võ sinh thu riêng'],
    ['bundle', 'Võ sinh Thu gộp'],
    ['import', 'Võ sinh nhập lịch sử'],
    ['cross', 'Võ sinh khác tháng kế toán'],
    ['admission', 'Võ sinh nhập học'],
    ['canonical', 'Võ sinh đã chuẩn hóa'],
    ['cancel', 'Võ sinh hủy'],
    ['name-twin-a', 'Võ sinh trùng tên'],
    ['name-twin-b', 'Võ sinh trùng tên'],
    ['next', 'Võ sinh quý tiếp theo'],
].map(([id, displayName]) => [id, { displayName, profileId: id, memberId: 'code-' + id,
    birthYear: 2015, branch: 'CS1', status: 'active', belt }]));

const base = { type: 'Lệ phí thi', amount: 300000, txMonth: '2026-12', date: '2026-12-02',
    timestamp: Date.UTC(2026, 11, 2), examTitle: standardTitle, branch: 'CS1',
    currentBeltAtPayment: belt, examTargetBelt: target };
const feePart = (label, amount) => ({ kind: 'exam', label, amount, currentBeltAtPayment: belt, examTargetBelt: target });
const documents = {
    'oct-quick': { ...base, profileId: 'oct', studentName: profiles.oct.displayName, profileName: profiles.oct.displayName,
        description: profiles.oct.displayName + ' (Thi lên ' + target + ')', examTitle: 'Thi lên ' + target,
        txMonth: '2026-10', date: '2026-10-28' },
    'nov-bundle': { type: 'Học phí', paymentKind: 'bundle', studentId: 'code-bundle',
        examAmount: 300000, amount: 900000, txMonth: '2026-11', date: '2026-11-06', branch: 'CS1',
        components: [{ kind: 'tuition', amount: 575000 }, feePart('Thi Quý  4 2026', 300000), { kind: 'other', amount: 25000 }] },
    'nov-import': { type: 'Lệ phí thi', profileId: 'import', examTitle: 'THI QUÝ 4/2026',
        amount: '270000', txMonth: '2026-11', date: '2026-11-18', branch: 'CS1' },
    'jan-accounting': { ...base, type: 'Học phí + Lệ phí thi', profileId: 'cross',
        amount: 950000, examAmount: 250000, examTitle: 'Lệ phí thi quý IV/2026',
        txMonth: '2027-01', date: '2027-01-05', accountingMonths: ['2027-01'] },
    'nov-admission': { ...base, type: 'Thu nhập học', profileId: 'admission', examTitle: '',
        amount: 850000, examAmount: 290000, txMonth: '2026-11', date: '2026-11-15',
        components: [{ kind: 'tuition', amount: 560000 }, feePart('Thi đai quý IV năm 2026', 290000)] },
    'dec-canonical': { ...base, profileId: 'canonical', examPeriod: quarter },
    'exam-cost': { ...base, type: 'Chi phí kỳ thi', description: 'Thuê sân thi',
        examTitle: '', amount: 180000, branch: 'Chung' },
    'void': { ...base, profileId: 'cancel', examPaidCancelled: true },
    'name-only': { ...base, studentName: profiles['name-twin-a'].displayName, amount: 200000 },
    'next-quarter': { ...base, profileId: 'next', examTitle: 'Thi Quý 1/2027', amount: 310000 },
    'conflicting-period': { ...base, examPeriod: '2027-Q1', profileId: 'next' },
    'plain-tuition': { ...base, type: 'Học phí', paymentKind: 'single', examTitle: '', amount: 2000000 },
    'plain-bundle': { ...base, type: 'Học phí', paymentKind: 'bundle', examTitle: '',
        components: [{ kind: 'tuition', amount: 490000 }, { kind: 'other', amount: 10000 }], amount: 500000 },
};
const expectedAmounts = fixed
    ? ['1.910.000 ₫', '180.000 ₫', '1.730.000 ₫', '6 người']
    : ['800.000 ₫', '180.000 ₫', '620.000 ₫', '2 người'];
const expectedReceipts = (fixed
    ? ['dec-canonical', 'jan-accounting', 'name-only', 'nov-admission', 'nov-bundle', 'nov-import', 'oct-quick']
    : ['dec-canonical', 'name-only', 'oct-quick']).sort();

const authAppBridge = `import * as vendor from './firebase-auth-vendor.js';
export * from './firebase-auth-vendor.js';
const connected = new WeakSet();
export function getAuth(app) {
    const auth = vendor.getAuth(app);
    if (!connected.has(auth)) vendor.connectAuthEmulator(auth, ${JSON.stringify(authOrigin)}, { disableWarnings: true });
    connected.add(auth);
    return auth;
}`;
const firebaseAppBridge = `import * as vendor from './firebase-app-vendor.js';
export * from './firebase-app-vendor.js';
export function initializeApp(options, name) {
    return vendor.initializeApp({ ...options, projectId: ${JSON.stringify(projectId)}, apiKey: 'demo-key', authDomain: 'localhost' }, name);
}`;
const firestoreBridge = `import * as vendor from './firebase-firestore-vendor.js';
export * from './firebase-firestore-vendor.js';
const connected = new WeakSet(), filters = new WeakMap(), queries = new WeakMap();
const qa = window.__examReadQA = { calls: [], busy: 0, peak: 0, failures: {}, paused: false, examListeners: 0, examWrites: 0 };
export function getFirestore(app) {
    const db = vendor.getFirestore(app);
    if (!connected.has(db)) vendor.connectFirestoreEmulator(db, '127.0.0.1', ${firestorePort});
    connected.add(db);
    return db;
}
export function where(field, op, value) {
    const marker = vendor.where(field, op, value);
    filters.set(marker, [[field, op, value]]);
    return marker;
}
function capture(vendorFn, children) {
    const composite = vendorFn(...children);
    filters.set(composite, children.flatMap(child => filters.get(child) || []));
    return composite;
}
export const and = (...children) => capture(vendor.and, children);
export const or = (...children) => capture(vendor.or, children);
export function query(ref, ...clauses) {
    const built = vendor.query(ref, ...clauses);
    if (ref.path === ${JSON.stringify('clubs/' + club + '/transactions')}) {
        const conditions = clauses.flatMap(clause => filters.get(clause) || []);
        const fields = conditions.map(([field]) => field);
        const kind = fields.includes('examPeriod') ? 'canonical' : fields.includes('examTitle') ? 'title'
            : fields.includes('type') && fields.includes('txMonth') ? 'legacy-month' : '';
        if (kind) queries.set(built, { kind, conditions });
    }
    return built;
}
export async function getDocsFromServer(query) {
    const shape = queries.get(query);
    if (!shape) return vendor.getDocsFromServer(query);
    const call = { ...shape };
    qa.calls.push(call);
    qa.peak = Math.max(qa.peak, ++qa.busy);
    try {
        if (qa.paused) await new Promise(resolve => { qa.unpause = resolve; });
        const failure = qa.failures[call.kind] || qa.failures.all;
        if (failure) throw Object.assign(Error('Synthetic query failure'), { code: failure });
        const snapshot = await vendor.getDocsFromServer(query);
        call.serverConfirmed = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
        call.documents = snapshot.size;
        return snapshot;
    } finally { qa.busy--; }
}
export function onSnapshot(ref, ...args) {
    if (queries.has(ref)) qa.examListeners++;
    return vendor.onSnapshot(ref, ...args);
}
const checkWrite = ref => {
    if (String(ref?.path).startsWith(${JSON.stringify('clubs/' + club + '/transactions')})) qa.examWrites++;
};
export function addDoc(ref, ...args) { checkWrite(ref); return vendor.addDoc(ref, ...args); }
export function setDoc(ref, ...args) { checkWrite(ref); return vendor.setDoc(ref, ...args); }
export function deleteDoc(ref, ...args) { checkWrite(ref); return vendor.deleteDoc(ref, ...args); }
export function updateDoc(ref, ...args) { checkWrite(ref); return vendor.updateDoc(ref, ...args); }
`;
const modules = {
    'firebase-app.js': firebaseAppBridge,
    'firebase-auth.js': authAppBridge,
    'firebase-firestore.js': firestoreBridge,
};
for (const vendor of Object.keys(modules)) {
    modules[vendor.replace('.js', '-vendor.js')] = fs.readFileSync(path.join(webSdkDir, vendor), 'utf8');
}

const result = { mode, firestore: 'Emulator', auth: 'Emulator', webSdk: '10.7.1', viewports: [] };
let browser, server;
const env = await initializeTestEnvironment({
    projectId, firestore: { host, port: firestorePort, rules: fs.readFileSync(path.join(sourceRoot, 'firestore.rules'), 'utf8') },
});
try {
    const create = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const account = await create.json();
    assert(create.ok || account.error?.message === 'EMAIL_EXISTS', 'Local Auth Emulator must be available');
    const uid = create.ok ? account.localId : (await (await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
    })).json()).localId;
    assert(uid);
    await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore(), batch = sdk.writeBatch(db);
        batch.set(sdk.doc(db, 'clubs', club), { clubName: 'CLB kiểm thử Thi đai', expiryDate: '2030-12-31', accountStatus: 'active' });
        batch.set(sdk.doc(db, 'clubs', club, 'settings', 'main_config'), { branchCount: 2 });
        batch.set(sdk.doc(db, 'users', uid), { clubId: club, role: 'admin', status: 'active' });
        batch.set(sdk.doc(db, 'users', 'another-tenant'), { clubId: 'different-club', role: 'admin', status: 'active' });
        batch.set(sdk.doc(db, 'users', 'exam-coach'), { clubId: club, role: 'coach', status: 'active', branch: 'CS1' });
        for (const [id, profile] of Object.entries(profiles)) batch.set(sdk.doc(db, 'clubs', club, 'profiles', id), profile);
        for (const [id, fields] of Object.entries(documents)) batch.set(sdk.doc(db, 'clubs', club, 'transactions', id), fields);
        await batch.commit();
    });
    for (const actor of ['another-tenant', 'exam-coach']) {
        const db = env.authenticatedContext(actor).firestore();
        await assertFails(sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'clubs', club, 'transactions'), sdk.where('examPeriod', '==', quarter))));
    }
    result.deniedRoles = ['other club admin', 'coach'];

    server = http.createServer((request, response) => {
        const url = new URL(request.url, 'http://qa.local');
        const p = path.resolve(publicRoot, url.pathname === '/' ? 'index.html' : '.' + url.pathname);
        if (!p.startsWith(publicRoot + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return response.writeHead(404).end();
        const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
        response.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
        response.end(fs.readFileSync(p));
    });
    await new Promise(resolve => server.listen(0, host, resolve));
    const origin = 'http://' + host + ':' + server.address().port;
    browser = await loadPlaywright().chromium.launch({ executablePath: browserExecutable(), args: ['--no-sandbox', '--disable-background-networking'] });

    for (const width of [320, 390, 430, 1280]) {
        const mobile = width < 500;
        const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh',
            isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if ([origin, authOrigin, firestoreOrigin].includes(url.origin)) return route.continue();
            const moduleName = url.href.startsWith(cdn) && url.href.slice(cdn.length);
            if (moduleName && Object.hasOwn(modules, moduleName)) return route.fulfill({
                contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: modules[moduleName],
            });
            return route.abort('blockedbyclient');
        });
        const page = await context.newPage();
        await page.clock.setFixedTime(new Date('2026-12-02T05:00:00.000Z'));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin, { waitUntil: 'load' });
        await page.waitForFunction(() => window.MAIN_JS_LOADED && window.__appLoaded);
        await page.locator('#emailInput').fill(email);
        await page.locator('#passInput').fill(password);
        await page.locator('#btnLogin').click();
        await page.locator('#mainApp').waitFor({ state: 'visible', timeout: 20000 });
        await page.waitForFunction(() => window.__verifiedAuthContextState?.ready === true && window.userRole === 'admin');
        // The narrow layout exercises a tab entry before a selected month is available.
        if (fixed && width === 320) {
            await page.evaluate(() => {
                document.getElementById('filterMonth').value = '';
                window.__store.selectedMonth = '';
            });
        } else {
            assert.equal(await page.locator('#filterMonth').inputValue(), '2026-12');
        }
        if (mobile) {
            await page.locator('#mobileNavMore').tap();
            await page.locator('#mobileMoreExam').tap();
        } else await page.locator('#btn_exam').click();

        const settled = async period => page.waitForFunction(value => {
            const view = window.FinanceService?.getExamQuarterView?.();
            return view?.period === value && view?.state === 'PARTIAL'
                && window.__store._lastExamRenderReason === 'exam-quarter-evidence'
                && !window.__examReadQA.busy && document.getElementById('examQuarterLabel').textContent === view.label;
        }, period, { timeout: 20000 });
        await settled(quarter);
        await page.waitForFunction(() => document.querySelector('#examList [data-exam-profile-id="oct"]'));
        const capture = async () => page.evaluate(ids => {
            const view = window.FinanceService.getExamQuarterView();
            const qa = window.__examReadQA;
            return {
                summary: ids.map(id => document.getElementById(id).textContent.trim()),
                roster: [...document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id]')].map(row => row.dataset.examReceiptId).sort(),
                profileStates: Object.fromEntries([...document.querySelectorAll('#examList [data-exam-profile-id]')].map(row =>
                    [row.dataset.examProfileId, row.dataset.examPaymentState])),
                unnamedPaid: document.querySelector('#examQuarterPaidRoster [data-exam-receipt-id="nov-bundle"] td')?.textContent ?? null,
                nameVisible: !!document.querySelector('#examList [data-exam-profile-id="oct"] button.name-link')?.getClientRects().length,
                status: document.getElementById('examQuarterEvidenceStatus').textContent,
                period: view.period, queryComplete: view.queryComplete, retainedEvidence: view.retainedEvidence,
                calls: qa.calls, peakConcurrentReads: qa.peak, examListeners: qa.examListeners, examWrites: qa.examWrites,
            };
        }, amountLabels);
        const first = await capture();
        assert.equal(first.period, quarter);
        assert.deepEqual(first.summary, expectedAmounts);
        assert.deepEqual(first.roster, expectedReceipts);
        assert.equal(first.profileStates.oct, 'PAID');
        for (const id of ['admission', 'bundle', 'cross', 'import']) assert.equal(first.profileStates[id], fixed ? 'PAID' : 'UNKNOWN');
        for (const id of ['cancel', 'name-twin-a', 'name-twin-b', 'next']) assert.equal(first.profileStates[id], 'UNKNOWN');
        assert.equal(first.unnamedPaid, fixed ? profiles.bundle.displayName : null);
        assert.equal(first.nameVisible, true);
        assert.equal(first.peakConcurrentReads, 1);
        assert.equal(first.examWrites + first.examListeners, 0);
        assert.deepEqual(first.calls.slice(0, 3).map(call => [call.kind, call.serverConfirmed]),
            [['canonical', true], ['title', true], ['legacy-month', true]]);
        assert.deepEqual(errors, []);
        result.viewports.push({ width, ...first });

        if (fixed && width === 390) {
            const reads = first.calls.length;
            await page.locator('#searchInput').evaluate(input => {
                input.value = 'nhap lich su';
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await page.waitForFunction(() => document.querySelectorAll('#examList tr[data-exam-profile-id]').length === 1);
            assert.equal((await capture()).calls.length, reads);
            await page.locator('#searchInput').evaluate(input => {
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });

            await page.evaluate(async () => {
                const refresh = () => window.FinanceService.loadExamQuarterEvidence({ refresh: true });
                await Promise.all([refresh(), refresh(), refresh()]);
            });
            assert.equal((await capture()).calls.length, reads + 3);

            // A receipt cleared by an operator must not leak back through the prior view.
            await env.withSecurityRulesDisabled(ctx => sdk.deleteDoc(sdk.doc(ctx.firestore(), 'clubs', club, 'transactions', 'nov-bundle')));
            await page.evaluate(() => {
                window.__examReadQA.failures['legacy-month'] = 'unavailable';
                window.requestExamQuarterRefresh('qa-one-source-failed', { refresh: true });
            });
            await page.waitForFunction(() => /chưa tải đủ/i.test(document.getElementById('examQuarterEvidenceStatus').textContent));
            const partial = await capture();
            assert.deepEqual(partial.roster, ['dec-canonical', 'jan-accounting', 'name-only']);
            assert.deepEqual(partial.summary, ['750.000 ₫', '—', '—', '2 người']);
            assert.equal(partial.profileStates.bundle, 'UNKNOWN');
            assert.equal(partial.retainedEvidence, false);
            result.partialRead = { status: 'PASS', summary: partial.summary, roster: partial.roster };

            await page.evaluate(() => {
                window.__examReadQA.failures = { all: 'unavailable' };
                window.requestExamQuarterRefresh('qa-offline', { refresh: true });
            });
            await page.waitForFunction(() => /lần xác minh trước/i.test(document.getElementById('examQuarterEvidenceStatus').textContent));
            const offline = await capture();
            assert.deepEqual(offline.roster, partial.roster);
            assert.deepEqual(offline.summary, ['—', '—', '—', 'Chưa đủ dữ liệu']);
            assert.equal(offline.profileStates.canonical, 'PREVIOUSLY_PAID');
            result.offline = { status: 'PASS', summary: offline.summary, retainedEvidence: offline.retainedEvidence };

            await page.evaluate(() => {
                window.__examReadQA.failures = { all: 'permission-denied' };
                window.requestExamQuarterRefresh('qa-revoked', { refresh: true });
            });
            await page.waitForFunction(() => /chưa có quyền/i.test(document.getElementById('examQuarterEvidenceStatus').textContent));
            const revoked = await capture();
            assert.deepEqual(revoked.roster, []);
            assert.equal(revoked.profileStates.canonical, 'UNKNOWN');
            result.deniedRefresh = { status: 'PASS', clearedPriorRows: true };

            await page.evaluate(() => {
                Object.assign(window.__examReadQA, { failures: {}, paused: true });
                window.requestExamQuarterRefresh('qa-pause-quarter', { refresh: true });
            });
            await page.waitForFunction(() => typeof window.__examReadQA.unpause === 'function');
            await page.evaluate(() => {
                const input = document.getElementById('filterMonth');
                input.value = '2027-01';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            await page.waitForFunction(() => window.FinanceService.getExamQuarterView()?.period === '2027-Q1');
            await page.evaluate(() => {
                window.__examReadQA.paused = false;
                window.__examReadQA.unpause();
            });
            await settled('2027-Q1');
            const next = await capture();
            assert.deepEqual(next.roster, ['next-quarter']);
            assert.deepEqual(next.summary, ['310.000 ₫', '—', '—', '1 người']);
            assert.equal(next.peakConcurrentReads, 1);
            result.quarterSwitch = { status: 'PASS', summary: next.summary, peakConcurrentReads: next.peakConcurrentReads };

            const earlierIds = Array.from({ length: 205 }, (_, i) => 'aa-no-exam-' + String(i).padStart(3, '0'));
            await env.withSecurityRulesDisabled(async ctx => {
                const db = ctx.firestore(), batch = sdk.writeBatch(db);
                batch.set(sdk.doc(db, 'clubs', club, 'transactions', 'nov-bundle'), documents['nov-bundle']);
                for (const id of earlierIds) batch.set(sdk.doc(db, 'clubs', club, 'transactions', id), {
                    ...documents['plain-bundle'], txMonth: '2026-11', date: '2026-11-01',
                });
                await batch.commit();
            });
            const paginationStart = next.calls.length;
            await page.evaluate(() => {
                const input = document.getElementById('filterMonth');
                input.value = '2026-12';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            await settled(quarter);
            const paginated = await capture();
            const monthPages = paginated.calls.slice(paginationStart).filter(call => call.kind === 'legacy-month');
            assert.equal(monthPages.length, 2);
            assert.equal(monthPages[0].documents, 200);
            assert(monthPages[1].documents > 5);
            assert.deepEqual(paginated.summary, expectedAmounts);
            assert.deepEqual(paginated.roster, expectedReceipts);
            result.pagination = { status: 'PASS', documentCounts: monthPages.map(call => call.documents) };
            await env.withSecurityRulesDisabled(async ctx => {
                const db = ctx.firestore(), batch = sdk.writeBatch(db);
                for (const id of earlierIds) batch.delete(sdk.doc(db, 'clubs', club, 'transactions', id));
                await batch.commit();
            });
        }
        await context.close();
    }
    result.status = 'PASS';
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ status: result.status, mode, viewports: result.viewports.map(entry => entry.width),
        summary: result.viewports[0].summary }));
} finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await env.cleanup();
}
