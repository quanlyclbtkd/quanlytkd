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
harness += '\n' + fs.readFileSync(path.join(import.meta.dirname, 'browser-cases.mjs'), 'utf8');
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
