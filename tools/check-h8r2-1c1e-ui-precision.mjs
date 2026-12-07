import { examParticipantIdentityPin } from './exam-participant-identity-r14/pin.mjs';
#!/usr/bin/env node
import { examUsability } from './exam-usability-r13/pin.mjs';
import { examLegacyScope } from './exam-legacy-scope-r12/pin.mjs';
import { examAutoCollection } from './exam-auto-collection-r11/pin.mjs';
import {examActivation} from './exam-activation-r10/pin.mjs';
// A6 retires duplicate legacy Coach account readers; preserve the original read caps.
import fs from 'node:fs';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {hasAdjudicatedAuthority} from './current-release-contract-adjudication-r1/exact-lineage.mjs';
import {runtimeHash} from './v11r2/cutover.mjs';
import {examFeeCheckpoint} from './exam-fee-setting-context-r2/pin.mjs';
import {examFeeOrderingCheckpoint} from './exam-fee-ordering-r3/pin.mjs';
import {examQuarterR4} from './exam-quarter-r4/pin.mjs';
import {mobileProfileFix} from './exam-mobile-profile-fix/pin.mjs';
import {examReadFix} from './exam-quarter-evidence-fix/pin.mjs';
import {examQuarterRecovery} from './exam-quarter-recovery-r8/pin.mjs';
import {examGuardedCollection} from './exam-collection-r9/pin.mjs';
import {checkpointRuntimeSHA256} from './debt-filter-render-cache-key-r1/pin.mjs';
import {runtimeSHA256 as debtFilterRuntime} from './debt-filter-accessible-name-r1/pin.mjs';
import {requireBrowserEvidence} from './debt-filter-accessible-name-r1/browser-evidence.mjs';

import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');
const css = read('css/ui-mobile-shell.css');
const pkg = JSON.parse(read('package.json'));
let pass = 0;
let fail = 0;
function check(name, condition, detail = '') {
  if (condition) { pass += 1; console.log(`✅ ${name}`); }
  else { fail += 1; console.error(`❌ ${name}${detail ? ` — ${detail}` : ''}`); }
}

function count(re, source) { return [...source.matchAll(re)].length; }
function extractBalancedDivById(source, id) {
  const marker = `<div id="${id}"`;
  const start = source.indexOf(marker);
  if (start < 0) return '';
  const tokens = /<div\b|<\/div>/g;
  tokens.lastIndex = start;
  let depth = 0;
  for (let m; (m = tokens.exec(source)); ) {
    if (m[0].startsWith('<div')) depth += 1;
    else if (--depth === 0) return source.slice(start, tokens.lastIndex);
  }
  return '';
}

const searchInputCount = count(/id="searchInput"/g, html);
const searchIconCount = count(/class="[^"]*\bui-search-icon\b[^"]*"/g, html);
const debtPriority = extractBalancedDivById(html, 'debtPrimaryActions');
const tuitionPanel = extractBalancedDivById(html, 'tuitionPrimaryActions');
const filterIndex = html.indexOf('id="filterArea"');
const debtPriorityIndex = html.indexOf('id="debtPrimaryActions"');
const debtTabIndex = html.indexOf('id="tab_debt"');
const debtFilterIndex = html.indexOf('id="debtOverdueFilter"');
const debtListIndex = html.indexOf('id="debtList"');

