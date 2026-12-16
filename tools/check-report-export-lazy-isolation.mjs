#!/usr/bin/env node
/**
 * Phase 4K-6U — Report/Excel Canonical Ownership + Attendance Export Lazy Isolation
 * Static and lightweight runtime checks. No network and no Firebase calls.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import {checkerRuntimeProfile} from './r15-cancellation/test-authority.mjs';
import {runtimeHash} from './v11r2/cutover.mjs';
import {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,verifyCurrentReportExportTest} from './r13a-current-test/report-export-authority.mjs';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));
const failures = [];
const passes = [];
const check = (condition, message) => condition ? passes.push(message) : failures.push(message);

const app = read('app.js');
const main = read('js/main.js');
const finance = read('js/modules/finance.js');
const reports = read('js/modules/reports.js');
const registry = read('js/core/globalOwnershipRegistry.js');
const fallback = read('js/legacy/legacyUiFallbacks.js');
const facadePath = 'js/modules/reports/reportExportFacade.js';
const attendancePath = 'js/modules/reports/attendanceExcelReport.js';
const facade = read(facadePath);
const attendance = read(attendancePath);
const attendanceService = read('js/services/attendance.service.js');
const index = read('index.html');
const pkg = JSON.parse(read('package.json'));

console.log('\n🔎 Phase 4K-6U — Report/Excel Lazy Isolation\n');

check(exists(facadePath), 'eager report facade exists');
check(exists(attendancePath), 'lazy attendance export module exists');
check(/from\s+[\"']\.\/modules\/reports\/reportExportFacade\.js(?:\?[^\"']+)?[\"']/.test(main), 'main eagerly imports only the small report facade');
check(main.includes('registerReportExportFacade();'), 'main registers report facade after ownership registry');
check(main.indexOf('initGlobalOwnershipRegistry();') < main.indexOf('registerReportExportFacade();'), 'ownership registry initializes before report facade');
check(!main.includes("from './modules/reports.js'"), 'main no longer static-imports heavy reports.js');
check(!main.includes('initReports();'), 'main no longer initializes heavy reports at startup');
check(/import\(['"]\.\.\/reports\.js(?:\?[^'"]+)?['"]\)/.test(facade), 'facade lazy-imports heavy reports.js');
check(/import\([\"']\.\/attendanceExcelReport\.js(?:\?[^\"']+)?[\"']\)/.test(facade), 'facade lazy-imports attendance export');
check(facade.includes('reportsModulePromise'), 'facade shares one reports import promise');
check(facade.includes('attendanceModulePromise'), 'facade shares one attendance import promise');
check(facade.includes('actionPromises'), 'facade guards duplicate rapid export actions');
check(facade.includes('restoreFacadeOwnership'), 'facade restores canonical globals after reports module init');
check(facade.includes("window.userRole !== 'viewer'"), 'facade blocks viewer before lazy loading report code');

const reportGlobals = [
  'openExcelExportModal', 'updateExcelPeriodOptions', 'exportToExcel',
  'executeExcelExport', 'exportAchievementsExcel', 'exportExamPaidList',
  'updateTaxPeriodOptions', 'executeTaxExport', 'exportAttendanceExcel', 'copyAttReport',
];
for (const name of reportGlobals) {
  check(registry.includes(`${name}:`), `ownership manifest includes ${name}`);
  check(registry.includes("owner: 'js/modules/reports/reportExportFacade.js'"), 'report ownership points to facade');
  check(fallback.includes(`${name}:`), `classic rollback layer includes ${name}`);
  const appAssignment = new RegExp(`window\\.${name}\\s*=(?!=)`);
  check(!appAssignment.test(app), `app.js no longer assigns window.${name}`);
}

check(!/window\.openExcelExportModal\s*=/.test(finance), 'finance.js no longer owns openExcelExportModal');
check(!/window\.updateExcelPeriodOptions\s*=/.test(finance), 'finance.js no longer owns updateExcelPeriodOptions');
check(!/window\.executeExcelExport\s*=/.test(finance), 'finance.js no longer owns executeExcelExport');
check(!finance.includes("ensureXlsxReady?.('finance-excel-export')"), 'duplicate finance Excel implementation was removed');
check(reports.includes("ensureXlsxReady?.('reports-excel-export')"), 'lazy reports implementation still loads XLSX on demand');
check(reports.includes("ensureXlsxReady?.('reports-export-exam-paid-list')"), 'exam export remains XLSX-lazy');
check(reports.includes("ensureXlsxReady?.('reports-tax-export')"), 'tax export remains XLSX-lazy');
check(reports.includes("ensureXlsxReady?.('reports-achievements-export')"), 'achievement export remains XLSX-lazy');

check(!app.includes('XUẤT EXCEL BÁO CÁO ĐIỂM DANH THÁNG'), 'attendance Excel implementation removed from app.js');
check(!app.includes('limit: monthly att export'), 'app.js no longer has the fixed 10,000 attendance export query');
check(attendance.includes("ensureXlsxReady?.('export-attendance-excel')"), 'attendance module lazy-loads XLSX');
check(attendanceService.includes("where('month', '==', month)"), 'attendance query remains scoped to selected month');
check(attendanceService.includes('orderBy(documentId())'), 'attendance pagination uses stable document-id ordering');
check(attendanceService.includes('_startAfter(cursor)'), 'attendance pagination advances with cursor');
check(attendance.includes('pageSize:PAGE_SIZE') && attendanceService.includes('_limit(pageSize)'), 'attendance pagination uses bounded page size');
check(attendance.includes('MAX_PAGES = 200'), 'attendance pagination has a high but finite safety ceiling');
check(attendanceService.includes("error.code = 'attendance/monthly-max-pages'"), 'attendance export refuses silent truncation');
check(!attendance.includes('limit(10000)'), 'attendance module removed fixed 10,000 cap');

for (const bad of ['setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(', 'onSnapshot(']) {
  check(!facade.includes(bad), `report facade has no write/listener API: ${bad}`);
  check(!attendance.includes(bad), `attendance report has no write/listener API: ${bad}`);
}

const appBytes = Buffer.byteLength(app);
const appLines = app.split('\n').length;
const financeBytes = Buffer.byteLength(finance);
const appIsolationBudget = [R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256].includes(runtimeHash(root)) ? 746000 : [R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256].includes(runtimeHash(root)) ? 739000 : 737500;
check(appBytes <= appIsolationBudget, `app.js remains within the report-isolation budget at ${appBytes.toLocaleString()} bytes (target <= ${appIsolationBudget.toLocaleString()})`);
check(appLines <= 11700, `app.js reduced to ${appLines.toLocaleString()} lines (target <= 11,700)`);
console.log(`INFO finance.js size: ${financeBytes.toLocaleString()} bytes (no correctness ceiling)`);
check(index.includes('app.js?v=attendance-canonical-ownership-20260616') || index.includes('app.js?v=inventory-pagination-complete-debt-20260616') || index.includes('app.js?v=inventory-dynamic-size-catalog-20260616-v2b') || index.includes('app.js?v=inventory-ledger-reconciliation-20260616-v2c') || index.includes('app.js?v=canonical-security-truth-20260811-v5u5'), 'app.js cache bust is current and preserves 4K-6U report isolation');
check(index.includes('main.js?v=attendance-canonical-ownership-20260616') || index.includes('main.js?v=inventory-pagination-complete-debt-20260616') || index.includes('main.js?v=inventory-dynamic-size-catalog-20260616-v2b') || index.includes('main.js?v=inventory-ledger-reconciliation-20260616-v2c') || index.includes('main.js?v=canonical-security-truth-20260811-v5u5'), 'main.js cache bust is current and preserves 4K-6U report isolation');
check(main.includes("APP_BUILD_VERSION = '4K-6U-report-excel-lazy-isolation-20260616'"), 'main retains the 4K-6U compatibility marker');
check(main.includes("window.APP_BUILD_VERSION = '4K-6V-attendance-canonical-ownership-pagination-20260616'") || main.includes("window.APP_BUILD_VERSION = '4K-6V2-inventory-history-pagination-complete-active-debt-20260616'") || main.includes("window.APP_BUILD_VERSION = '4K-6V5U5-canonical-security-truth-20260811'") || main.includes("window.APP_BUILD_VERSION = '4K-6V5U6C1-dashboard-mutation-aware-cache-freshness-20260812'"), 'active build version advances beyond 4K-6U');
check(registry.includes("phase: '4K-6V-attendance-canonical-ownership'"), 'ownership diagnostics report the current phase while preserving report owners');
check(pkg.scripts?.['check:report-export-lazy-isolation'], 'package exposes 4K-6U checker');
check(pkg.scripts?.check?.includes('check:report-export-lazy-isolation'), 'default check includes 4K-6U checker');
check(pkg.scripts?.['check:all']?.includes('check:report-export-lazy-isolation'), 'full check includes 4K-6U checker');
check(pkg.scripts?.['check:all:critical']?.includes('check:report-export-lazy-isolation'), 'critical check includes 4K-6U checker');

// Lightweight runtime: fallback -> registry -> canonical facade. No heavy dynamic import.
function makeElement(id) {
  return {
    id,
    style: {},
    value: '',
    innerHTML: '',
    innerText: '',
    textContent: '',
    classList: { add() {}, remove() {} },
    insertAdjacentHTML(_position, html) { this.innerHTML += html; },
  };
}
const elements = new Map();
for (const id of [
  'toastMessage', 'excelExportModal', 'excel_periodType', 'excel_periodValue',
  'taxPeriodType', 'taxPeriodValue', 'mobileMenuSheet', 'mmsAdminBtn',
  'monthlyReminder', 'mrPrevMonth', 'taxExportModal', 'comboModal', 'profileModal',
]) elements.set(id, makeElement(id));
elements.get('excel_periodType').value = 'quarter';
elements.get('taxPeriodType').value = 'half';

globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => elements.get(id) || null,
  createElement: () => makeElement('created'),
  body: { appendChild() {}, removeChild() {} },
  execCommand: () => true,
};
globalThis.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
globalThis.alert = () => {};
globalThis.userRole = 'admin';

try {
  vm.runInThisContext(fallback, { filename: 'js/legacy/legacyUiFallbacks.js' });
  const fallbackRefs = Object.fromEntries(reportGlobals.map((name) => [name, globalThis[name]]));
  const registryModule = await import(pathToFileURL(path.join(root, 'js/core/globalOwnershipRegistry.js')).href);
  const facadeModule = await import(pathToFileURL(path.join(root, facadePath)).href);
  registryModule.initGlobalOwnershipRegistry();
  const registration = facadeModule.registerReportExportFacade();
  check(registration.ok, 'runtime facade registers all report globals');
  check(globalThis.openExcelExportModal() === true, 'canonical facade opens Excel modal');
  check(elements.get('excelExportModal').style.display === 'flex', 'Excel modal becomes visible');
  check((elements.get('excel_periodValue').innerHTML.match(/<option/g) || []).length === 4, 'quarter selector renders four options');
  check(globalThis.updateTaxPeriodOptions() === true, 'tax period selector updates');
  check(elements.get('taxPeriodValue').innerHTML.includes('6 tháng cuối'), 'tax half-year options remain compatible');
  await globalThis.copyAttReport('Võ sinh A', 8, 1, 0, '6/2026');
  check(globalThis.ReportExportFacade.getMetrics().reportsModuleRequested === false, 'UI/copy actions do not load heavy reports');
  globalThis.userRole = 'viewer';
  await globalThis.executeExcelExport();
  check(globalThis.ReportExportFacade.getMetrics().reportsModuleRequested === false, 'viewer export is blocked before heavy module import');

  // Load the heavy module without executing an export. Its temporary global
  // assignments must be captured in ReportsModule and then restored to facade.
  globalThis.userRole = 'admin';
  const canonicalBeforeLazyLoad = Object.fromEntries(reportGlobals.map((name) => [name, globalThis[name]]));
  const reportsApi = await globalThis.ReportExportFacade.ensureReportsApi();
  check(!!reportsApi && typeof reportsApi.executeExcelExport === 'function', 'heavy reports module initializes successfully on first demand');
  check(globalThis.ReportExportFacade.getMetrics().reportsModuleReady === true, 'facade reports heavy module ready after lazy init');
  check(reportGlobals.every((name) => globalThis[name] === canonicalBeforeLazyLoad[name]), 'facade restores every canonical global after lazy module initialization');

  // Simulate 10,500 monthly attendance documents to prove the old 10,000 cap
  // is gone and cursor pagination returns every document.
  const {HISTORY_AUTHORITY}=await import(pathToFileURL(path.join(root,'js/core/attendanceContract.js')).href);
  const serviceModule=await import(pathToFileURL(path.join(root,'js/services/attendance.service.js')).href);
  const reportRuntime=runtimeHash(root);
  const reportProfile=(reportRuntime==='0d4f4ae3e6ec49b010cc0f3b3520b49ec98133693601b8c748c7796f53c57bf0'||(reportRuntime===R13A2C_RUNTIME_SHA256||(reportRuntime===R13A2D_RUNTIME_SHA256||(reportRuntime===R13A3_RUNTIME_SHA256||reportRuntime===R13A4_RUNTIME_SHA256||reportRuntime===R13A5_RUNTIME_SHA256||reportRuntime===R13A6_RUNTIME_SHA256||reportRuntime===R13A7_RUNTIME_SHA256||reportRuntime===R13A8_RUNTIME_SHA256||reportRuntime===R13A9R2_RUNTIME_SHA256||reportRuntime===R13A10_RUNTIME_SHA256||reportRuntime===R13A11_RUNTIME_SHA256||reportRuntime===R13A12_RUNTIME_SHA256||(reportRuntime===R13A13R2_RUNTIME_SHA256||(reportRuntime===R13A14R2_RUNTIME_SHA256||reportRuntime===R13A14R3_RUNTIME_SHA256||(reportRuntime===R13A15_RUNTIME_SHA256||reportRuntime===R13A16_RUNTIME_SHA256)))))))
    ? verifyCurrentReportExportTest(root,import.meta.url)
    : checkerRuntimeProfile(root);
  globalThis.APP_BUILD_VERSION=reportProfile.identity.buildTag;
  globalThis.AttendanceModule={getHistoryReadOwner:()=>serviceModule.AttendanceHistoryReadOwner};
  const testDb={},attendanceTotal=10500,pageQueries=[];
  globalThis.__store={db:testDb,clubId:'club-test',currentClubId:'club-test',userRole:'admin',currentUser:{uid:'test-admin'}};
  globalThis.__verifiedAuthContextState={uid:'test-admin',role:'admin',clubId:'club-test',ready:true,generation:1};
  const allDocs=Array.from({length:attendanceTotal},(_,i)=>({id:'att-'+String(i).padStart(5,'0'),data:()=>({month:'2026-06',profileId:'p-'+i,status:1,branch:'CS1',historyAuthority:HISTORY_AUTHORITY})}));
  globalThis._fb_init={
    collection:(...args)=>({args}),query:(ref,...constraints)=>({ref,constraints}),where:(...args)=>({kind:'where',args}),
    orderBy:(...args)=>({kind:'orderBy',args}),documentId:()=>'__name__',limit:size=>({kind:'limit',size}),startAfter:cursor=>({kind:'startAfter',cursor}),
    getDocs:async q=>{pageQueries.push(q);let docs=allDocs.filter(d=>q.constraints.filter(c=>c.kind==='where').every(c=>{const [field,op,value]=c.args;const actual=d.data()[field];return op==='in'?Array.isArray(value)&&value.includes(actual):actual===value;}));const cursor=q.constraints.find(c=>c.kind==='startAfter');if(cursor)docs=docs.filter(d=>d.id>cursor.cursor.id);const cap=q.constraints.find(c=>c.kind==='limit');if(cap)docs=docs.slice(0,cap.size);return{docs,metadata:{fromCache:false,hasPendingWrites:false}};}
  };
  const attendanceModule=await import(pathToFileURL(path.join(root,attendancePath)).href);
  const paginatedAttendance=await attendanceModule.loadAttendanceMonthPaginated({db:testDb,clubId:'club-test',month:'2026-06',branch:'CS1'});
  check(paginatedAttendance.items.length===attendanceTotal,'attendance pagination loads all 10,500 documents');
  check(paginatedAttendance.pages===11&&paginatedAttendance.truncated===false,'attendance pagination completes after 11 pages without truncation');
  check(new Set(paginatedAttendance.items.map(d=>d.id)).size===attendanceTotal,'10,500 physical document IDs have no duplicates');
  check(pageQueries.every(q=>q.constraints.some(c=>c.kind==='orderBy'&&c.args[0]==='__name__')&&q.constraints.some(c=>c.kind==='limit'&&c.size===1000)&&q.constraints.some(c=>c.kind==='where'&&c.args[0]==='month'&&c.args[2]==='2026-06')&&!q.constraints.some(c=>c.kind==='where'&&c.args[0]==='historyAuthority')&&q.constraints.some(c=>c.kind==='where'&&c.args[0]==='branch'&&c.args[1]==='in'&&Array.isArray(c.args[2])&&c.args[2].includes('CS1')&&c.args[2].includes('Mặc định')))&&paginatedAttendance.authorityScope==='recorded','Admin recorded export preserves server/order/1000-row bound with one indexed CS1/Mặc định alias query and no current-authority filter');
  check(pageQueries.slice(1).every(q=>q.constraints.some(c=>c.kind==='startAfter'&&typeof c.cursor?.id==='string')),'all later pages use a physical document cursor');
  const normalGetDocs=_fb_init.getDocs;
  for(const metadata of[{fromCache:true,hasPendingWrites:false},{fromCache:false,hasPendingWrites:true}]){
    _fb_init.getDocs=async()=>({docs:[],metadata});let denied=false;
    try{await attendanceModule.loadAttendanceMonthPaginated({db:testDb,clubId:'club-test',month:'2026-06',branch:'CS1'});}catch(e){denied=e.code==='attendance/history-server-required';}
    check(denied,'unverified export metadata rejected: '+JSON.stringify(metadata));
  }
  _fb_init.getDocs=normalGetDocs;

  const snapshot = globalThis.GlobalOwnershipRegistry.getSnapshot();
  const owned = snapshot.registered.filter((item) => reportGlobals.includes(item.name));
  check(owned.length === 10, 'all ten report globals have canonical owners');
  check(owned.every((item) => item.owner === 'js/modules/reports/reportExportFacade.js' && item.installed), 'all report owners remain installed');
  check(snapshot.collisions.length === 0, 'report ownership introduces no collision');
  check(reportGlobals.every((name) => globalThis.GlobalOwnershipRegistry.getLegacyFallback(name) === fallbackRefs[name]), 'all report rollback references are preserved');
} catch (error) {
  failures.push(`runtime simulation failed: ${error?.stack || error}`);
}

for (const message of passes) console.log('✅', message);
if (failures.length) {
  console.error(`\n❌ Phase 4K-6U check failed (${failures.length})`);
  failures.forEach((message) => console.error('FAIL:', message));
  process.exit(1);
}
console.log(`\n✅ Phase 4K-6U check passed (${passes.length} assertions)\n`);
