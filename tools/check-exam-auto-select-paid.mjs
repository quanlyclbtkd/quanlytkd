import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const app = fs.readFileSync('app.js','utf8');
const roster = fs.readFileSync('js/ui/examRoster.js','utf8');
const html = fs.readFileSync('index.html','utf8');
function block(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a,start);return source.slice(a,b);}
const action = block(app,'    function getExamAutoSelectActionState()','    function renderExamAutoSelectAction');
const click = block(app,'    window.selectPaidStudents = () => {','    window.toggleAllExam');
const owner = block(roster,'function selectPaid(','function toggleAll(');
const match = block(roster,'function paidMatches(','function currentSelection(');
const selection = block(roster,'function currentSelection(','function pageRows(');

assert.match(action,/__examUpgradeInFlight/u);
assert.match(action,/hardDisabled:\s*true/u);
assert.match(action,/hardDisabled:\s*false/u);
assert.doesNotMatch(action,/getExamAutoSelectReadiness\s*\(/u);
assert.match(click,/Vui lòng chọn một cấp đai hiện tại trước khi tự chọn võ sinh đã đóng phí/u);
assert.match(click,/Cấp đai này không có cấp tiếp theo để thăng/u);
assert.match(click,/getExamProfilePaymentPresentation\s*\(\)/u);
assert.doesNotMatch(click,/requestExamQuarterRefresh|loadExamQuarterEvidence|getDocs|getCountFromServer|getExamAutoSelectReadiness/u);
assert.match(owner,/getExamProfilePaymentPresentation/u);
assert.doesNotMatch(owner,/getExamAutoSelectReadiness|verifiedComplete/u);
assert.match(match,/positiveByProfile/u);
assert.doesNotMatch(match,/readiness\.ready|verifiedComplete/u);
assert.match(selection,/paidAuthority/u);
assert.doesNotMatch(selection,/getExamAutoSelectReadiness/u);
assert.match(html,/<button id="selectPaidExamStudents"/u);
console.log('PASS R13-A9R2 direct-action architecture replaces readiness-gated legacy semantics');

const child = spawnSync(process.execPath,['tools/r13a9r2/exam-direct-action.mjs',root],{stdio:'inherit',env:{...process.env}});
assert.equal(child.status,0,'R13-A9R2 direct action behavior gate failed');
console.log('R13-A9R2 AUTO SELECT ACTION COMPATIBILITY PASS');
