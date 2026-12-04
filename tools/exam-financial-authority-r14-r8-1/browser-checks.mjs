import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildImportGraph } from '../v11r2/import-graph.mjs';

const [output, mode] = process.argv.slice(2);
assert(output && ['business', 'allocation'].includes(mode) && process.env.R14_R4_CACHE_PREDECESSOR);
assert(['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST'].every(key => /^127\.0\.0\.1:\d+$/u.test(process.env[key] || '')));
const original = 'tools/exam-financial-schema-r14/browser-r2.mjs';
let body = fs.readFileSync(original, 'utf8');
assert.equal(createHash('sha256').update(body).digest('hex'), '9a6a19351b91b103afd17267121bc80bfb4a4f43a7479c35c19b4276ae8171e6');
const replace = (before, after) => {
    assert.equal(body.split(before).length, 2, before);
    body = body.replace(before, after);
};
const graph = buildImportGraph(process.cwd());
const scopePath = (from, to) => {
    const edge = graph.edges.find(edge => edge.from === from && edge.to === to);
    assert(edge, `${from} → ${to}`);
    const url = new URL(edge.url, 'http://127.0.0.1/' + from);
    return url.pathname + url.search;
};
const facade = scopePath('js/main.js', 'js/modules/reports/reportExportFacade.js');
assert.match(facade, /\?v=a9r18-exam-allocation-r14-r8-1-20261204$/u);
replace("assert(facadePath?.includes('a9r18-exam-history-r14-r4-20261203'), 'new facade URL fetched from the same HTTP origin');",
    `assert.equal(facadePath, ${JSON.stringify(facade)});`);
replace('        export async function getDocFromServer(ref) {', `        export async function getDocsFromServer(ref) {
            const events = window.__r81BusinessReads ||= [];
            const entry = { kind:'query', started:performance.now() };
            events.push(entry);
            try { return await sdk.getDocsFromServer(ref); }
            catch (error) { entry.error = error.code || String(error); throw error; }
            finally { entry.finished = performance.now(); }
        }
        export async function getDocFromServer(ref) {`);
replace('    process.exitCode=1;\n} finally {\n    fs.writeFileSync(output', `    if (devices[1]) proof.waitDiagnostics = await Promise.all(devices.slice(0,2).map(device => device.page.evaluate(() => ({
        visibility: document.visibilityState,
        pointReads: (window.__examServerReads || []).slice(-12),
        queries: (window.__r81BusinessReads || []).slice(-16),
        phase: window.FinanceService?.getExamQuarterView()?.state,
    })).catch(() => null)));
    process.exitCode=1;
} finally {
    fs.writeFileSync(output`);

if (mode === 'allocation') {
    replace("batch.set(sdk.doc(db,'clubs',club,'settings','main_config'),{branchCount:2});", `batch.set(sdk.doc(db,'clubs',club,'settings','main_config'),
            { branchCount:2, canonicalTransactionReadMonths:['2026-11','2026-12'] });`);
    const renderer = scopePath('js/ui/render.js', 'js/ui/render/computation/financeRenderer.js');
    replace("if (process.env.R14_R4_CACHE_ONLY === '1') {", `if (process.env.R81_BROWSER_ALLOCATION === '1') {
        const desktop = await enter(origin, second, 1280);
        devices.push(desktop);
        const page = desktop.page;
        await page.waitForFunction(() => window.getCanonicalTransactionReadMode?.('exam-ui','2026-11') === 'canonical');
        const savedId = await page.evaluate(() => window.FinanceService.addTransaction({ type:'Học phí', amount:50000,
            date:'2026-12-01', txMonth:'2026-12', paymentMonth:'2026-11', branch:'CS1', description:'R81 synthetic scalar' }));
        const recorded = (await sdk.getDocFromServer(txRef(savedId))).data();
        assert.equal(recorded.amount,50000);
        assert.equal(recorded.financialSchemaR14,'typed-payment-parts-v2');
        assert.equal(Object.hasOwn(recorded,'packageMonths'),false);
        const views = await page.evaluate(async ({ savedId, renderer }) => {
            const finance = await import(renderer);
            const filter = document.getElementById('filterMonth');
            const original = filter.value;
            const output = [];
            try {
                for (const month of ['2026-11','2026-12']) {
                    const evidence = await window.FinanceService.getCompleteMonthEvidence({ month, reason:'native-browser-r81' });
                    const matching = evidence.rows.filter(row => row.id === savedId);
                    filter.value = month;
                    finance.invalidateFinanceRender();
                    finance.computeAndCacheFinance(matching,{curTabId:'dashboard'});
                    const summary = finance.getFinanceSummary();
                    output.push({ month, complete:evidence.serverComplete, matching:matching.length,
                        tuition:summary.incTuition, branch:summary.bStats.CS1.income });
                }
            } finally { filter.value = original; finance.invalidateFinanceRender(); }
            return output;
        }, { savedId, renderer:${JSON.stringify(renderer)} });
        assert.deepEqual(views,[{month:'2026-11',complete:true,matching:1,tuition:50000,branch:50000},
            {month:'2026-12',complete:true,matching:1,tuition:0,branch:0}]);
        async function summaryExcel(kind, value) {
            await page.evaluate(() => window.openExcelExportModal());
            await page.locator('#excel_year').fill('2026');
            await page.locator('#excel_periodType').selectOption(kind);
            await page.evaluate(() => window.updateExcelPeriodOptions());
            await page.locator('#excel_periodValue').selectOption(value);
            const [download] = await Promise.all([
                page.waitForEvent('download'), page.evaluate(() => window.executeExcelExport()),
            ]);
            const workbook = readXlsx.read(fs.readFileSync(await download.path()),{type:'buffer'});
            const summary = readXlsx.utils.sheet_to_json(workbook.Sheets['1. Tong Quan'], {header:1});
            return { period:kind, tuition:summary.find(row => row[0] === 'THU HỌC PHÍ')[2], sheets:workbook.SheetNames.length };
        }
        const excel = [await summaryExcel('month','12'), await summaryExcel('quarter','4')];
        assert.deepEqual(excel.map(row => row.tuition), [0,50000]);
        proof.allocation = { status:'PASS', views, excel, persistedAmount:recorded.amount };
    } else if (process.env.R14_R4_CACHE_ONLY === '1') {`);
}

const runner = path.join(path.dirname(original), `.r81-browser-${randomUUID()}.mjs`);
try {
    fs.writeFileSync(runner, body, { flag: 'wx' });
    const executed = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'], {
        stdio: 'inherit', env: { ...process.env, R14_R4_BROWSER_OPERATIONS: '1', R81_BROWSER_ALLOCATION: mode === 'allocation' ? '1' : '' },
    });
    if (executed.error) throw executed.error;
    process.exitCode = executed.status ?? 1;
} finally {
    fs.rmSync(runner, { force: true });
}
