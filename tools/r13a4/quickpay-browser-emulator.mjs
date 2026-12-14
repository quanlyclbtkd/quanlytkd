// A9R18 QuickPay integration. The app, modal, SDK 10.7.1 and Rules run on loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { loadPlaywright, browserExecutable } from '../test-runtime.mjs';

const [baselineArg, canvasArg, outputArg] = process.argv.slice(2);
const verificationOnly = process.argv.includes('--verification-only');
const reversalComparison = process.argv.includes('--reversal-comparison');
assert(baselineArg && canvasArg && outputArg, 'Usage: node tools/r13a4/quickpay-browser-emulator.mjs <R13A3 SOURCE> <html2canvas-1.4.1.js> <result.json>');
const baseline = path.resolve(baselineArg);
const current = process.cwd();
const firestore = process.env.FIRESTORE_EMULATOR_HOST;
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const projectId = process.env.GCLOUD_PROJECT;
assert.match(firestore || '', /^127\.0\.0\.1:\d+$/);
assert.match(auth || '', /^127\.0\.0\.1:\d+$/);
assert.equal(projectId, 'demo-a9r18-quickpay');
const month = new Date().toISOString().slice(0, 7);
function shiftMonth(value, by) {
    const [y, m] = value.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
const delays = { evidenceMs: 70, commitMs: 25 };
const q = ['Học phí', 'CS1'];
const club = 'test-quickpay-club';
const accounts = {};
for (const role of ['admin', 'coach']) {
    const email = role + '@a9r18-quickpay.example.test';
    const password = 'Emulator-Only-QuickPay-9!';
    const response = await fetch('http://' + auth + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    assert.equal(response.ok, true, 'seed synthetic Auth account');
    accounts[role] = { email, password, uid: (await response.json()).localId };
}
const env = await initializeTestEnvironment({
    projectId, firestore: { host: '127.0.0.1', port: Number(firestore.split(':')[1]), rules: fs.readFileSync('firestore.rules', 'utf8') },
});
const sizes = [1, 1, 3, 6, 12, 1, 3, 6, 12, 1, 3];
const fixtureName = (variant, i) => variant + '-student-' + i;
const profile = (name, size = 1) => ({
    profileId: 'id-' + name, displayName: name, name, status: 'active', branch: q[1],
    tuitionFee: 100000, admissionDate: shiftMonth(month, 1 - size) + '-01',
    paidUntil: shiftMonth(month, -size), paidMonths: [],
});
const rootRef = (db, ...parts) => sdk.doc(db, 'clubs', club, ...parts);
const txs = db => sdk.collection(db, 'clubs', club, 'transactions');
const claims = db => sdk.collection(db, 'clubs', club, 'tuitionClaims');
const exportResult = {
    testStatus: 'PENDING', scope: 'Real Chromium browser, full local app, Firebase Web SDK 10.7.1, actual Auth and Firestore Emulator Rules',
    device: 'Chromium mobile emulation, 390x844, with 320/430px responsive checks',
    profile: { ...delays, loopback: true }, before: [], after: [], checks: {}, console: {},
};
let server, browser;
const officialSdk = 'https://www.gstatic.com/firebasejs/10.7.1/';
const asset = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const sdkDir = path.join(current, 'tools/a9r13/vendor/firebase-10.7.1');
const types = {
    '.js': 'application/javascript', '.mjs': 'application/javascript', '.html': 'text/html',
    '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
    '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2',
};
function htmlFor(root) {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const marker = '    window._fb_init = { initializeApp, getFirestore,';
    assert(html.includes(marker));
    const setup = [
        'import { initializeFirestore, connectFirestoreEmulator } from "' + officialSdk + 'firebase-firestore.js";',
        'import { connectAuthEmulator } from "' + officialSdk + 'firebase-auth.js";',
        'import { SDK_VERSION } from "' + officialSdk + 'firebase-app.js";',
        'const project = ' + JSON.stringify(projectId) + ';',
        'const fixture = window.__quickPayFixture = { sdkVersion: SDK_VERSION, samples: [], sample: null };',
        'const init = (_, appName) => initializeApp({projectId:project, apiKey:"demo-key", authDomain:"localhost"}, appName);',
        'const databases = new WeakMap(), auths = new WeakMap();',
        'const localDb = app => { if (!databases.has(app)) { const db = initializeFirestore(app,{experimentalForceLongPolling:true}); connectFirestoreEmulator(db,"127.0.0.1",' + firestore.split(':')[1] + '); databases.set(app, db); } return databases.get(app); };',
        'const localAuth = app => { if (!auths.has(app)) { const instance = getAuth(app); connectAuthEmulator(instance,"http://' + auth + '",{disableWarnings:true}); auths.set(app, instance); } return auths.get(app); };',
        'fixture.pause = ms => new Promise(resolve => setTimeout(resolve, ms));',
        'const tracked = async (kind, read) => { const sample = fixture.sample; if (!sample || !kind) return read(); const elapsed = {kind,start:performance.now()}; sample.reads.push(elapsed); try { if (sample.addDelay) await fixture.pause(' + delays.evidenceMs + '); return await read(); } finally { elapsed.end=performance.now(); } };',
        'const trackedDoc = ref => tracked(ref.parent?.id==="profiles"?"profile":"",()=>getDocFromServer(ref));',
        'const trackedQuery = ref => { const query = ref._query; const limit = query?.limit; return tracked(query?.path?.lastSegment()==="transactions"&&(limit===201||limit===401)?(limit===401?"receipt-combined":"receipt-lane"):"",()=>getDocsFromServer(ref)); };',
    ].join('\n');
    const start = html.indexOf(marker);
    const end = html.indexOf('};', start) + 2;
    const assignment = html.slice(start, end)
        .replace('initializeApp, getFirestore,', 'initializeApp: init, getFirestore: localDb,')
        .replace('getAuth, signInWithEmailAndPassword,', 'getAuth: localAuth, signInWithEmailAndPassword,')
        .replace('getDocFromServer, onSnapshot,', 'getDocFromServer: trackedDoc, onSnapshot,')
        .replace('getDocsFromServer, limit,', 'getDocsFromServer: trackedQuery, limit,');
    return html.slice(0, start) + setup + '\n' + assignment + html.slice(end);
}

function bootServer() {
    return http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/') {
            res.setHeader('content-type', 'text/html');
            res.end('<!DOCTYPE html><meta charset=utf-8>Local test');
            return;
        }
        const part = /^\/(before|after)\/(.*)$/.exec(decodeURIComponent(url.pathname));
        if (!part) { res.writeHead(404).end(); return; }
        const root = part[1] === 'before' ? baseline : current;
        const relative = part[2] || 'index.html';
        const filename = path.resolve(root, relative);
        if (!filename.startsWith(root + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
            res.writeHead(404).end();
            return;
        }
        res.setHeader('content-type', types[path.extname(filename)] || 'application/octet-stream');
        res.setHeader('cache-control', 'no-store');
        res.end(relative === 'index.html' ? htmlFor(root) : fs.readFileSync(filename));
    });
}

