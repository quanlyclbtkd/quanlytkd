import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] || '.');
globalThis.window = globalThis;
Object.defineProperty(globalThis, 'navigator', { value:{ onLine:true }, configurable:true });
let active = true;
const activeNode = { id:'tab_dashboard', classList:{ contains:()=>true } };
globalThis.document = {
  querySelector(sel) { return sel === '.tab-content.active' && active ? activeNode : null; },
  getElementById() { return null; },
  querySelectorAll() { return []; },
};
window.__store = {};
window.__verifiedAuthContextState = { uid:'u', role:'admin', clubId:'c', generation:1, authGeneration:1, ready:true };

const lcrPath = path.join(root, 'js/ui/render/listComputationRefresh.js');
const lcrSrc = fs.readFileSync(lcrPath, 'utf8');
const rendererSpec = lcrSrc.match(/from\s+['"](\.\/computation\/dashboardRenderer\.js\?v=[^'"]+)['"]/i)?.[1];
assert.ok(rendererSpec, 'dashboardRenderer import spec must be discoverable');
const rendererUrl = new URL(rendererSpec, pathToFileURL(lcrPath)).href;
const dash = await import(rendererUrl);
const lcr = await import(pathToFileURL(lcrPath).href + '?r13a12-presentation=1');
const invalidation = await import(pathToFileURL(path.join(root,'js/ui/render/renderInvalidation.js')).href + '?r13a12-presentation=1');

let passed = 0;
const pass = label => { passed++; console.log('PASS', label); };
const sixRows = Array.from({length:6}, (_,i)=>`<tr data-m="${i}"><td>${i}</td></tr>`).join('');
const sixChart = { labels:['07','08','09','10','11','12'], income:[1,2,3,4,5,6], expense:[0,0,0,0,0,0], active:[10,11,12,13,14,15] };
const rowCount = () => (dash.getDashboardReportHtml().match(/<tr\b/g) || []).length;
const chartCount = () => dash.getDashboardChartData()?.labels?.length || 0;
const seed = () => dash.cacheDashboardData({ reportHtml:sixRows, chartData:sixChart, bStats:{old:true}, bExamStats:{old:true}, summaryNumbers:{old:true} });

seed(); assert.equal(rowCount(),6); assert.equal(chartCount(),6); pass('01 full history has six rows');
lcr.cacheDashboardSummaryFields({bStats:{a:1},bExamStats:{e:1},summaryNumbers:{s:1}}); assert.equal(rowCount(),6); assert.equal(chartCount(),6); pass('02 lightweight summary active does not reduce history');
active=false; lcr.cacheDashboardSummaryFields({bStats:{a:2},bExamStats:{e:2},summaryNumbers:{s:2}}); assert.equal(rowCount(),6); pass('03 lightweight summary hidden does not overwrite history');
active=true; window.refreshDashboardComputation=()=>{ lcr.cacheDashboardSummaryFields({bStats:{a:3},bExamStats:{e:3},summaryNumbers:{s:3}}); return {}; };
invalidation.invalidateDashboard('tab-return'); assert.equal(rowCount(),6); assert.equal(chartCount(),6); pass('04 tab leave/re-entry immediately has six rows');
assert.notEqual(rowCount(),1); pass('05 no transient one-row downgrade');
invalidation.invalidateDashboard('finance-change'); assert.equal(rowCount(),6); pass('06 finance invalidation keeps history shell');
invalidation.invalidateDashboard('students-change'); assert.equal(rowCount(),6); pass('07 students invalidation keeps history shell');
invalidation.invalidateDashboard('inventory-change'); assert.equal(rowCount(),6); pass('08 inventory invalidation keeps history shell');
await new Promise(resolve => setTimeout(resolve, 1100)); // reset render-storm diagnostic window for the 5-switch fixture
for (let i=0;i<5;i++){ active=false; invalidation.invalidateDashboard('hidden-'+i); active=true; invalidation.invalidateDashboard('return-'+i); assert.equal(rowCount(),6); assert.equal(chartCount(),6); } pass('09 five repeated tab switches keep six rows');
let historyReads=0; window.scheduleDashboardHistoryFetch=()=>{ historyReads++; return Promise.resolve(); }; for(let i=0;i<5;i++) lcr.cacheDashboardSummaryFields({summaryNumbers:{i}}); assert.equal(historyReads,0); pass('10 warm tab switches create zero history reads in presentation path');
assert.equal(chartCount(),6); assert.deepEqual(dash.getDashboardChartData().labels,sixChart.labels); pass('11 chart labels remain six');
const dashboardSrc=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8'); assert.match(dashboardSrc,/snap\.readOwner === _dashboardReadOwner\(\)/); assert.match(dashboardSrc,/authGeneration/); pass('12 historical snapshot context mismatch guard retained');

console.log(`R13-A12 DASHBOARD SIX-MONTH PRESENTATION PASS ${passed}/12`);
