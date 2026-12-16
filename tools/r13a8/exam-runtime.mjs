import { runtimeDependencyUrl } from '../r13a-current-test/runtime-dependency-url.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setupQuarter } from '../r151-exam/quarter-fixture.mjs';

const source=process.argv[2] || '.';
const belt='Đai vàng - Cấp 7', target='Đai xanh lá - Cấp 6';
let passed=0, rosterRun=0;
const pass=(name)=>{passed++;console.log('PASS',name);};
const failExpense={page:({source,docs})=>{if(source==='txMonth') throw Object.assign(Error('expense synthetic'),{code:'failed-precondition'});return docs;}};
const sourceFail={page:({source,docs})=>{if(source==='examPeriod') throw Object.assign(Error('payment synthetic'),{code:'failed-precondition'});return docs;}};
async function fixture(n=1,opts={}) {
  const f=await setupQuarter(source,n,opts);
  const authority={ fullAuthorityComplete:true, authorityServerConfirmed:true, authorityFreshness:'fresh',
    authorityHasPendingWrites:false, authoritySessionEpoch:f.principal.generation, authoritySnapshotVersion:1,
    activeOwnerUid:f.principal.uid, authorityClubId:f.principal.clubId };
  window.getProfilesListenerMetrics=()=>authority;
  for(const key of ['writeBatch','addDoc','setDoc','updateDoc','deleteDoc','runTransaction','onSnapshot']){
    window._fb_init[key]=()=>{f.mock.ops.push({kind:key});throw Error('Unexpected '+key);};
  }
  return {...f,authority,read:o=>f.finance.loadExamQuarterEvidence(o),ready:()=>f.finance.getExamAutoSelectReadiness(),
    display:id=>f.finance.getExamProfilePaymentState(id),project:()=>f.finance.refreshExamQuarterProfileProjection()};
}
function addProfile(f,id){f.store.profiles[id]={status:'active',displayName:id,branch:'CS1',belt};}
class Element {
  constructor(){this.children=[];this.dataset={};this.listeners={};this.textContent='';this.hidden=false;this.disabled=false;this.value='';}
  get firstChild(){return this.children[0];}
  append(...x){this.children.push(...x);}
  replaceChildren(fragment){this.children=[...fragment.children];}
  insertCell(){const td=new Element();this.append(td);return td;}
  setAttribute(){}
  addEventListener(k,fn){this.listeners[k]=fn;}
  querySelector(sel){return sel==='[data-page-status]'?this.pageStatus:null;}
  querySelectorAll(){return [];}
}
async function mountRoster(f){
  const ids=['examList','examQuarterPaidRoster','examQuarterPaidSection','exam_filter_belt','filterBranch','checkAllExam','examProfilePages','examPaidPages'];
  const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));
  elements.examProfilePages.pageStatus=new Element();elements.examPaidPages.pageStatus=new Element();
  elements.exam_filter_belt.value=belt;elements.filterBranch.value='all';elements.filterMonth={value:f.mock.month};
  const checkboxes=()=>elements.examList.children.flatMap(row=>row.children[0]?.children||[]).filter(x=>x.type==='checkbox');
  Object.assign(document,{getElementById:id=>elements[id]||null,createElement:()=>new Element(),createDocumentFragment:()=>new Element(),querySelectorAll:checkboxes});
  window.BranchIdentity={normalize:v=>v};window.BELT_NEXT={[belt]:target};window.isNewlyUpgradedExamStudent=(_id,p)=>p?.justUpgraded===true;
  window.__store._globalSearchTerm='';window.showToast=()=>{};window.ExamCancellationView={renderAction(){},renderHistory(){},renderCancelAction(){}};
  const {FinanceService:live}=await import(runtimeDependencyUrl(process.cwd(),'js/ui/examRoster.js','js/services/finance.service.js'));
  const methods=['getExamQuarterView','getExamAutoSelectReadiness','getExamProfilePaymentPresentation','getExamProfilePaymentState',
    'getExamCancellationCheckpoint','examQuarterForMonth','examUnpaidLabel','examWriteHoldMessage','examCancellationHoldMessage'];
  const originals=new Map();
  for(const key of methods){originals.set(key,live[key]);live[key]=f.finance[key].bind(f.finance);}
  const {ExamRoster}=await import(`../../js/ui/examRoster.js?r13a8=${++rosterRun}`);
  const render=()=>ExamRoster.render(f.store.profiles,{branchCount:2});window.renderExamList=render;
  return {ExamRoster,render,checkboxes,ids:()=>ExamRoster.getSelection().ids,restore(){for(const [k,v] of originals)live[k]=v;}};
}