async function signedInPage(variant, origin, role = 'admin') {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
        deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
    });
    const blocked = new Set();
    await context.route('**/*', async route => {
        const url = route.request().url();
        if (url.startsWith(officialSdk)) {
            const file = path.basename(new URL(url).pathname);
            if (/^firebase-(app|firestore|auth)\.js$/.test(file)) {
                await route.fulfill({ contentType: 'application/javascript', path: path.join(sdkDir, file) });
                return;
            }
        }
        if (url === asset) { await route.fulfill({ contentType: 'application/javascript', path: canvasArg }); return; }
        if (new URL(url).hostname === '127.0.0.1') { await route.continue(); return; }
        if (/^https:\/\/fonts\.googleapis\.com\//.test(url)) {
            await route.fulfill({ contentType: 'text/css', body: '' });
            return;
        }
        blocked.add(new URL(url).hostname);
        await route.abort();
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 250));
    });
    page.on('pageerror', error => pageErrors.push(error.message.slice(0, 250)));
    await page.goto(origin + '/' + variant + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#emailInput').fill(accounts[role].email);
    await page.locator('#passInput').fill(accounts[role].password);
    await page.locator('#btnLogin').click();
    try {
        await page.waitForFunction(role => window.__verifiedAuthContextState?.ready
            && window.__verifiedAuthContextState?.role === role
            && window.__store?.clubId === 'test-quickpay-club', role, { timeout: 20000 });
    } catch (error) {
        throw new Error('Full app login did not reach verified context. ' + JSON.stringify({ variant, role, pageErrors, consoleErrors, blocked:[...blocked] }), { cause: error });
    }
    await page.waitForFunction(() => window.__quickPayFixture?.sdkVersion === '10.7.1'
        && !!window.FinanceService?.commitAtomicWritePlan && !!window.TuitionCommandBoundary?.collectTuition, {}, { timeout: 15000 });
    return { context, page, consoleErrors, pageErrors, blocked };
}

