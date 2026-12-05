import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [variant, output, predecessor] = process.argv.slice(2);
assert(['baseline', 'candidate'].includes(variant) && output);
assert.equal(process.env.GCLOUD_PROJECT, 'demo-exam-usability-r13-browser');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
const source = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const pinned = fs.readFileSync(source, 'utf8');
const testStart = pinned.indexOf('const devices = [];');
assert(testStart > 0);
let harness = pinned.slice(0, testStart);
function replace(before, after) {
    assert.equal(harness.split(before).length, 2, before);
    harness = harness.replace(before, after);
}
replace("import { decodeFinancialDocument } from '../../js/core/examFinancialDocument.js';",
    "import { decodeFinancialDocument, encodeFinancialDocument } from '../../js/core/examFinancialDocument.js';");
replace("if (dialog.type()==='prompt') await dialog.accept('300000');", `if (dialog.type()==='prompt') {
            prompts.push(dialog.message());
            await dialog.accept(dialog.message().includes('XLSX') || dialog.message().includes('Nhập lý do')
                ? 'Demo: xác minh lại đăng ký' : '300000');
        }`);
replace('        export async function getDocFromServer(ref) {', `        const metrics = window.__r15Sdk ||= { queries:[], serverQueryCalls:0, pointCalls:0, legacyPointCalls:0,
            legacyQueryCalls:0, snapshots:0, transactions:[] };
        export async function getDocsFromServer(ref) {
            metrics.serverQueryCalls++;
            const snap = await sdk.getDocsFromServer(ref);
            metrics.queries.push(snap.size);
            return snap;
        }
        export function getDoc(...args) {
            metrics.legacyPointCalls++;
            return sdk.getDoc(...args);
        }
        export function getDocs(...args) {
            metrics.legacyQueryCalls++;
            return sdk.getDocs(...args);
        }
        export function onSnapshot(...args) {
            metrics.snapshots++;
            return sdk.onSnapshot(...args);
        }
        export async function getDocFromServer(ref) {
            metrics.pointCalls++;`);
replace('            return sdk.runTransaction(db, tx => {', `            const trace={reads:0, attempts:0, maxAttempts:options?.maxAttempts || null};
            metrics.transactions.push(trace);
            return sdk.runTransaction(db, tx => {
                trace.attempts++;`);
replace('                    const snap = await get(ref);', '                    trace.reads++;\n                    await window.__r15PauseTransactionReads?.(ref.path);\n                    const snap = await get(ref);');
replace("    await page.locator('#mainApp').waitFor({ state:'visible' });", `    await page.locator('#mainApp').waitFor({ state:'visible' }).catch(async error=>{
        const state=await page.evaluate(()=>({auth:window.__verifiedAuthContextState,login:document.getElementById('loginErrorMessage')?.textContent,
            alerts:[...document.querySelectorAll('#loginOverlay [role=alert]')].map(el=>el.textContent)}));
        throw Error('Local sign-in failed: '+JSON.stringify({state,logs:logs.slice(-8),errors}),{cause:error});
    });`);
