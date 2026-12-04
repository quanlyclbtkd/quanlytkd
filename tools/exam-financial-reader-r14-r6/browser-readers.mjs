import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildImportGraph} from '../v11r2/import-graph.mjs';

const chain = path.resolve(process.argv[2] || '.missing');
const output = process.argv[3];
assert(output && ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']
    .every(key=>/^127\.0\.0\.1:\d+$/u.test(process.env[key] || '')), 'Synthetic loopback only');
function source(file, sha) {
    const bytes = fs.readFileSync(path.join(chain,'qa',file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha);
    return bytes.toString('utf8');
}
function replace(text,before,after) {
    assert.equal(text.split(before).length,2,before);
    return text.replace(before,after);
}
const cacheOnlyClub = 'demo-stats-only-review';
let controls = source('reader-controls.mjs','c3543d200fa60acf9fa834fb9ff8c8870d628d0af0b867b3f53c0fd1e7d147a6');
controls = replace(controls, '        const flags = result.rows.filter(row=>row.id === physicalId);', `
        if (result.serverComplete || result.rows.length || result.code!=='finance/report-reconciliation-required') {
            throw new Error('Incomplete monthly evidence must withhold official rows');
        }
        const preview=await finance.getTransactionsForMonthInclusive({monthStr:month,pageSize:50});
        const flags=preview._mergedItems.filter(row=>row.id===physicalId);`);
controls = replace(controls, "        const valid = result.rows.find(row=>row.id==='ordinary-anchor');",
    "        const valid = preview._mergedItems.find(row=>row.id==='ordinary-anchor');");
controls = replace(controls, 'const priorCachedRevenue = 45000;', `const priorCachedRevenue = 45000;
const statsOnlyClub = '${cacheOnlyClub}';`);
controls = replace(controls, "        await sdk.setDoc(sdk.doc(db,'clubs',flaggedClub),{", `
        await sdk.setDoc(sdk.doc(db,'clubs',statsOnlyClub),{
            clubName:'Synthetic monthly stats review',accountStatus:'active',expiryDate:'2030-12-31',
            cachedActiveCount:4,cachedProfileCount:5,
        });
        await sdk.setDoc(sdk.doc(db,'clubs',statsOnlyClub,'stats','2026_12'),{
            income:{total:99000},activeCount:4,cacheCoverage:{
                month,financeComplete:false,integrityReview:{revision:'fixture-review-monthly',witness:'fixture'},
            },
        });
        await sdk.setDoc(sdk.doc(db,'clubs',flaggedClub),{`);
controls = replace(controls, "    const owner = await register('admin@tstquynhon.com');", `
    const db = args.operatorDb;
    const root = await sdk.getDocFromServer(sdk.doc(db,'clubs',club));
    const stats = await sdk.getDocFromServer(sdk.doc(db,'clubs',club,'stats','2026_12'));
    assert.equal(root.data().cacheCoverage.financeComplete,false);
    assert.equal(root.data().cacheCoverage.financeState,'FINANCIAL_REVIEW_REQUIRED');
    assert.deepEqual(root.data().cacheCoverage,stats.data().cacheCoverage);
    assert.equal(root.data().cachedMonthlyRevenue[month],priorCachedRevenue);
    const owner = await register('admin@tstquynhon.com');`);
controls = replace(controls, 'async function checkSuperAdmin({ page, env, sdk, club, register, enter, origin }) {',
    'async function checkSuperAdmin(args) { const { page, env, sdk, club, register, enter, origin } = args;');
controls = replace(controls, "        assert.equal(summary.flaggedRevenue,null);", `
        assert.equal(summary.flaggedRevenue,null);
        assert.equal(summary.cachedRevenueAfterKnownIssue,null);
        const render = await account.page.evaluate(({club,statsOnlyClub})=>{
            const rows=window._saClubData.clubDataList;
            const root=rows.find(row=>row.cid===club);
            const stats=rows.find(row=>row.cid===statsOnlyClub);
            return { rootMembers:root.activeCount, monthlyStatsRead:!!stats.monthStats,
                monthlyStatsReview:stats.financeReviewRequired, monthlyRevenue:stats.revenueTotal,
                visibleStatus:document.body.innerText.includes('Cần đối soát') };
        },{club,statsOnlyClub});
        assert(render.rootMembers>0);
        assert(render.monthlyStatsRead && render.monthlyStatsReview);
        assert.equal(render.monthlyRevenue,null);
        assert.equal(render.visibleStatus,true);
        summary.rootAndMonthlyAuthority={root:root.data().cacheCoverage.financeState,monthly:stats.data().cacheCoverage.financeState};
        summary.render=render;`);
const codec = buildImportGraph(process.cwd()).edges.find(edge=>edge.from==='index.html' && edge.to==='js/core/examFinancialDocument.js');
assert(codec);
controls = replace(controls, './js/core/examFinancialDocument.js?v=a9r18-exam-financial-authority-r14-r3-20261203',codec.url);
controls = replace(controls, '    return { accounting, tax, superAdmin, legacyBreakdown };', `
    assert.equal(legacyBreakdown.outcome,'RETURNED');
    assert.equal(legacyBreakdown.parts,0);
    assert.equal(legacyBreakdown.diagnostic,'INVALID_LEGACY_COMPONENT');
    assert.match(tax.actualAlert,/đối soát/u);
    const {env,sdk,club}=args;
    const legacyQuarterId='legacy-invalid-current-quarter';
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), batch=sdk.writeBatch(db);
        batch.delete(sdk.doc(db,'clubs',club,'transactions',physicalId));
        batch.set(sdk.doc(db,'clubs',club,'transactions',legacyQuarterId),{
            type:'Thu gộp',amount:42000,date:'2026-12-09',txMonth:month,
            examPeriod:'2026-Q4',profileId:'demo-r6-fresh-profile',branch:'CS1',components:[null],
        });
        batch.set(sdk.doc(db,'clubs',club,'profiles','demo-r6-fresh-profile'),{
            displayName:'Synthetic R6 profile', status:'active', branch:'CS1', belt:'Đai vàng - Cấp 7',
        });
        await batch.commit();
    });
    await page.waitForFunction(id=>window.__store?.transactionCoverage?.financialIntegrityIssues?.some(issue=>issue.id===id),legacyQuarterId);
    const decision=await page.evaluate(async()=>{
        await window.FinanceService.loadExamQuarterEvidence({refresh:true,afterPending:true});
        const result=await window.FinanceService.resolveExamPaymentForWrite({studentName:'demo-r6-fresh-profile',amount:250000});
        return { status:result.status, code:result.code, quarter:window.FinanceService.getExamQuarterView().state };
    });
    assert.equal(decision.status,'REVIEW_REQUIRED');
    assert.equal(decision.quarter,'PARTIAL');
    return { accounting, tax, superAdmin, legacyBreakdown, legacyQuarter:decision };`);
const folder = path.dirname(new URL(import.meta.url).pathname);
const suffix = randomUUID();
const helper = path.join(folder,'.r6-reader-controls-'+suffix+'.mjs');
const runner = path.join(folder,'.r6-reader-run-'+suffix+'.mjs');
try {
    let harness = source('browser-reader-run.mjs','09a3bc0f1b4f37b148172ee6a00e405069cac9c7ed43a5bb766f01f33c5f5f5c');
    harness = replace(harness,"'./reader-controls.mjs'",JSON.stringify('./'+path.basename(helper)));
    fs.writeFileSync(helper,controls,{flag:'wx'});
    fs.writeFileSync(runner,harness,{flag:'wx'});
    const processResult = spawnSync(process.execPath,[runner,output],{stdio:'inherit',env:process.env});
    if (processResult.error) throw processResult.error;
    process.exitCode=processResult.status ?? 1;
} finally {
    fs.rmSync(helper,{force:true});
    fs.rmSync(runner,{force:true});
}