async function observe(page) {
    await page.evaluate(({ commitMs }) => {
        const fixture = window.__quickPayFixture;
        const service = window.FinanceService;
        const commit = service.commitAtomicWritePlan.bind(service);
        service.commitAtomicWritePlan = async plan => {
            const sample = fixture.sample;
            const timing = sample && plan.transactions?.some(tx => tx.reason === 'tuition-command-collect');
            if (timing) {
                sample.commitStart = performance.now();
                if (sample.addDelay) await fixture.pause(commitMs);
            }
            if (fixture.commitBarrier) await fixture.commitBarrier;
            const answer = await commit(plan);
            if (timing && answer.primaryCommitted) {
                sample.ack = performance.now();
                sample.primaryCommitted = true;
            }
            return answer;
        };
        const receipt = window.exportReceipt;
        window.exportReceipt = (...args) => {
            const sample = fixture.sample;
            if (!sample) return receipt(...args);
            sample.queuedPerf = performance.now();
            sample.queuedWall = Date.now();
            sample.queuedAfterAck = sample.primaryCommitted === true;
            return receipt(...args).then(result => {
                sample.receiptCount++;
                sample.render = { ok: result.ok, qms: result.diagnostics?.queueWaitMs, opened: Number(document.getElementById('receiptModal')?.dataset.receiptOpenedAt) };
                return result;
            });
        };
    }, delays);
}

async function pressDebt(page, name, size) {
    const row = page.locator('[data-debt-id="' + name + '"]');
    await row.getByRole('button', { name: /Thu/ }).click({ timeout: 10000 });
    const button = page.locator('#qpm_options button').nth(size - 1);
    await button.evaluate(el => el.addEventListener('click', () => {
        const fixture = window.__quickPayFixture;
        fixture.sample = {
            start: performance.now(), clickWall: Date.now(), reads: [], addDelay: true, receiptCount: 0,
            modalBefore: Number(document.getElementById('receiptModal').dataset.receiptOpenedAt || 0),
        };
    }, { once: true, capture: true }));
    await button.click();
    try {
        await page.waitForFunction(() => {
            const sample = window.__quickPayFixture.sample;
            return sample?.render?.ok === true && sample.render.opened > sample.modalBefore;
        }, {}, { timeout: 12000 });
    } catch (error) {
        const info = await page.evaluate(() => ({
            sample: window.__quickPayFixture.sample, toast: document.getElementById('toastMessage')?.textContent,
            metrics: window.FinanceService.getDirectTuitionReadDiagnostics?.().slice(-2),
        }));
        throw new Error('Receipt was not opened. ' + JSON.stringify(info), { cause: error });
    }
    const visible = await page.locator('#receiptModal').isVisible();
    const data = await page.evaluate(() => window.__quickPayFixture.sample);
    assert.equal(visible, true);
    assert.equal(data.receiptCount, 1);
    assert.equal(data.queuedAfterAck, true);
    const phases = data.reads;
    const result = {
        months: size, sdkOperations: phases.map(p => p.kind),
        profileReadMs: phases[0].end - phases[0].start,
        receiptEvidenceMs: phases.at(-1).end - phases[1].start,
        commitMs: data.ack - data.commitStart,
        clickToPrimaryAckMs: data.ack - data.start,
        primaryAckToReceiptQueuedMs: data.queuedPerf - data.ack,
        receiptQueueWaitMs: data.render.qms,
        receiptRenderMs: Math.max(0, data.render.opened - data.queuedWall - data.render.qms),
        clickToReceiptVisibleMs: data.render.opened - data.clickWall,
    };
    assert(Object.values(result).filter(val => typeof val === 'number').every(val => Number.isFinite(val) && val >= 0));
    await page.locator('#receiptModal').evaluate(el => { el.style.display = 'none'; });
    await page.evaluate(() => { window.__quickPayFixture.sample = null; });
    await row.waitFor({ state: 'hidden', timeout: 9000 });
    return result;
}

