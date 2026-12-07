import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildImportGraph } from '../v11r2/import-graph.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';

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
let strictQuarterExport = false;
if (process.env.A9R18_R15_LOCAL_TRIAL === 'exact-loopback') {
    const {verifyR15Authority}=await import('../r15-cancellation/test-authority.mjs');
    const {manifest}=verifyR15Authority(process.cwd());
    if (['A9R18_R15_1_QUARTER_COMPLETENESS_TEST_ONLY','A9R18_R15_1_FINANCE_WITNESS_EXAM_DRAIN_TEST_ONLY','A9R18_R15_1_R14_COMPAT_EXAM_EXPORT_TEST_ONLY'].includes(manifest.id)) {
        assert.match(facade, /\?v=a9r18-r15-1-(?:exam-quarter-proof|collection-proof|collection-final|exam-stats-stability|finance-witness-exam-drain)-20261205$|\?v=a9r18-r15-1-r14-compat-exam-export-20261206$/u);
        strictQuarterExport = true;
    } else assert.match(facade, /\?v=a9r18-r15-(?:exam-cancellation|1-exam-mobile)-20261205$/u);
} else {
    assert.match(facade, /\?v=a9r18-r14-r8-2-report-closure-20261204$/u);
}
replace("assert(facadePath?.includes('a9r18-exam-history-r14-r4-20261203'), 'new facade URL fetched from the same HTTP origin');",
    `assert.equal(facadePath, ${JSON.stringify(facade)});`);
