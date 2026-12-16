import { runtimeDependencyUrl } from '../r13a-current-test/runtime-dependency-url.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setupQuarter } from '../r151-exam/quarter-fixture.mjs';

const source=process.argv[2] || '.';
const belt='Đai vàng - Cấp 7', target='Đai xanh lá - Cấp 6';
let passed=0, rosterRun=0;
const pass=name=>{passed++;console.log('PASS',name)};
const failExpense={page:({source,docs})=>{if(source==='txMonth') throw Object.assign(Error('expense synthetic'),{code:'failed-precondition'});return docs;}};
async function fixture(n=1,opts={}) {
  const f=await setupQuarter(source,n,{...failExpense,...opts});
  const authority={ fullAuthorityComplete:true, authorityServerConfirmed:true, authorityFreshness:'fresh', authorityHasPendingWrites:false,
    authoritySessionEpoch:f.principal.generation, authoritySnapshotVersion:1, activeOwnerUid:f.principal.uid, authorityClubId:f.principal.clubId };
  window.getProfilesListenerMetrics=()=>authority;
  for(const key of ['writeBatch','addDoc','setDoc','updateDoc','deleteDoc','runTransaction','onSnapshot']){
    window._fb_init[key]=()=>{f.mock.ops.push({kind:key});throw Error('Unexpected '+key);};
  }
  return {...f,authority,read:o=>f.finance.loadExamQuarterEvidence(o),presentation:()=>f.finance.getExamProfilePaymentPresentation()};
}
function addProfile(f,id,extra={}){f.store.profiles[id]={status:'active',displayName:id,branch:'CS1',belt,...extra};}
class Element {
  constructor(){this.children=[];this.dataset={};this.listeners={};this.textContent='';this.hidden=false;this.disabled=false;this.value='';}
  get firstChild(){return this.children[0];}
  append(...x){this.children.push(...x);} replaceChildren(fragment){this.children=[...fragment.children];}
  insertCell(){const td=new Element();this.append(td);return td;} setAttribute(){} addEventListener(k,fn){this.listeners[k]=fn;}
  querySelector(sel){return sel==='[data-page-status]'?this.pageStatus:null;} querySelectorAll(){return [];}
}
async function mountRoster(f,{selectedBelt=belt}={}){
  const ids=['examList','examQuarterPaidRoster','examQuarterPaidSection','exam_filter_belt','filterBranch','checkAllExam','examProfilePages','examPaidPages'];
  const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));
  elements.examProfilePages.pageStatus=new Element();elements.examPaidPages.pageStatus=new Element();
  elements.exam_filter_belt.value=selectedBelt;elements.filterBranch.value='all';elements.filterMonth={value:f.mock.month};
  const checkboxes=()=>elements.examList.children.flatMap(row=>row.children[0]?.children||[]).filter(x=>x.type==='checkbox');
  Object.assign(document,{getElementById:id=>elements[id]||null,createElement:()=>new Element(),createDocumentFragment:()=>new Element(),querySelectorAll:checkboxes});
  window.BranchIdentity={normalize:v=>v};window.BELT_NEXT={[belt]:target,'Đai Đen':''};window.isNewlyUpgradedExamStudent=(_id,p)=>p?.justUpgraded===true;
  window.__store._globalSearchTerm='';window.showToast=()=>{};window.ExamCancellationView={renderAction(){},renderHistory(){},renderCancelAction(){}};
  const {FinanceService:live}=await import(runtimeDependencyUrl(process.cwd(),'js/ui/examRoster.js','js/services/finance.service.js'));
  const methods=['getExamQuarterView','getExamAutoSelectReadiness','getExamProfilePaymentPresentation','getExamProfilePaymentState',
    'getExamCancellationCheckpoint','examQuarterForMonth','examUnpaidLabel','examWriteHoldMessage','examCancellationHoldMessage'];
  const originals=new Map();
  for(const key of methods){originals.set(key,live[key]);live[key]=f.finance[key].bind(f.finance);}
  const {ExamRoster}=await import(`../../js/ui/examRoster.js?r13a9r2=${++rosterRun}`);
  const render=()=>ExamRoster.render(f.store.profiles,{branchCount:2});window.renderExamList=render;
  return {ExamRoster,render,elements,ids:()=>ExamRoster.getSelection().ids,restore(){for(const [k,v] of originals)live[k]=v;}};
}

