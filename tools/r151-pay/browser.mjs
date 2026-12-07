import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [output] = process.argv.slice(2);
assert(output);
const publicationVariant = process.env.R151_PAY_PUBLICATION;
assert(!publicationVariant || ['red','green'].includes(publicationVariant));
const listenerVariant = process.env.R151_PAY_LISTENER;
assert(!listenerVariant || ['red','green'].includes(listenerVariant));
const firstServerFixture = process.env.R151_DEBT_FIRST_MODE || (process.env.R151_DEBT_FIRST_PENDING === '1' ? 'brief' : '');
assert(!firstServerFixture || process.env.R151_SYNC_DEBT === '1');
assert(['','brief','late','retry','error','red'].includes(firstServerFixture));
assert.equal(process.env.GCLOUD_PROJECT, 'demo-exam-usability-r13-browser');
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d{1,5}$/u);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^127\.0\.0\.1:\d{1,5}$/u);
const firestorePort = Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]);
const base = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const text = fs.readFileSync(base, 'utf8');
const start = text.indexOf('const devices = [];');
assert(start > 0);
let harness = text.slice(0, start);
function replace(before, after) {
    assert.equal(harness.split(before).length, 2, before);
    harness = harness.replace(before, after);
}
replace("    if (!unproxied) await context.route('**/*', route=>{",
    "    if (!unproxied) await context.route(url=>url.href.startsWith(cdn) || url.href===xlsxUrl, route=>{");
replace("    const page = await context.newPage();", "    const page = await context.newPage();\n    await page.bringToFront();");
if (process.env.R151_PAY_NATIVE !== '1') replace('        const refs = new WeakSet(); export function getFirestore(app) { const db=sdk.getFirestore(app);\n'
    + "        if (!refs.has(db)) sdk.connectFirestoreEmulator(db,'127.0.0.1',${+firestoreAddress.split(':')[1]});\n"
    + '        refs.add(db); return db; }',
    "        const refs = new WeakMap(); export function getFirestore(app) {\n"
    + '            if (refs.has(app)) return refs.get(app);\n'
    + '            const db=sdk.initializeFirestore(app,{experimentalForceLongPolling:true});\n'
    + "            sdk.connectFirestoreEmulator(db,'127.0.0.1'," + firestorePort + "); refs.set(app,db); return db;\n"
    + '        }');
replace('        export async function getDocFromServer(ref) {',
    fs.readFileSync(path.join(import.meta.dirname, 'sdk-probe.txt'), 'utf8') + '\n        export async function getDocFromServer(ref) {');
replace("            const trace = ref.path==='clubs/exam-ui' || ref.path==='clubs/exam-ui/examObligations/2026-Q4';",
    "            const trace = ref.path==='clubs/exam-ui' || ref.path==='clubs/exam-ui/examObligations/2026-Q4';\n"
    + "            const kind=ref.path.endsWith('/main_config') ? 'settings' : ref.path.includes('/transactions/') ? 'receipt-confirmation' : trace ? 'exam-authority' : ref.path.includes('/participants/') ? 'claim' : null;\n"
    + "            if (kind && window.__payProbe) window.__payProbe.reads.push({kind});");
replace('            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),',
    "            if (ref.path==='clubs/exam-ui' && window.__payProbe) window.__payProbe.reads.push({kind:'fence',state:snap.data()?.examHistoryFenceR14?.state || '',pending:snap.metadata.hasPendingWrites});\n"
    + '            if (trace) (window.__examServerReads ||= []).push({path:ref.path, exists:snap.exists(),');
replace('            return sdk.runTransaction(db, tx => {', '            let receiptWrites = [];\n'
    + '            return sdk.runTransaction(db, tx => {\n'
    + '                receiptWrites = []; const set = tx.set.bind(tx);\n'
    + '                tx.set = (ref, ...values) => { recordReceiptWrite(ref, receiptWrites); recordPublicationWrite(ref, values[0], "transaction"); return set(ref, ...values); };');
replace('                    const snap = await get(ref);', `                    const probe = window.__payProbe;
                    if (probe?.pauseNextStatsRead && ref.path.includes('/stats/')) {
                        probe.pauseNextStatsRead = false;
                        await new Promise(resolve => { window.__releaseOldPublicationRead = resolve; });
                    }
                    const snap = await get(ref);`);
replace('            }, options);', '            }, options).then(result => { acknowledgeReceiptWrites(receiptWrites); return result; });');
if (listenerVariant || publicationVariant || process.env.R151_SYNC_DEBT) {
    replace('    const page = await context.newPage();',
        `    await context.addInitScript(mode => {
        const probe=window.__payProbe={reads:[], writes:[], listeners:0, firstProfileMode:mode,
            holdFirstProfileServer:['brief','late','retry','red'].includes(mode)};
        window.addEventListener('app:context-ready',()=>{probe.authReadyAt ??= performance.now();});
    }, ${JSON.stringify(firstServerFixture)});\n`
        + '    const page = await context.newPage();');
}
if (process.env.R151_SYNC_DEBT) {
    replace('    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready);',
        `    await page.waitForFunction(()=>window.__store?.profiles?.quick && window.__verifiedAuthContextState?.ready, null, {timeout:40000})
        .catch(async error=>{
            const last = await page.evaluate(()=>({ready:window.__verifiedAuthContextState?.ready,
                phase:window.getProfilesListenerMetrics?.()?.authorityFreshness, trace:window.__payProbe?.profileSnapshots}));
            throw Error('Khởi động fixture Báo nợ: '+JSON.stringify(last)+' '+logs.slice(-5).join(' / '),{cause:error});
        });`);
    if (firstServerFixture) {
        replace("    await page.locator('#mainApp').waitFor({ state:'visible' });",
            "    await page.locator('#mainApp').waitFor({ state:'visible' });\n"
            + `    await verifyFirstProfilesAtEntry(page, ${JSON.stringify(firstServerFixture)});`);
        harness += '\n' + fs.readFileSync(path.join(import.meta.dirname,'../r151-sync/first-profile-entry.mjs'),'utf8');
    }
    replace('        function financialSource(ref) {', `        export function getDoc(...args) {
            (window.__payProbe?.reads || []).push({kind:'sdk-point'});
            return sdk.getDoc(...args);
        }
        export function getDocs(...args) {
            const ref=args[0];
            const entry={kind:'sdk-query',path:ref?.path || ref?._query?.path?.canonicalString(),
                limit:ref?._query?.limit ?? null,at:performance.now()};
            (window.__payProbe?.reads || []).push(entry);
            return sdk.getDocs(...args).then(snap=>{entry.rows=snap.size;return snap;});
        }
        function financialSource(ref) {`);
}
const cases = process.env.R151_SYNC_DEBT ? '../r151-sync/debt-browser.mjs'
    : publicationVariant ? 'publication-cases.mjs' : listenerVariant ? 'listener-cases.mjs' : 'browser-cases.mjs';
harness += '\n' + fs.readFileSync(path.join(import.meta.dirname, cases), 'utf8');
const runner = path.join(path.dirname(base), '.r151-pay-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, harness, {flag:'wx'});
    const run = spawnSync(process.execPath, [
        runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js',
    ], {stdio:'inherit', env:{...process.env, R151_PAY_RUNTIME:runtimeHash(process.cwd())}});
    if (run.error) throw run.error;
    process.exitCode = run.status ?? 1;
} finally {
    fs.rmSync(runner, {force:true});
}
