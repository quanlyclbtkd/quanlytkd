import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { R13A5_RUNTIME_SHA256, R13A6_RUNTIME_SHA256, R13A7_RUNTIME_SHA256, verifyR13ACurrentCandidateTest } from '../r13a-current-test/r13a2c-candidate-authority.mjs';

const [variant, output, predecessor] = process.argv.slice(2);
assert(['baseline', 'candidate'].includes(variant) && output);
assert.equal(process.env.GCLOUD_PROJECT, 'demo-exam-usability-r13-browser');
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d{1,5}$/u);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^127\.0\.0\.1:\d{1,5}$/u);
const localFirestorePort = Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]);
const sourceRuntimeSHA = runtimeHash(process.cwd());
const hasPaymentReadiness = sourceRuntimeSHA === R13A7_RUNTIME_SHA256;
const hasQuarterCompleteness = hasPaymentReadiness || sourceRuntimeSHA === R13A6_RUNTIME_SHA256;
const hasCurrentCancellation = hasQuarterCompleteness || sourceRuntimeSHA === R13A5_RUNTIME_SHA256;
if (hasCurrentCancellation) verifyR13ACurrentCandidateTest(process.cwd(), import.meta.url);

const source = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const pinned = fs.readFileSync(source, 'utf8');
const testStart = pinned.indexOf('const devices = [];');
assert(testStart > 0);
let harness = pinned.slice(0, testStart);
function replace(before, after) {
    assert.equal(harness.split(before).length, 2, before);
    harness = harness.replace(before, after);
}
replace("async function serve(root) {\n    const dir = path.resolve(root, 'public');\n    const server = http.createServer((request,response)=>{",
    "async function serve(root, rootForRequest = () => root) {\n    const server = http.createServer((request,response)=>{\n"
    + "        const dir = path.resolve(rootForRequest(request), 'public');\n        response.setHeader('Cache-Control','no-store');");