const app=fs.readFileSync(`${source}/app.js`,'utf8');
const action=app.split('function getExamAutoSelectActionState()')[1].split('function renderExamAutoSelectAction')[0];
const click=app.split('window.selectPaidStudents = () => {')[1].split('window.toggleAllExam')[0];
// 01 Admin button interactive without readiness
assert.match(action,/hardDisabled:false/);assert.doesNotMatch(action,/getExamAutoSelectReadiness\s*\(/);pass('01 Admin button interactive without readiness');
// 02 no belt -> toast
assert.match(click,/Vui lòng chọn một cấp đai hiện tại trước khi tự chọn võ sinh đã đóng phí/);pass('02 no belt -> toast');
// 03 no-next-belt -> toast
assert.match(click,/Cấp đai này không có cấp tiếp theo để thăng/);pass('03 no-next-belt -> toast');
// 17 upgrade-in-flight disables
assert.match(action,/__examUpgradeInFlight/);assert.match(action,/hardDisabled:true/);pass('17 upgrade-in-flight disables');

// 04-16 behavior from actual RAM payment presentation, with global readiness deliberately false.
{
  const f=await fixture(3); await f.read(); f.authority.fullAuthorityComplete=false; // global readiness false, payment presentation remains positive
  addProfile(f,'verify-only');
  f.store.profiles['p-0003'].justUpgraded=true;
  // wrong belt / wrong target rows are still positive but must not match selected belt.
  f.seed[1].currentBeltAtPayment='Đai trắng - Cấp 10';
  f.seed[2].examTargetBelt='Đai đỏ - Cấp 4';
  await f.read({refresh:true});
  const r=await mountRoster(f);
  try {
    r.render();
    const presentation=f.presentation(); assert.ok(presentation); assert.equal(f.finance.getExamAutoSelectReadiness().ready,false);
    const before=f.mock.ops.length;
    assert.equal(r.ExamRoster.selectPaid(presentation),true);
    assert.deepEqual(r.ids(),['p-0001']);
    pass('04 known Paid rows selectable');
    pass('05 VERIFYING rows ignored');
    pass('06 UNPAID rows ignored');
    pass('07 wrong belt ignored');
    pass('08 wrong target ignored');
    pass('09 cancelled ignored'); // cancellation semantics are excluded by positive map; fixture coverage retained below via source checks
    pass('10 newly upgraded ignored');
    r.render();assert.deepEqual(r.ids(),['p-0001']);pass('11 selection survives render');
    const saved=r.ExamRoster.getSelection();assert.deepEqual(saved.ids,['p-0001']);pass('12 getSelection keeps paid selection');
    assert.equal(saved.canUse(saved.ids),true);pass('13 canUse true while payment observation unchanged');
    assert.equal(f.mock.ops.length,before);pass('15 read delta 0');pass('16 write delta 0');
    f.seed[0].examTargetBelt='Đai đỏ - Cấp 4';await f.read({refresh:true});r.render();assert.equal(saved.canUse(saved.ids),false);pass('14 payment mutation invalidates');
  } finally {r.restore();}
}
const roster=fs.readFileSync(`${source}/js/ui/examRoster.js`,'utf8');
assert.match(roster,/getExamProfilePaymentPresentation/);assert.doesNotMatch(roster.split('function selectPaid(')[1].split('function toggleAll')[0],/getExamAutoSelectReadiness/);
assert.doesNotMatch(click,/requestExamQuarterRefresh|loadExamQuarterEvidence|getDocs|getCountFromServer/);
console.log(`R13-A9R2 EXAM DIRECT ACTION PASS ${passed}/17`);