const mobileMode = process.env.R151_BROWSER;
if (mobileMode) {
    assert(['late','scale','transport','coverage'].includes(mobileMode));
    if (process.env.R151_REAL_CLOCK==='1') {
        replace("    if (!operator) await page.clock.setFixedTime(new Date('2026-12-02T05:00:00Z'));", '');
    }
    if (process.env.R151_NARROW_ROUTE==='1') {
        replace("    if (!unproxied) await context.route('**/*', route=>{", `    if (!unproxied) await context.route(url=>url.href.startsWith(cdn) || url.href===xlsxUrl, route=>{`);
    }
    if (process.env.R151_LONG_POLL==='1') {
        replace("        const refs = new WeakSet(); export function getFirestore(app) { const db=sdk.getFirestore(app);\n"
            +"        if (!refs.has(db)) sdk.connectFirestoreEmulator(db,'127.0.0.1',${+firestoreAddress.split(':')[1]});\n"
            +"        refs.add(db); return db; }", `        const refs = new WeakMap();
        export function getFirestore(app) {
            if (refs.has(app)) return refs.get(app);
            const db=sdk.initializeFirestore(app,{experimentalForceLongPolling:true});
            sdk.connectFirestoreEmulator(db,'127.0.0.1',8180);
            refs.set(app,db);
            return db;
        }`);
    }
    replace('    const page = await context.newPage();', '    const page = await context.newPage();\n    await page.bringToFront();');
    replace('    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);', `
    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready).catch(async error=>{
        const state=await page.evaluate(()=>({actor:window.__verifiedAuthContextState?.uid,ready:window.__verifiedAuthContextState?.ready,
            size:Object.keys(window.__store?.profiles||{}).length,profileAuthority:window.getProfilesListenerMetrics?.().authorityFreshness}));
        throw Error('Profiles boot did not settle: '+JSON.stringify({state,errors,logs:logs.slice(-10)}),{cause:error});
    });`);
    replace('            metrics.snapshots++;', `            metrics.snapshots++;
            (window.__r151ListenerPaths ||= []).push({at:performance.now(),
                path:args[0]?.path || args[0]?._query?.path?.canonicalString?.() || 'unknown'});`);
    replace('        export function getDoc(...args) {', `        export async function getCountFromServer(ref) {
            const filters=ref._query?.filters || [];
            const period=filters.find(item=>item.field?.canonicalString?.()==='examPeriod')?.value?.stringValue;
            const expense=filters.some(item=>item.field?.canonicalString?.()==='type' && item.value?.stringValue==='Chi phí kỳ thi');
            const entry=period || expense ? {kind:'count',source:period?'exam-period':'exam-expense-month',period,started:performance.now()} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));
            const result=await sdk.getCountFromServer(ref);
            if (entry) Object.assign(entry,{count:result.data().count,finished:performance.now()});
            return result;
        }
        export function getDoc(...args) {`);
    replace('            const snap = await sdk.getDocsFromServer(ref);', `
            const filters=ref._query?.filters || [];
            const period=filters.find(item=>item.field?.canonicalString?.()==='examPeriod')?.value?.stringValue;
            const expense=filters.some(item=>item.field?.canonicalString?.()==='type' && item.value?.stringValue==='Chi phí kỳ thi');
            const entry=period || expense ? {kind:'query',source:period?'exam-period':'exam-expense-month',
                period,started:performance.now()} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (period) await window.__r151PauseQuarter?.(period);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));
            const raw = await sdk.getDocsFromServer(ref);
            const snap = entry && window.__r151ShapeSnapshot ? window.__r151ShapeSnapshot(entry,raw) : raw;
            if (entry) Object.assign(entry,{documents:snap.size,finished:performance.now(),
                serverDocuments:raw.size,
                confirmed:!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites,
                firstId:snap.docs[0]?.id,lastId:snap.docs.at(-1)?.id});`);
    replace('            metrics.pointCalls++;', `
            metrics.pointCalls++;
            const parts=ref.path.split('/');
            const entry=parts[0]==='clubs' && (parts.length===2 || parts.length===4 && parts[2]==='examObligations')
                ? {kind:'point',path:ref.path,started:performance.now()} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));`);
    replace('            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),',
        '            if (entry) entry.finished=performance.now();\n            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),');
}
const cases = mobileMode ? '../r151-exam/mobile-cases.mjs' : 'browser-cases.mjs';
harness += '\n' + fs.readFileSync(path.join(import.meta.dirname, cases), 'utf8');
const runner = path.join(path.dirname(source), '.r15-browser-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, harness, { flag:'wx' });
    const result = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'], { stdio:'inherit', env:{ ...process.env,
        R15_VARIANT:variant, R15_PREDECESSOR:predecessor || '', R15_RUNTIME_SHA:runtimeHash(process.cwd()), R15_TEST_DIR:import.meta.dirname } });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    fs.rmSync(runner, { force:true });
}
