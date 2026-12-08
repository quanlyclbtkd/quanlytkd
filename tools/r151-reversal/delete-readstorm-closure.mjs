import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p,'utf8');
const finance = read('js/services/finance.service.js');
const tuition = read('js/core/tuitionCommandBoundary.js');
const listeners = read('js/listeners/exam.listeners.js');
const app = read('app.js');
const tabs = read('js/ui/tabs.js');

assert(!app.includes("requestExamQuarterRefresh('exam-legacy-tab-entry')"), 'legacy tab must not own exam reads');
const guard = listeners.indexOf('if (hasListener(key))');
const refresh = listeners.indexOf("requestExamQuarterRefresh('exam-tab-entry')");
assert(guard >= 0 && refresh >= 0 && guard < refresh, 'duplicate listener guard must run before exam refresh');
assert(tabs.includes("mountExamListeners?.()") || tabs.includes('mountExamListeners()'), 'tabs owner must mount exam listeners');
assert(finance.includes('verifyCount = false'), 'interactive exam reader must default to no aggregate count');
assert(finance.includes('verifyCount: true'), 'strict report reader must retain aggregate verification');
assert(finance.includes('{ maxAttempts: 1 }'), 'tuition delete transaction must not amplify quota errors with retries');
assert(!tuition.includes('_profileIdentity(latestProfile, studentName) !== deleteProfileId'), 'delete must not compare memberId aliases to document key');
assert(tuition.includes("String(latestProfile.id || studentName).trim() !== studentName"), 'delete must verify exact profile document key');

console.log(JSON.stringify({status:'PASS',cases:[
  'single-exam-tab-read-owner',
  'listener-guard-before-refresh',
  'interactive-exam-no-aggregation',
  'strict-report-keeps-count-proof',
  'tuition-delete-no-auto-retry-storm',
  'member-id-not-profile-document-key'
]},null,2));