async function storedCounts(name, profileId = 'id-' + name) {
    let counts;
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const [receipts, monthClaims, p] = await Promise.all([
            sdk.getDocs(sdk.query(txs(db), sdk.where('profileId', '==', profileId))),
            sdk.getDocs(sdk.query(claims(db), sdk.where('profileDocId', '==', name))),
            sdk.getDoc(rootRef(db, 'profiles', name)),
        ]);
        counts = { receipts: receipts.size, claims: monthClaims.size,
            paid: (p.data()?.paidMonths || []).length, firstReceipt: receipts.docs[0]?.id };
    });
    return counts;
}

async function readyDebtPage(variant, origin) {
    const state = await signedInPage(variant, origin);
    await state.page.locator('#mobileNavDebt').click();
    await state.page.locator('[data-debt-id="' + fixtureName(variant,0) + '"]').waitFor({timeout:12000});
    await observe(state.page);
    return state;
}

async function measureCollection(variant, state, index) {
    const name = fixtureName(variant,index);
    const sample = await pressDebt(state.page,name,sizes[index]);
    const expected = variant === 'before'
        ? ['profile','receipt-lane','receipt-lane'] : ['profile','receipt-combined'];
    assert.deepEqual(sample.sdkOperations,expected);
    const counts = await storedCounts(name);
    assert.deepEqual([counts.receipts,counts.claims,counts.paid],[1,sizes[index],sizes[index]]);
    if(index>0) exportResult[variant].push(sample);
    console.log(variant,index===0?'warmup':index,sizes[index],Math.round(sample.clickToReceiptVisibleMs));
}

function acceptConfirmation(dialog) { return dialog.accept(); }

function stats(rows, key) {
    const values = rows.map(row => row[key]).sort((a,b) => a-b);
    const percentile = p => Math.round(values[Math.ceil(p * values.length) - 1] * 100) / 100;
    const mid = (values.at(Math.floor((values.length - 1) / 2)) + values.at(Math.floor(values.length / 2))) / 2;
    return { p50: Math.round(mid * 100) / 100, p95: percentile(.95) };
}