check('1. canonical Search input exists exactly once', searchInputCount === 1);
check('2. canonical Search icon exists exactly once and remains presentation-only', searchIconCount === 1 && /ui-search-icon[^>]*aria-hidden="true"/.test(html));
check('3. no duplicate Search control', count(/id="searchInput"/g, html) === 1 && count(/for="searchInput"/g, html) === 1);
check('4. Debt header/actions are before Search', debtPriorityIndex >= 0 && debtPriorityIndex < filterIndex && debtPriority.includes('QUẢN LÝ BÁO NỢ HỌC PHÍ'));
check('5. Zalo action is before Search and keeps the existing handler once', debtPriorityIndex < filterIndex && count(/onclick="openBulkZaloModal\(\)"/g, debtPriority) === 1);
check('6. Group invoice action is before Search and keeps the existing handler once', debtPriorityIndex < filterIndex && count(/onclick="openComboModal\(\)"/g, debtPriority) === 1);
check('7. Search is before Debt list', filterIndex >= 0 && filterIndex < debtListIndex);
check('8. Debt filters are before Debt list', filterIndex < debtTabIndex && debtTabIndex < debtFilterIndex && debtFilterIndex < debtListIndex);
check('9. no duplicate Zalo action in Debt priority block', count(/openBulkZaloModal\(\)/g, debtPriority) === 1);
check('10. no duplicate Group Invoice action in Debt priority block', count(/openComboModal\(\)/g, debtPriority) === 1);
check('11. existing Debt action handlers are preserved without wrapper event replacement', /onclick="openBulkZaloModal\(\)"/.test(debtPriority) && /onclick="openComboModal\(\)"/.test(debtPriority));
check('12. Tuition compact semantic panel exists with 44px touch target contract', tuitionPanel.includes('ui-tuition-payment-panel') && /#tuitionPrimaryActions\.ui-tuition-payment-panel button\s*\{[^}]*min-height:\s*var\(--ui-touch-min\)/s.test(css));

const app = read('app.js');
check('13. Tuition transaction semantic card classes remain', ['tx-date-cell','tx-month-cell','tx-name-cell name-link','tx-amount-cell','tx-actions-cell action-btns'].every((x) => app.includes(x)));
const nav = (html.match(/<nav id="mobileBottomNav"[\s\S]*?<\/nav>/) || [''])[0];
const navIds = [...nav.matchAll(/id="(mobileNav[^"]+)"/g)].map((m) => m[1]);
check('14. Bottom Nav order preserved', JSON.stringify(navIds) === JSON.stringify(['mobileNavTuition','mobileNavDebt','mobileNavAttendance','mobileNavStudents','mobileNavMore']));
const more = (html.match(/<div id="mobileMenuSheet"[\s\S]*?<script\b/) || [''])[0];
check('15. Dashboard remains in More', !navIds.includes('mobileNavDashboard') && more.includes('id="mobileMoreDashboard"') && more.includes("switchTab('dashboard')"));
check('16. Debt is not duplicated in More', navIds.includes('mobileNavDebt') && !/mobileMoreDebt|switchTab\('debt'\)/.test(more));

function walkJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['migrations','diagnostics'].includes(e.name)) continue;
      walkJs(f, out);
    } else if (e.name.endsWith('.js')) out.push(f);
  }
  return out;
}
const runtime = [path.join(root, 'app.js'), ...walkJs(path.join(root, 'js'))];
const pats = {
  getDoc: /(?<![A-Za-z0-9_$])(?:getDoc|_getDoc|fbGetDoc)\s*\(/g,
  getDocs: /(?<![A-Za-z0-9_$])(?:getDocs|_getDocs|fbGetDocs|_pG4k)\s*\(/g,
  onSnapshot: /(?<![A-Za-z0-9_$])(?:onSnapshot|fbOnSnapshot)\s*\(/g,
};
const counts = { getDoc: 0, getDocs: 0, onSnapshot: 0 };
for (const f of runtime) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    for (const [k, re] of Object.entries(pats)) { re.lastIndex = 0; if (re.test(line)) counts[k] += 1; }
  }
}
check('17. no new getDoc', counts.getDoc <=29, JSON.stringify(counts));
check('18. no new getDocs', counts.getDocs <=44, JSON.stringify(counts));
check('19. no new onSnapshot', counts.onSnapshot === 16, JSON.stringify(counts));

const parityRoots = ['index.html','app.js','style.css','.nojekyll','js','css'];
const norm = (p) => p.split(path.sep).join('/');
function collect(base, rel) {
  const abs = path.resolve(base, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [norm(rel)];
  const out = [];
  const walk = (d) => {
    for (const n of fs.readdirSync(d)) {
      const x = path.resolve(d, n);
      fs.statSync(x).isDirectory() ? walk(x) : out.push(norm(path.relative(base, x)));
    }
  };
  walk(abs); return out;
}
const rootFiles = [...new Set(parityRoots.flatMap((r) => collect(root, r)))].sort();
const publicRoot = path.join(root, 'public');
const publicFiles = [...new Set(parityRoots.flatMap((r) => collect(publicRoot, r)))].sort();
const hash = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const publicSet = new Set(publicFiles);
const parity = rootFiles.length === publicFiles.length && rootFiles.every((f) => publicSet.has(f) && hash(path.join(root, f)) === hash(path.join(publicRoot, f)));
check('20. root/public runtime parity', parity, `${rootFiles.length}/${publicFiles.length}`);


check('21. Search icon is box-anchored inside the canonical relative wrapper without transform centering', /\.ui-context-search\s*\{[^}]*position:\s*relative/s.test(css) && /\.ui-search-icon\s*\{[^}]*position:\s*absolute[^}]*top:\s*0[^}]*bottom:\s*0[^}]*margin-block:\s*auto/s.test(css) && !/\.ui-search-icon\s*\{[^}]*transform:\s*translateY/s.test(css));
check('22. Mobile top-right More trigger is presentation-hidden while Bottom Nav Khác remains canonical', /\.mobile-header-bar \.mhb-title-row > \.mhb-menu-btn\s*\{\s*display:\s*none;\s*\}/.test(css) && navIds.includes('mobileNavMore') && nav.includes('onclick="openMobileMenu()"'));
check('23. Empty legacy transactionForm shell collapses without removing the form lifecycle', /id="transactionForm"[^>]*data-ui-empty-shell="collapse"/.test(html) && /#transactionForm\[data-ui-empty-shell="collapse"\]:not\(:has\(/.test(css));
check('24. canonical filterBranch exists exactly once with no mobile proxy/clone', count(/id="filterBranch"/g, html) === 1 && !/mobileFilterBranch|filterBranchProxy|cloneNode\([^)]*filterBranch/.test(html + css));
if (hasAdjudicatedAuthority(root)) {
  const historical=![debtFilterRuntime,checkpointRuntimeSHA256,examFeeCheckpoint.runtimeSHA256,examFeeOrderingCheckpoint.runtimeSHA256,examQuarterR4.runtimeSHA256,mobileProfileFix.runtimeSHA256,examReadFix.runtimeSHA256,examQuarterRecovery.runtimeSHA256,examGuardedCollection.runtimeSHA256,examActivation.runtimeSHA256,examAutoCollection.runtimeSHA256,examLegacyScope.runtimeSHA256,examUsability.runtimeSHA256,examParticipantIdentityPin.runtimeSHA256].includes(runtimeHash(root));
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'a9r18-ui-contract-'));
  try {
    const out=path.join(scratch,'mobile-filters.json');
    const driver=path.join(root,'tools/current-release-contract-adjudication-r1/mobile-filters.py');
    const interpreter=process.env.CODEX_PRIMARY_RUNTIME_PYTHON || (process.platform==='win32'?'python':'python3');
    const args=[driver,root,out];
    if (historical) args.push('--baseline');
    const run=spawnSync(interpreter,args,{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
    if(run.status!==0||!fs.existsSync(out)){
      console.error('REQUIRED_ACCESSIBILITY_EXECUTION_MISSING',run.stderr||run.error?.message||run.stdout);
      check('25. current mobile filter browser executes',false);
    }else{
      const proof=JSON.parse(fs.readFileSync(out,'utf8'));
      const views=requireBrowserEvidence(proof,historical);
      check('25. exact mobile controls are visible and non-overlapping at 320/390/430',
        views.every(row=>!row.layout.overlaps.length&&row.layout.controls.every(x=>x.count===1&&x.visible)));
      check('26. canonical month and branch are labeled in mobile accessibility tree',
        views.every(row=>Object.values(row.peerAccessibility).length===2&&
          Object.values(row.peerAccessibility).every(x=>Boolean(x.computedName))));
      check('A9R18. canonical overdue selector has a programmatic accessible name',
        views.filter(row=>row.route==='static').every(row=>/Bộ lọc nợ/i.test(row.actualAccessibleName)));
      check('A9R18. fallback overdue selector has a programmatic accessible name',
        views.filter(row=>row.route==='fallback').every(row=>/Bộ lọc nợ/i.test(row.actualAccessibleName)));
      check('A9R18. native association, keyboard focus and original change owner',
        views.every(row=>row.association.count===1&&row.labelActivationFocus&&row.tabFocus&&
          row.behavior.transitions.every((item,index)=>item.registrations===1&&item.invocations===index+1)));
    }
  }finally{fs.rmSync(scratch,{recursive:true,force:true});}
} else {
check('25. mobile hides legacy filter trigger and exposes canonical branch directly', /@media \(max-width: 767px\)[\s\S]*?\.ui-filter-toggle\s*\{\s*display:\s*none;/.test(css) && /\.ui-filter-controls, #filterArea\.mobile-filter-open \.ui-filter-controls\s*\{\s*display:\s*contents;/.test(css) && /\.input-branch #filterBranch/.test(css));
check('26. filterMonth remains directly accessible in compact secondary row', count(/id="filterMonth"/g, html) === 1 && /\.ui-filter-controls > \.ui-filter-field:not\(\.input-branch\)[^}]*grid-row:\s*2/s.test(css));
}
check('27. debtOverdueFilter remains distinct and present exactly once', count(/id="debtOverdueFilter"/g, html) === 1 && debtFilterIndex > debtTabIndex);
check('28. canonical branch handler ownership remains unchanged', /document\.getElementById\('filterBranch'\)\.onchange\s*=/.test(app) && !/mobileFilterBranch|branchProxyState|syncBranchSelect/.test(app + html));

console.log(`\nFirestore static budget: ${counts.getDoc}/${counts.getDocs}/${counts.onSnapshot}`);
console.log(`Total: ${pass + fail} | PASS: ${pass} | FAIL: ${fail}`);
if (fail) process.exit(1);
console.log('H8R2.1C1E UI precision gate PASS.');
