import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [variant, output, scenario = 'reports'] = process.argv.slice(2);
assert(['baseline', 'audit', 'candidate'].includes(variant) && output && ['reports','benchmark','scope'].includes(scenario));
const base = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const original = fs.readFileSync(base, 'utf8');
assert.equal(createHash('sha256').update(original).digest('hex'),
    '9a6a19351b91b103afd17267121bc80bfb4a4f43a7479c35c19b4276ae8171e6');
let harness = original.slice(0, original.indexOf('async function openExam('));
harness = harness.replace('        export async function getDocFromServer(ref) {', `        const log = (method, docs, error, started, ref) => {
            (window.__reportSdkReads ||= []).push({method, size:docs?.size ?? null, started, ended:performance.now(),
                path:ref?.path || ref?._query?.path?.canonicalString?.() || null,
                ids:window.__r82BenchmarkIds ? docs?.docs?.map(doc => doc.id) : undefined, cache:docs?.metadata?.fromCache ?? null, pending:docs?.metadata?.hasPendingWrites ?? null,
                error:error?.code ?? null});
        };
        export async function getDoc(ref) {
            const started=performance.now();
            try { const snap = await sdk.getDoc(ref); log('getDoc', snap,null,started,ref); return snap; }
            catch (error) { log('getDoc', null,error,started,ref); throw error; }
        }
        export function onSnapshot(ref, ...args) {
            log('onSnapshot', null);
            const i = args.findIndex(arg => typeof arg === 'function');
            if (i >= 0) {
                const next = args[i];
                args[i] = snap => { log('snapshot', snap); return next(snap); };
            }
            return sdk.onSnapshot(ref, ...args);
        }
        export async function getDocs(ref) {
            const started=performance.now();
            try { const snap = await sdk.getDocs(ref); log('getDocs', snap,null,started,ref); return snap; }
            catch (error) { log('getDocs', null,error,started,ref); throw error; }
        }
        export async function getDocsFromServer(ref) {
            const started=performance.now();
            try { const snap = await sdk.getDocsFromServer(ref); log('getDocsFromServer', snap,null,started,ref); return snap; }
            catch (error) { log('getDocsFromServer', null,error,started,ref); throw error; }
        }
        export async function getCountFromServer(ref) {
            const started=performance.now();
            try { const result=await sdk.getCountFromServer(ref); log('getCountFromServer',{size:result.data().count},null,started,ref); return result; }
            catch (error) { log('getCountFromServer',null,error,started,ref); throw error; }
        }
        export async function getDocFromServer(ref) { const measurementStart=performance.now();`);
harness = harness.replace('            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),',
    "            log('getDocFromServer',snap,null,measurementStart,ref);\n            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),");
harness = harness.replace("        if (url.href === xlsxUrl)", `        if (url.href === 'https://cdn.jsdelivr.net/npm/chart.js' && process.env.R82_CHART_JS_PATH) {
            return route.fulfill({ contentType:'application/javascript', path: process.env.R82_CHART_JS_PATH });
        }
        if (url.href === xlsxUrl)`);
if (scenario === 'scope') {
    harness = harness.replace("{ operator = false, unproxied = false } = {}", "{ operator = false, unproxied = false, coach = false } = {}");
    harness = harness.replace("await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);",
        "await page.waitForFunction(coach => window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready && window.userRole === (coach ? 'coach' : 'admin'),coach);");
}
if (scenario === 'benchmark') {
    harness = harness.replace('const mobile = width < 600;', 'const mobile = width < 600; const timing = { bootStart:performance.now() };');
    harness = harness.replace('    await page.goto(origin);', `    const cdp = await context.newCDPSession(page);
    if (mobile) await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await cdp.send('Performance.enable');
    const browserMetrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics
        .filter(item=>['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'].includes(item.name))
        .map(item=>[item.name,item.value]));
    const assets=[];
    page.on('response', response=>{
        const address=new URL(response.url());
        const filename=path.resolve('public',address.pathname==='/' ? 'index.html' : '.'+address.pathname);
        if (address.origin===origin && response.status()===200 && filename.startsWith(path.resolve('public')+path.sep)
            && fs.existsSync(filename)) assets.push({url:address.pathname,bytes:fs.statSync(filename).size});
        else if (address.href==='https://cdn.jsdelivr.net/npm/chart.js' && process.env.R82_CHART_JS_PATH)
            assets.push({url:'Chart.js',bytes:fs.statSync(process.env.R82_CHART_JS_PATH).size});
    });
    const assetTotals=async()=>({requests:assets.length,decoded:assets.reduce((sum,item)=>sum+item.bytes,0),
        distinct: new Set(assets.map(item=>item.url)).size});
    await page.goto(origin);`);
    harness = harness.replace("    await page.locator('#emailInput').fill(user.email);",
        "    timing.bootMs=performance.now()-timing.bootStart; await page.locator('#emailInput').fill(user.email);");
    harness = harness.replace("    await page.locator('#btnLogin').click();",
        "    timing.loginStart=performance.now(); await page.locator('#btnLogin').click();");
    harness = harness.replace("    // Capture the post-commit", "    timing.loginMs=performance.now()-timing.loginStart;\n    // Capture the post-commit");
    harness = harness.replaceAll('mobile, prompts, errors, logs }','mobile, prompts, errors, logs, timing, browserMetrics, assetTotals }');
}
const caseFile = scenario === 'scope' ? '../r824-report-closure/scope-browser-cases.js' :
    scenario === 'benchmark' ? 'benchmark-browser-cases.mjs' : 'report-browser-cases.mjs';
harness += '\n' + fs.readFileSync(path.join(import.meta.dirname, caseFile), 'utf8');
const runner = path.join(path.dirname(base), '.r82-report-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, harness, { flag: 'wx' });
    const result = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'], {
        stdio: 'inherit', env: { ...process.env, R82_REPORT_VARIANT: variant, R824_RUNTIME_SHA256: runtimeHash(process.cwd()) },
    });
    process.exitCode = result.status ?? 1;
} finally {
    fs.rmSync(runner, { force: true });
}