replace('{ operator = false, unproxied = false } = {}', '{ operator = false, unproxied = false, predecessor = false } = {}');
replace('        if ([origin, authOrigin, firestoreOrigin].includes(url.origin)) return route.continue();',
    `        if (url.origin === origin && predecessor) return route.continue({ headers:{ ...route.request().headers(), 'x-demo-r14-tab':'yes' } });
        if ([origin, authOrigin, firestoreOrigin].includes(url.origin)) return route.continue();`);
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
    assert(['late','scale','transport','coverage','capacity'].includes(mobileMode));
    if (process.env.R13A7_PROOF === 'profiles-late') {
        replace('    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);',
            '    await page.waitForFunction(()=>window.__verifiedAuthContextState?.ready);');
    }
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
            sdk.connectFirestoreEmulator(db,'127.0.0.1',${localFirestorePort});
            refs.set(app,db);
            return db;
        }`);
    }
    replace('    const page = await context.newPage();', `    await context.addInitScript(() => {
        window.__r151ProfileTrace=[];
        window.__r151ProfileCallbacks=[];
        window.addEventListener('app:context-ready',()=>{window.__r151AuthReadyAt ??= performance.now();});
        let last='';
        const timer=setInterval(()=>{
            const metrics=window.getProfilesListenerMetrics?.();
            const stage = [window.__verifiedAuthContextState?.ready===true, metrics?.activeListenerMounted===true,
                metrics?.activeSnapshotCount || 0, Object.keys(window.__store?.profiles || {}).length,
                metrics?.fullAuthorityComplete===true,metrics?.authorityServerConfirmed===true,metrics?.activeQueryErrorCount || 0];
            if (JSON.stringify(stage)===last) return;
            last=JSON.stringify(stage);
            window.__r151ProfileTrace.push({at:performance.now(),authReady:stage[0],mounted:stage[1],
                snapshots:stage[2],profiles:stage[3],fullAuthorityComplete:stage[4],authorityServerConfirmed:stage[5],errors:stage[6]});
            if (stage[0] && stage[4] && stage[5]) clearInterval(timer);
        },50);
    });
    const page = await context.newPage();
    await page.bringToFront();`);
    if (process.env.R13A7_PROOF !== 'profiles-late') replace('    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);', `
    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready).catch(async error=>{
        const state=await page.evaluate(()=>({ready:window.__verifiedAuthContextState?.ready,
            size:Object.keys(window.__store?.profiles||{}).length,profileAuthority:window.getProfilesListenerMetrics?.().authorityFreshness,
            authReadyAt:window.__r151AuthReadyAt,profileCallbacks:window.__r151ProfileCallbacks,
            profileListenerStarts:window.__r151ListenerPaths?.filter(item=>item.path.endsWith('/profiles'))}));
        throw Error('Profiles boot did not settle: '+JSON.stringify({state,errors,logs:logs.slice(-10)}),{cause:error});
    });`);
    replace('            metrics.snapshots++;', `            metrics.snapshots++;
            (window.__r151ListenerPaths ||= []).push({at:performance.now(),
                path:args[0]?.path || args[0]?._query?.path?.canonicalString?.() || 'unknown'});`);
    replace('            return sdk.onSnapshot(...args);', `            const [ref,options,next,error]=args;
            if (ref?.path==='clubs/exam-ui/profiles' && typeof next==='function') {
                return sdk.onSnapshot(ref,options,snapshot=>{
                    window.__r151ProfileCallbacks?.push({at:performance.now(),size:snapshot.size,
                        fromCache:snapshot.metadata.fromCache,pending:snapshot.metadata.hasPendingWrites});
${process.env.R13A7_PROOF === 'profiles-late' ? `
                    if (!window.__a7ProfilesReleased) {
                        window.__a7ReleaseProfiles=()=>{
                            window.__a7ProfilesReleased=true;
                            next(snapshot);
                        };
                        return;
                    }
` : ''}
                    next(snapshot);
                },error);
            }
            return sdk.onSnapshot(...args);`);
    replace('        export function getDoc(...args) {', `        export async function getCountFromServer(ref) {
            const filters=ref._query?.filters || [];
            const period=filters.find(item=>item.field?.canonicalString?.()==='examPeriod')?.value?.stringValue;
            const expense=filters.some(item=>item.field?.canonicalString?.()==='type' && item.value?.stringValue==='Chi phí kỳ thi');
            const entry=period || expense ? {kind:'count',source:period?'exam-period':'exam-expense-month',period,started:performance.now()} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));
            if (entry) entry.sdkStarted=performance.now();
            const result=await sdk.getCountFromServer(ref);
            if (entry) Object.assign(entry,{count:result.data().count,finished:performance.now(),sdkFinished:performance.now()});
            return result;
        }
        export function getDoc(...args) {`);
    replace('            const snap = await sdk.getDocsFromServer(ref);', `
            const filters=ref._query?.filters || [];
            const period=filters.find(item=>item.field?.canonicalString?.()==='examPeriod')?.value?.stringValue;
            const expense=filters.some(item=>item.field?.canonicalString?.()==='type' && item.value?.stringValue==='Chi phí kỳ thi');
            const entry=period || expense ? {kind:'query',source:period?'exam-period':'exam-expense-month',
                period,started:performance.now(),cursor:ref._query?.startAt?.position?.[0]?.referenceValue?.split('/').at(-1) || null} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (period) await window.__r151PauseQuarter?.(period);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));
            if (entry) entry.sdkStarted=performance.now();
            const raw = await sdk.getDocsFromServer(ref);
            if (entry) entry.sdkFinished=performance.now();
            if (entry && window.__r151HoldPageResult) await window.__r151HoldPageResult(entry);
            const snap = entry && window.__r151ShapeSnapshot ? window.__r151ShapeSnapshot(entry,raw) : raw;
            if (entry) Object.assign(entry,{documents:snap.size,finished:performance.now(),
                serverDocuments:raw.size,
                confirmed:!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites,
                pending:snap.metadata.hasPendingWrites,cached:snap.metadata.fromCache,
                unique:new Set(snap.docs.map(doc=>doc.id)).size,
                firstId:snap.docs[0]?.id,lastId:snap.docs.at(-1)?.id});`);
    replace('            metrics.pointCalls++;', `
            metrics.pointCalls++;
            const parts=ref.path.split('/');
            const kind=parts[0]!=='clubs' ? null : parts.length===2 || parts.length===4 && parts[2]==='examObligations'
                ? 'point' : parts[3]==='exam_export_checkpoint_r15' ? 'checkpoint' : null;
            const entry=kind ? {kind,path:ref.path,started:performance.now()} : null;
            if (entry) (window.__r151Reads ||= []).push(entry);
            if (entry && window.__r151Delay) await new Promise(resolve=>setTimeout(resolve,window.__r151Delay));`);
    replace('            try { snap=await sdk.getDocFromServer(ref); }',
        '            if (entry) entry.sdkStarted=performance.now();\n            try { snap=await sdk.getDocFromServer(ref); }');
    replace('            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),',
        '            if (entry) Object.assign(entry,{sdkFinished:performance.now(),finished:performance.now(),documents:Number(snap.exists()),fromCache:snap.metadata.fromCache,pending:snap.metadata.hasPendingWrites});\n            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),');
}
if (process.env.R151_STOCK_HISTORY) {
    replace('            const result=await sdk.getCountFromServer(ref);', `            const result=await sdk.getCountFromServer(ref);
            if(ref.path?.endsWith('/inventory') || ref._query?.path?.canonicalString?.().endsWith('/inventory')) {
                (window.__stockCounts ||= []).push(result.data().count);
                if(window.__holdNextStockCount) {
                    window.__holdNextStockCount=false;
                    await new Promise(resolve=>{window.__releaseHeldStockCount=resolve;});
                    delete window.__releaseHeldStockCount;
                }
            }`);
}
const cases = process.env.R151_CANCEL_FULL ? 'browser-cases.mjs'
    : process.env.R151_CHECKPOINT_CASE ? '../r151-excel/checkpoint-browser.mjs'
    : process.env.R151_EXCEL_MULTI ? '../r151-excel/multi-quarter-browser.mjs'
    : process.env.R151_STOCK_HISTORY ? '../r151-stock/history-browser.mjs'
    : process.env.R151_SYNC_STATS ? '../r151-sync/stats-browser.mjs'
    : process.env.R151_COMPAT ? '../r151-compat/browser-cases.mjs'
    : mobileMode ? '../r151-exam/mobile-cases.mjs' : 'browser-cases.mjs';
if (process.env.R13A6_PROOF) {
    assert.equal(mobileMode,'coverage');
    assert(hasCurrentCancellation);
    assert.equal(process.env.R13A6_EXPECT_RED==='1',!hasQuarterCompleteness);
    replace('viewport:{width,height:900}', 'viewport:{width,height:844}');
    harness += '\n' + fs.readFileSync(new URL('../r13a6/browser-cases.mjs',import.meta.url),'utf8');
}
if (process.env.R13A7_PROOF || process.env.R13A7_SCALE) {
    assert.equal(sourceRuntimeSHA,process.env.R13A7_EXPECT_RED==='1' ? R13A6_RUNTIME_SHA256 : R13A7_RUNTIME_SHA256);
    assert.equal(mobileMode,process.env.R13A7_SCALE ? 'scale' : 'coverage');
    replace('viewport:{width,height:900}', 'viewport:{width,height:844}');
    harness += '\n' + fs.readFileSync(new URL('../r13a7/browser-cases.mjs',import.meta.url),'utf8');
}
harness += '\n' + fs.readFileSync(path.join(import.meta.dirname, cases), 'utf8');
const runner = path.join(path.dirname(source), '.r15-browser-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, harness, { flag:'wx' });
    const result = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'], { stdio:'inherit', env:{ ...process.env,
        R15_VARIANT:variant, R15_PREDECESSOR:predecessor || '',
        R15_PREDECESSOR_SHA:predecessor ? runtimeHash(predecessor) : '',
        R15_RUNTIME_SHA:sourceRuntimeSHA, R15_R13A5_CURRENT_LINEAGE:hasCurrentCancellation?'1':'0',
        R15_R13A6_QUARTER_PROOF:hasQuarterCompleteness?'1':'0',R15_R13A7_PAYMENT_PROOF:hasPaymentReadiness?'1':'0',
        R15_TEST_DIR:import.meta.dirname } });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    fs.rmSync(runner, { force:true });
}