// 01 positive receipt displays Paid before global readiness
{
  const f=await fixture(1,failExpense);f.authority.fullAuthorityComplete=false;await f.read();
  assert.equal(f.ready().reason,'profiles-loading');assert.equal(f.display('p-0001').state,'PAID');assert.equal(f.display('p-0001').label,'Đã nộp');
  pass('01 positive receipt displays Paid before global readiness');
}
// 02 unknown row displays Verifying while payment source incomplete
{
  const f=await fixture(0,sourceFail);addProfile(f,'unknown');await f.read();
  assert.equal(f.display('unknown').state,'VERIFYING');pass('02 unknown row displays Verifying while payment source incomplete');
}
// 03 unknown row becomes Unpaid after payment source complete
{
  const f=await fixture(0,failExpense);addProfile(f,'unknown');await f.read();
  assert.equal(f.display('unknown').state,'UNPAID');assert.equal(f.display('unknown').label,'Chưa đóng phí');
  pass('03 unknown row becomes Unpaid after payment source complete');
}
// 04 payment source complete + Profiles complete => readiness ready
{
  const f=await fixture(1,failExpense);await f.read();assert.equal(f.ready().ready,true);pass('04 payment source complete + Profiles complete => readiness ready');
}
// 05 quarter-first then profiles => auto enable from RAM projection
{
  const f=await fixture(1,failExpense);f.authority.fullAuthorityComplete=false;await f.read();assert.equal(f.ready().ready,false);
  const reads=f.mock.ops.length;f.authority.fullAuthorityComplete=true;f.authority.authoritySnapshotVersion++;f.project();
  assert.equal(f.ready().ready,true);assert.equal(f.mock.ops.length,reads);pass('05 quarter-first then profiles => auto enable');
}
// 06 profiles-first then quarter => auto enable
{
  const f=await fixture(1,failExpense);assert.equal(f.ready().reason,'quarter-loading');await f.read();assert.equal(f.ready().ready,true);pass('06 profiles-first then quarter => auto enable');
}
// 07 all-belts remains clickable; belt validation moved to click contract in R13-A9R2
{
  const app=fs.readFileSync(`${source}/app.js`,'utf8');const block=app.split('function getExamAutoSelectActionState()')[1].split('function renderExamAutoSelectAction')[0];
  assert.match(block,/if \(!belt\).*enabled:true.*hardDisabled:false/s);pass('07 all-belts remains clickable');
}
// 08 selected belt does not depend on global readiness
{
  const app=fs.readFileSync(`${source}/app.js`,'utf8');const block=app.split('function getExamAutoSelectActionState()')[1].split('function renderExamAutoSelectAction')[0];
  assert.doesNotMatch(block,/getExamAutoSelectReadiness\(\)|verifiedComplete/);assert.match(block,/getExamProfilePaymentPresentation/);
  pass('08 selected belt interactive without readiness');
}
// 09-13 real roster lifecycle + zero IO
{
  const f=await fixture(3,failExpense);await f.read();const r=await mountRoster(f);
  try{
    r.render();const before=f.mock.ops.length;assert.equal(r.ExamRoster.selectPaid(),true);assert.deepEqual(r.ids(),['p-0001','p-0002','p-0003']);
    r.render();assert.deepEqual(r.ids(),['p-0001','p-0002','p-0003']);pass('09 selection survives render');
    const selection=r.ExamRoster.getSelection();assert.equal(selection.canUse(selection.ids),true);pass('10 selection canUse stays true');
    assert.equal(f.mock.ops.length,before);pass('12 zero read click');pass('13 zero write click');
    const old=selection;f.seed[0].examTargetBelt='Đai đỏ - Cấp 4';await f.read({refresh:true});r.render();
    assert.equal(old.canUse(old.ids),false);pass('11 payment mutation invalidates paid selection');
  }finally{r.restore();}
}
// 14 no new listener / reader owner
{
  const service=fs.readFileSync(`${source}/js/services/finance.service.js`,'utf8');
  const builderStart=service.indexOf('function _publishExamProfilePaymentEvidence');
  const builderEnd=service.indexOf('function _publishExamAutoSelectEvidence', builderStart);
  const getterStart=service.indexOf('getExamProfilePaymentPresentation()');
  const getterEnd=service.indexOf('getExamAutoSelectReadiness()', getterStart);
  assert.ok(builderStart >= 0 && builderEnd > builderStart && getterStart >= 0 && getterEnd > getterStart);
  const added=`${service.slice(builderStart,builderEnd)}
${service.slice(getterStart,getterEnd)}`;
  assert.doesNotMatch(added,/\bonSnapshot\s*\(/);
  assert.doesNotMatch(added,/\bgetDocs(?:FromServer)?\s*\(/);
  assert.doesNotMatch(added,/\bgetDoc(?:FromServer)?\s*\(/);
  assert.doesNotMatch(added,/\bgetCountFromServer\s*\(/);
  pass('14 no new listener or profile reader');
}
console.log(`R13-A8 EXAM RUNTIME PASS ${passed}/14`);