try {
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const batch = sdk.writeBatch(db);
        const settings = { branchCount: 2, branchNames: { CS1:'Cơ sở 1', CS2:'Cơ sở 2' }, tuitionFee: 100000, location: 'Quy Nhơn' };
        batch.set(rootRef(db), { clubName: 'R13-A4 QA', accountStatus: 'active', status: 'active',
            expiryDate: '2099-12-31', adminEmail: accounts.admin.email, examEnabled: false });
        batch.set(rootRef(db, 'settings', 'main_config'), settings);
        for (const [role, account] of Object.entries(accounts)) {
            const data = { role, clubId: club, status:'active', branch:'CS1', coachBranch:'CS1', allowedBranches:['CS1'] };
            batch.set(sdk.doc(db, 'users', account.uid), data);
            if (role === 'coach') batch.set(rootRef(db, 'coaches', account.uid), { uid:account.uid, ...data });
        }
        for (const variant of ['before', 'after']) {
            for (const [i, count] of sizes.entries()) {
                const name = fixtureName(variant, i);
                batch.set(rootRef(db, 'profiles', name), profile(name, count));
            }
        }
        for (const name of ['query-member', 'legacy-member', 'race-member', 'tuition-tab-member', 'render-failure-member', 'saturated-profile', 'saturated-description']) {
            batch.set(rootRef(db, 'profiles', name), name==='tuition-tab-member'
                ? { ...profile(name), profileId:name } : profile(name));
        }
        for (const [key, data] of Object.entries({
            idOnly: { profileId:'id-query-member', description:'other' },
            nameOnly: { description:'query-member' },
            intersection: { profileId:'id-query-member', description:'query-member' },
            neither: { profileId:'other', description:'other' },
        })) batch.set(rootRef(db, 'transactions', key), { type:'Khác', date:'2024-01-01', ...data });
        batch.set(rootRef(db, 'transactions', 'legacy-receipt'), {
            type:q[0], branch:q[1], description:'legacy-member', amount:100000, date:month+'-01', txMonth:month,
        });
        for (const [name, field] of [['saturated-profile','profileId'],['saturated-description','description']]) {
            const value = field === 'profileId' ? 'id-' + name : name;
            for (let i = 0; i < 201; i++) batch.set(rootRef(db, 'transactions', name+'-'+i), { type:'Khác', date:'2024-01-01', [field]:value });
        }
        await batch.commit();
    });
    server = bootServer();
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const pw = loadPlaywright();
    browser = await pw.chromium.launch({ executablePath:browserExecutable(pw), headless:true,
        args:['--no-sandbox', '--disable-background-networking'] });
    if(reversalComparison){
        exportResult.reversalComparison={};
        for(const variant of ['before','after']){
            const state=await readyDebtPage(variant,origin);
            const client=state.page;
            exportResult.reversalComparison[variant]=[];
            await client.evaluate(()=>{
                const service=window.FinanceService;
                const remove=service.deleteTuitionReceiptAtomic.bind(service);
                service.deleteTuitionReceiptAtomic=async(...args)=>{
                    try{return await remove(...args);}
                    catch(error){window.__quickPayFixture.reversalCode=String(error?.code||'');throw error;}
                };
            });
            for(const index of [1,10,3]){
                await client.locator('#mobileNavDebt').click();
                const name=fixtureName(variant,index);
                await pressDebt(client,name,sizes[index]);
                const receipt=await storedCounts(name);
                await client.locator('#mobileNavTuition').click();
                await client.waitForFunction(id=>window.__store?.transactions?.some(tx=>tx.id===id),
                    receipt.firstReceipt,{timeout:9000});
                client.on('dialog',acceptConfirmation);
                let ok,code;
                try{
                    const outcome=await client.evaluate(async id=>{
                        window.__quickPayFixture.reversalCode='';
                        const removed=await window.deleteTx(id,'');
                        return {ok:removed===true,code:window.__quickPayFixture.reversalCode};
                    },receipt.firstReceipt);
                    ok=outcome.ok;code=outcome.code;
                }finally{client.off('dialog',acceptConfirmation);}
                const after=await storedCounts(name);
                assert.deepEqual([after.receipts,after.claims,after.paid],ok?[0,0,0]:[1,sizes[index],sizes[index]]);
                const detail={months:sizes[index],ok,code,retainedWhenDenied:!ok&&after.receipts===1};
                exportResult.reversalComparison[variant].push(detail);
                console.log('REVERSAL',variant,JSON.stringify(detail));
            }
            await state.context.close();
        }
        assert.deepEqual(exportResult.reversalComparison.before,exportResult.reversalComparison.after);
        exportResult.testStatus='PASS_BASELINE_PARITY';
        await browser.close();
        browser=null;
    } else {
    const a4 = await readyDebtPage('after',origin);
    if(verificationOnly){
        await measureCollection('after',a4,10);
        exportResult.console.after={page:a4.pageErrors.slice(),error:a4.consoleErrors.slice()};
    }else{
        const a3 = await readyDebtPage('before',origin);
        for(let i=0;i<sizes.length;i++){
            if(i%2===0){
                await measureCollection('before',a3,i);
                await measureCollection('after',a4,i);
            }else{
                await measureCollection('after',a4,i);
                await measureCollection('before',a3,i);
            }
        }
        for(const [variant,state] of [['before',a3],['after',a4]]) {
            exportResult.console[variant]={page:state.pageErrors.slice(),error:state.consoleErrors.slice()};
        }
        await a3.context.close();
    }
    const { page } = a4;
    const failures={};
    const verify = async (name,test) => {
        try{await test();exportResult.checks[name]='PASS';console.log('PASS',name);}
        catch(error){failures[name]=error.message;exportResult.checks[name]='FAIL';console.error('FAIL',name,error.message);}
    };
    const queryProof = await page.evaluate(async month => {
        const service = window.FinanceService, owner = window.TuitionCommandBoundary;
        const query = await service.getTuitionReceiptEvidenceForWrite({ studentName:'query-member', profileId:'id-query-member',targetMonths:[month] });
        const legacy = await owner.resolveTuitionSettlementForWrite({ studentName:'legacy-member',targetMonths:[month] });
        const saturation = [];
        for (const name of ['saturated-profile','saturated-description']) {
            const d = await owner.collectTuition({ studentName:name,months:[month],branch:'CS1',amount:100000,tuitionFeeSnapshot:100000 });
            saturation.push({ code:d.reason, write:d.primaryWritePerformed });
        }
        return { returned:query.rows.map(r=>r.id).sort(), serverComplete:query.serverComplete,
            used:query.diagnostic.transport, legacy:legacy.status, saturation };
    }, month);
    assert.deepEqual(queryProof, { returned:['idOnly','intersection','nameOnly'], serverComplete:true, used:'combined-or',
        legacy:'PAID', saturation:[{code:'tuition/profile-receipt-limit',write:false},{code:'tuition/profile-receipt-limit',write:false}] });
    exportResult.checks.actualOrQuery = 'PASS';
    exportResult.checks.legacyAndLaneSaturation = 'PASS';
    exportResult.checks.debtPaymentAndRefresh = 'PASS';

    await verify('tuitionTabCollection',async()=>{
        await page.locator('#mobileNavTuition').click();
        await page.locator('#btnMultiItem').click();
        const tabName='tuition-tab-member';
        await page.locator('#mi_name_search').fill(tabName);
        await page.locator('#mi-autocomplete-list').getByText(tabName,{exact:true}).click({timeout:7000});
        await page.locator('#mi_tuition_enabled').check({timeout:5000});
        await page.locator('#mi_tuition_month').fill(month);
        await page.locator('#mi_tuition_pkg').selectOption('1');
        await page.locator('#mi_tuition_display').fill('100000');
        const before = await page.locator('#receiptModal').evaluate(el=>Number(el.dataset.receiptOpenedAt||0));
        page.on('dialog', acceptConfirmation);
        try {
            await page.locator('#multiItemModal button[onclick*="processMultiItem"][onclick*="pay"]').click({timeout:5000});
            await page.waitForFunction(before=>Number(document.getElementById('receiptModal').dataset.receiptOpenedAt||0)>before,
                before,{timeout:10000});
            const value=await storedCounts(tabName,tabName);
            assert.deepEqual([value.receipts,value.claims,value.paid],[1,1,1]);
        }finally{
            page.off('dialog',acceptConfirmation);
            await page.locator('#receiptModal').evaluate(el=>{el.style.display='none';});
        }
    });

    await verify('receiptFailureAfterAck',async()=>{
    const detached = await page.evaluate(async month => {
        const fixture=window.__quickPayFixture;
        const original=window.exportReceipt;
        fixture.restoreReceipt=()=>{window.exportReceipt=original};
        window.exportReceipt=()=>new Promise(resolve=>{fixture.finishReceiptRender=resolve;});
        const paid=await window.quickPay('render-failure-member',month,'CS1','100000',true);
        return paid===true && typeof fixture.finishReceiptRender==='function';
    }, month);
    assert.equal(detached,true);
    const detachedCounts=await storedCounts('render-failure-member');
    assert.deepEqual([detachedCounts.receipts,detachedCounts.claims,detachedCounts.paid],[1,1,1]);
    await page.evaluate(()=>{
        const fixture=window.__quickPayFixture;
        fixture.finishReceiptRender({ok:false,reason:'test-receipt-failure'});
        fixture.restoreReceipt();
    });
    await page.waitForFunction(()=>document.getElementById('toastMessage').textContent.includes('Không thu lại khoản tiền này'),
        {}, {timeout:5000});
    });

    await verify('concurrentClients',async()=>{
        const pending = await signedInPage('after', origin);
        const clients=[page,pending.page];
        try{
            await Promise.all(clients.map(client=>client.waitForFunction(()=>Boolean(window.__store?.profiles?.['race-member']),
                {}, {timeout:12000})));
            for(const client of clients){
                await client.evaluate(month=>{
                    const fixture=window.__quickPayFixture;
                    const service=window.FinanceService;
                    const original=service.commitAtomicWritePlan;
                    fixture.restoreCommit=()=>{service.commitAtomicWritePlan=original};
                    const barrier=new Promise(resolve=>{fixture.releaseRace=resolve;});
                    service.commitAtomicWritePlan=async(plan)=>{
                        fixture.raceReached=true;
                        await barrier;
                        return original.call(service,plan);
                    };
                    fixture.race=window.TuitionCommandBoundary.collectTuition({studentName:'race-member',
                        months:[month],branch:'CS1',amount:100000,tuitionFeeSnapshot:100000})
                        .then(r=>({committed:r.primaryCommitted===true,reason:r.reason}))
                        .catch(error=>({committed:false,reason:String(error?.code||error?.message||'command-failed')}));
                    fixture.race.then(outcome=>{fixture.raceOutcome=outcome;});
                },month);
            }
            await Promise.all(clients.map(client=>client.waitForFunction(()=>{
                const f=window.__quickPayFixture;return f.raceReached||f.raceOutcome;
            },{},{timeout:12000})));
            const gateOutcomes=await Promise.all(clients.map(client=>client.evaluate(()=>{
                const f=window.__quickPayFixture;return {reached:f.raceReached===true,early:f.raceOutcome};
            })));
            assert(gateOutcomes.every(v=>v.reached),JSON.stringify(gateOutcomes));
            await Promise.all(clients.map(client=>client.evaluate(()=>window.__quickPayFixture.releaseRace())));
            const raced=await Promise.all(clients.map(client=>client.evaluate(()=>window.__quickPayFixture.race)));
            assert.equal(raced.filter(r=>r.committed).length,1,JSON.stringify(raced));
            const racedCounts=await storedCounts('race-member');
            assert.deepEqual([racedCounts.receipts,racedCounts.claims,racedCounts.paid],[1,1,1]);
        }finally{
            await Promise.allSettled(clients.map(client=>client.evaluate(()=>{
                const f=window.__quickPayFixture;f.releaseRace?.();f.restoreCommit?.();
            })));
            await pending.context.close();
        }
    });

    await verify('reversal',async()=>{
        const last=fixtureName('after',10);
        const original=await storedCounts(last);
        assert.equal(original.receipts,1);
        await page.locator('#mobileNavTuition').click();
        await page.waitForFunction(id=>window.__store?.transactions?.some(tx=>tx.id===id),
            original.firstReceipt,{timeout:9000});
        page.on('dialog',acceptConfirmation);
        try{
            const reversed=await page.evaluate(id=>window.deleteTx(id,''),original.firstReceipt);
            const afterReverse=await storedCounts(last);
            const toast=await page.locator('#toastMessage').textContent();
            assert.equal(reversed,true,toast);
            assert.deepEqual([afterReverse.receipts,afterReverse.claims,afterReverse.paid],[0,0,0],toast);
        }finally{
            page.off('dialog',acceptConfirmation);
        }
    });

    await verify('coachLogout',async()=>{
    const coach = await signedInPage('after', origin, 'coach');
    for (const width of [320,390,430]) {
        await coach.page.setViewportSize({ width, height:844 });
        await coach.page.locator('#coachMobileLogoutAction').waitFor({state:'visible',timeout:9000});
        assert.equal(await coach.page.locator('#mobileNavAttendance').isVisible(),true);
        for(const id of ['mobileNavMore','mobileNavTuition','mobileNavDebt','mobileNavStudents']) {
            assert.equal(await coach.page.locator('#'+id).isVisible(),false,id);
        }
    }
    await coach.page.locator('#coachMobileLogoutAction').click();
    await coach.page.locator('#emailInput').waitFor({state:'visible',timeout:9000});
    assert.deepEqual(coach.pageErrors,[]);
    exportResult.console.coach={page:coach.pageErrors,error:coach.consoleErrors};
    await coach.context.close();
    });
    await a4.context.close();
    if(!verificationOnly){
        const keys=Object.keys(exportResult.before[0]).filter(k=>!['months','sdkOperations'].includes(k));
        exportResult.summary=Object.fromEntries(['before','after'].map(v=>[v,Object.fromEntries(keys.map(k=>[k,stats(exportResult[v],k)]))]));
        assert(exportResult.summary.after.clickToPrimaryAckMs.p50<=exportResult.summary.before.clickToPrimaryAckMs.p50);
    }
    exportResult.failures=failures;
    assert.deepEqual(failures,{});
    exportResult.testStatus = 'PASS';
    }
} catch (error) {
    exportResult.testStatus = 'FAIL';
    exportResult.error = error.message;
    throw error;
} finally {
    await browser?.close();
    if (server) await new Promise(resolve=>server.close(resolve));
    await env.cleanup();
    fs.writeFileSync(outputArg, JSON.stringify(exportResult,null,2)+'\n');
}