replace('        export async function getDocFromServer(ref) {', `        export async function getDocsFromServer(ref) {
            const events = window.__r81BusinessReads ||= [];
            const entry = { kind:'query', started:performance.now() };
            events.push(entry);
            try {
                const result=await sdk.getDocsFromServer(ref);
                Object.assign(entry,{documents:result.size,cache:result.metadata.fromCache,pending:result.metadata.hasPendingWrites});
                return result;
            }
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


replace("    await page.waitForFunction(()=>window.__store?._lastExamRenderReason==='exam-quarter-evidence');", `
    await page.waitForFunction(()=>window.__store?._lastExamRenderReason==='exam-quarter-evidence');
    if (mobile) {
        const focus=await page.evaluate(()=>{
            const menu=document.getElementById('mobileMenuSheet');
            const target=document.activeElement;
            return {width:innerWidth,viewport:visualViewport?.width,
                hiddenMenu:menu?.getAttribute('aria-hidden')==='true',
                focusInsideHiddenMenu:menu?.getAttribute('aria-hidden')==='true' && menu.contains(target),
                activeTarget:target?.id || target?.tagName || ''};
        });
        (proof.focus ||= []).push({...focus,status:focus.hiddenMenu && !focus.focusInsideHiddenMenu ? 'PASS':'FAIL'});
    }`);
replace("    await info.page.waitForFunction(profileId => document.querySelector('#examList [data-exam-profile-id=\"'+profileId+'\"]')", `
    const uiRecord={profileId:id,observedToastAt:new Date().toISOString()};
    const serverClaim=await getClaim(id);
    uiRecord.claimConfirmed=serverClaim.exists() && serverClaim.metadata.fromCache===false
        && serverClaim.metadata.hasPendingWrites===false;
    if (uiRecord.claimConfirmed) {
        const receipt=await sdk.getDocFromServer(txRef(serverClaim.data().receiptId));
        uiRecord.receiptConfirmed=receipt.exists() && !receipt.metadata.fromCache && !receipt.metadata.hasPendingWrites;
    }
    (proof.quickCollection ||= []).push(uiRecord);
    await info.page.waitForFunction(profileId => document.querySelector('#examList [data-exam-profile-id="'+profileId+'"]')`);
replace("    const found = (await getClaim(id)).data();",
    "    uiRecord.paidRenderAt=new Date().toISOString();\n    const found = (await getClaim(id)).data();");
const raceFixture = `    await configureBundle(mobile,'race');
    await Promise.all([row(desktop.page,'race').getByRole('button',{name:'Thu phí'}).click(),pay(mobile.page).click()]);`;
replace(raceFixture, `    await configureBundle(mobile,'race');
    const raceButtons = [row(desktop.page,'race').getByRole('button',{name:'Thu phí'}), pay(mobile.page)];
    proof.twoDevice={waitingStarted:new Date().toISOString(), ready:[], attempts:[]};
    await Promise.all(raceButtons.map(async (button,i)=>{
        const device=i===0 ? desktop : mobile;
        await device.page.bringToFront();
        await button.waitFor({state:'visible',timeout:30000});
        if (i===0) {
            await device.page.waitForFunction(()=>window.FinanceService?.getExamQuarterView()?.verifiedComplete===true,
                null,{timeout:30000,polling:100});
        } else {
            await device.page.waitForFunction(()=>window.__verifiedAuthContextState?.ready
                && document.getElementById('mi_name')?.value==='race',null,{timeout:30000,polling:100});
        }
        const details=await button.evaluate(node=>{
            const q=window.FinanceService.getExamQuarterView();
            window.__r823WriteEvents=[];
            return {browserMs:performance.now(),enabled:!node.disabled && node.getAttribute('aria-disabled')!=='true',
                verifiedComplete:q?.verifiedComplete===true,quarter:q?.period || null,state:q?.state,
                pointReads:(window.__examServerReads || []).slice(-12),queryReads:(window.__r81BusinessReads || []).slice(-12)};
        });
        proof.twoDevice.ready[i]={...details,at:new Date().toISOString(),surface:i===0?'Exam':'Thu gộp'};
        assert.equal(details.enabled,true);
    }));
    proof.twoDevice.started=new Date().toISOString();
    await Promise.all(raceButtons.map(button=>button.click({timeout:30000})));
`);
replace("    assert.equal(raceReads,2);", `    proof.twoDevice.settled=new Date().toISOString();
    proof.twoDevice.attempts=await Promise.all([desktop,mobile].map(device=>device.page.evaluate(()=>({
        acks:window.__r823WriteEvents,
        reads:(window.__examServerReads || []).slice(-12),
        verified:window.FinanceService?.getExamQuarterView()?.verifiedComplete
    }))));
    assert.equal(raceReads,2);`);
replace("    report('Concurrent Exam and Thu gộp across two devices create one fee and one claim',{clients:2});",
    `    proof.twoDevice.receipts=paid.size;
    proof.twoDevice.claims=1;
    proof.twoDevice.afterServerRead=new Date().toISOString();
    report('Concurrent Exam and Thu gộp across two devices create one fee and one claim',{clients:2});`);
replace("        export function runTransaction(db, callback, options) {", `        export function writeBatch(db) {
            const batch=sdk.writeBatch(db), commit=batch.commit.bind(batch);
            batch.commit=async()=>{
                const entry={started:performance.now()};
                window.__r823WriteEvents?.push(entry);
                try { const result=await commit(); entry.ack=true; return result; }
                catch(error) { entry.ack=false; entry.error=error.code || String(error); throw error; }
                finally { entry.finished=performance.now(); }
            };
            return batch;
        }
        export function runTransaction(db, callback, options) {`);
replace("            const trace = ref.path==='clubs/exam-ui' || ref.path==='clubs/exam-ui/examObligations/2026-Q4';",
    "            const trace = ref.path==='clubs/exam-ui' || ref.path.startsWith('clubs/exam-ui/examObligations/2026-Q4');");
replace("cache:snap.metadata.fromCache, pending:snap.metadata.hasPendingWrites});",
    "cache:snap.metadata.fromCache, pending:snap.metadata.hasPendingWrites, timestampMs:performance.now()});");
replace("    assert.deepEqual(devices.flatMap(d=>d.errors),[]);", `
    const stockKey='Võ phục|||190_balance';
    const stockDescription='Fixture thu kho hai thiết bị';
    const statsRef=sdk.doc(operatorDb,'clubs',club,'settings','inventory_stats');
    await env.withSecurityRulesDisabled(async ctx=>{
        await sdk.setDoc(sdk.doc(ctx.firestore(),'clubs',club,'settings','inventory_stats'),{[stockKey]:1},{merge:true});
    });
    const stockStart=new Date().toISOString();
    const stockAttempts=await Promise.all([desktop,mobile].map(device=>device.page.evaluate(async desc=>{
        try {
            const started=performance.now();
            const id=await window.InventoryService.addItem({category:'Võ phục',size:'190',type:'Xuất bán',
                qty:1,amount:100,unpaid:false,desc,date:'2026-12-02'});
            return {id,ack:true,elapsedMs:performance.now()-started};
        } catch(error) {
            const errors=[];
            for (let item=error; item; item=item.cause) errors.push(item.code || item.message);
            return {ack:false,errors};
        }
    },stockDescription)));
    const resultingStock=(await sdk.getDocFromServer(statsRef)).data()[stockKey];
    const postings=await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'inventory'),
        sdk.where('desc','==',stockDescription)));
    proof.twoDeviceInventory={status:'FAIL',stockStart,stockAttempts,resultingStock,postings:postings.size};
    assert.equal(stockAttempts.filter(row=>row.ack).length,1);
    assert(stockAttempts.find(row=>!row.ack).errors.includes('INVENTORY_INSUFFICIENT_STOCK'));
    assert.equal(resultingStock,0);
    assert.equal(postings.size,1);
    proof.twoDeviceInventory.status='PASS';
    assert.deepEqual(devices.flatMap(d=>d.errors),[]);
`);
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

if (mode==='business') {
    body += '\n' + fs.readFileSync(path.join(import.meta.dirname,'profile-identity-browser.js'),'utf8');
    replace("    const [download] = await Promise.all([mobile.page.waitForEvent('download'),exportPaid(mobile.page).click()]);", `
    await mobile.page.bringToFront();
    await mobile.page.waitForFunction(()=>window.FinanceService?.getExamQuarterView()?.verifiedComplete===true);
    const [download] = await Promise.all([mobile.page.waitForEvent('download'),mobile.page.evaluate(()=>window.exportExamPaidList())]);`);
    replace("    proof.serverEvidence = await desktop.page.evaluate", `
    if (process.env.R824_PROFILE_ACCEPTANCE === '1') proof.profileIdentity=await verifyProfileIdentityInUI(desktop);
    proof.runtimeSHA256=process.env.R824_RUNTIME_SHA256;
    proof.serverEvidence = await desktop.page.evaluate`);
    if (strictQuarterExport) {
        replace('R3 partial Excel shows the verified subset with explicit incomplete coverage',
            'Historical quarter keeps verified rows visible and blocks an incomplete registration workbook');
        replace(String.raw`        const [download]=await Promise.all([desktop.page.waitForEvent('download'),exportPaid(desktop.page).click()]);
        const book=readXlsx.read(fs.readFileSync(await download.path()),{type:'buffer'});
        assert.equal(download.suggestedFilename(),'DS_DangKyThi_2026-Q3.xlsx');
        const rows=readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1,defval:''});
        assert.match(rows[2][0],/Phần đã xác minh/u);
        const paid=rows.filter(r=>Number.isInteger(r[0]));
        assert.deepEqual(paid.map(r=>r[1]),[named.history]);
        assert.match(rows[2][0],/250\.000 ₫/u);`, `        assert(await exportPaid(desktop.page).isDisabled());
        assert.equal(await desktop.page.evaluate(()=>window.FinanceService.getExamQuarterView().ledger.byProfile.history.amount),250000);
        let downloads=0;
        const observe=()=>downloads++;
        desktop.page.on('download',observe);
        await desktop.page.evaluate(()=>window.exportExamPaidList());
        desktop.page.off('download',observe);
        assert.equal(downloads,0);
        const blockedStatus = await desktop.page.evaluate(()=>({
            view:window.FinanceService.getExamQuarterView().state,
            notice:document.getElementById('examQuarterEvidenceStatus')?.textContent || '',
            toast:window.__examTestToasts.at(-1) || '',
        }));
        assert.equal(blockedStatus.view,'PARTIAL');
        assert.match(blockedStatus.notice+' '+blockedStatus.toast,/Chưa tải đủ chứng từ quý|chứng từ cần đối soát/u);`);
    }
}
const runner = path.join(path.dirname(original), `.r823-browser-${randomUUID()}.mjs`);
try {
    fs.writeFileSync(runner, body, { flag: 'wx' });
    const executed = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'], {
        stdio: 'inherit', env: { ...process.env, R14_R4_BROWSER_OPERATIONS: '1', R824_RUNTIME_SHA256: runtimeHash(process.cwd()), R81_BROWSER_ALLOCATION: mode === 'allocation' ? '1' : '' },
    });
    if (executed.error) throw executed.error;
    process.exitCode = executed.status ?? 1;
} finally {
    fs.rmSync(runner, { force: true });
}
