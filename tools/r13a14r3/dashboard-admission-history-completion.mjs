import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2]||'.');
const {verifyR13ACurrentCandidateTest}=await import('../r13a-current-test/r13a2c-candidate-authority.mjs');
verifyR13ACurrentCandidateTest(root, import.meta.url);
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const elements=new Map();
function el(id){ if(!elements.has(id)) elements.set(id,{id,value:id==='filterMonth'?'2026-12':'',innerHTML:'',innerText:'',textContent:'',dataset:{},querySelector:()=>null,insertAdjacentHTML(_p,h){this.innerHTML=h+this.innerHTML;}}); return elements.get(id); }
globalThis.document={getElementById:el,querySelector:s=>s==='.tab-content.active'?{id:'tab_dashboard'}:null,querySelectorAll:()=>[]};
globalThis.localStorage={_m:new Map(),getItem(k){return this._m.get(k)||null},setItem(k,v){this._m.set(k,String(v))},removeItem(k){this._m.delete(k)}};
window.PerformanceMonitor={markStart:()=>null,markEnd:()=>{}};
window.classifyProfileStatus=p=>String(p?.status||'active').toLowerCase();
window.getRecentMonths=(_m,n)=>['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'].slice(6-n);
window.formatMonthLabel=m=>m;
window.recordFirestoreReadAttribution=()=>{};
window.renderDashboardCharts=()=>{};
window.userRole='admin';
const CLUB='club-r13a14r3', UID='admin', db={name:'db'};
window.__verifiedAuthContextState={ready:true,uid:UID,role:'admin',clubId:CLUB,generation:1,sessionEpoch:1,authGeneration:1,branchGeneration:1};
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,authorityClubId:CLUB,activeOwnerUid:UID});
window.getCanonicalTransactionReadMode=()=> 'legacy';
window.__receiptSettingsAuthority={ready:false};

await import(pathToFileURL(path.join(root,'js/core/transactionCanonicalBoundary.js')).href+'?r13a14r3=1');
const mh=await import(pathToFileURL(path.join(root,'js/utils/monthlyHelpers.js')).href+'?r13a14r3=1');

let pass=0, fail=0;
async function test(name,fn){try{await fn();pass++;console.log('PASS',name)}catch(e){fail++;console.error('FAIL',name,e.stack||e.message)}}
const months=['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'];
const adm=(id,profileId,date,extra={})=>({id,profileId,date,txMonth:date.slice(0,7),paymentMonth:date.slice(0,7),packageMonths:[date.slice(0,7)],accountingMonths:[date.slice(0,7)],receiptType:'Thu nhập học',type:'Thu nhập học',amount:0,branch:'CS1',...extra});

await test('01 R13-A14R2 authority remains 30/30-compatible primitives',()=>{const x=mh.resolveStudentAdmissionEvidence({profileName:'A',profile:{admissionDate:'2026-08-05'},windowMonths:months});assert.equal(x.status,'EXACT_DATE')});
await test('02 no unresolved profile requires no history evidence',()=>{const p=mh.buildDashboardAdmissionHistory({profiles:{A:{admissionDate:'2026-08-05'}},months,admissionTransactions:[]});assert.equal(p.unresolvedCount,0);assert.equal(p.months['2026-08'].newMembers,1)});
await test('03 deleted profile explicit stable admission event counted',()=>{const p=mh.buildDashboardAdmissionHistory({profiles:{},months,admissionTransactions:[adm('t1','deleted-A','2026-09-01')]});assert.equal(p.months['2026-09'].newMembers,1);assert.equal(p.orphanAdmissionParticipants,1);assert.equal(p.orphanAdmissionByParticipant['orphan:deleted-A'].participantKind,'ORPHAN_ADMISSION_EVENT')});
await test('04 current profile + same transaction dedupes participant',()=>{const p=mh.buildDashboardAdmissionHistory({profiles:{A:{profileId:'A',admissionDate:'2026-08-05'}},months,admissionTransactions:[adm('t1','A','2026-08-05')]});assert.equal(p.months['2026-08'].newMembers,1);assert.equal(p.orphanAdmissionParticipants,0)});
await test('05 orphan without stable id is not counted and scopes exact month',()=>{const tx={id:'name-only',date:'2026-10-02',receiptType:'Thu nhập học',studentName:'Duplicate Name'};const p=mh.buildDashboardAdmissionHistory({profiles:{},months,admissionTransactions:[tx]});assert.equal(p.months['2026-10'].newMembers,0);assert.equal(p.months['2026-10'].newComplete,false);assert.equal(p.orphanIdentityUnresolved,1);assert.equal(p.unresolvedInWindow,1)});
await test('06 exact profile date before window normalizes PRE_WINDOW',()=>{const x=mh.resolveStudentAdmissionEvidence({profileName:'A',profile:{admissionDate:'2026-05-15'},windowMonths:months});assert.equal(x.status,'PRE_WINDOW');assert.equal(x.dayKnown,true)});
await test('07 orphan admission transaction before window is PRE_WINDOW',()=>{const p=mh.buildDashboardAdmissionHistory({profiles:{},months,admissionTransactions:[adm('old','deleted-old','2026-05-10')]});assert.equal(p.preWindowCount,1);assert(months.every(m=>p.months[m].newComplete))});
await test('08 conflict affects only its two months',()=>{const p=mh.buildDashboardAdmissionHistory({profiles:{A:{profileId:'A',admissionDate:'2026-08-05'}},months,admissionTransactions:[adm('c','A','2026-09-01')]});assert.equal(p.conflictCount,1);assert.equal(p.months['2026-08'].newComplete,false);assert.equal(p.months['2026-09'].newComplete,false);for(const m of ['2026-07','2026-10','2026-11','2026-12'])assert.equal(p.months[m].newComplete,true)});

function createSdk(dataset){
  const metrics={stats:0,count:0,docs:0,writes:0};
  const where=(field,op,val)=>({kind:'where',field,op,val}); const or=(...xs)=>({kind:'or',xs}); const orderBy=(field,dir)=>({kind:'orderBy',field,dir}); const limit=n=>({kind:'limit',n}); const startAfter=doc=>({kind:'startAfter',doc});
  const collection=(...parts)=>({kind:'collection',path:parts.slice(1).join('/'),parent:{id:CLUB}});
  const doc=(...parts)=>({kind:'doc',path:parts.slice(1).join('/'),month:String(parts.at(-1)||'').replace('_','-')});
  const query=(ref,...clauses)=>({ref,clauses});
  const match=(row,c)=>{if(c.kind==='or')return c.xs.some(x=>match(row,x));if(c.kind!=='where')return true;const v=row[c.field];if(c.op==='==')return v===c.val;if(c.op==='>=')return String(v)>=String(c.val);if(c.op==='<=')return String(v)<=String(c.val);if(c.op==='array-contains')return Array.isArray(v)&&v.includes(c.val);if(c.op==='array-contains-any')return Array.isArray(v)&&c.val.some(x=>v.includes(x));return true};
  const filtered=q=>{let arr=dataset.filter(r=>(q.clauses||[]).filter(c=>c.kind==='where'||c.kind==='or').every(c=>match(r,c)));const ob=(q.clauses||[]).find(c=>c.kind==='orderBy');if(ob)arr=arr.slice().sort((a,b)=>ob.dir==='desc'?String(b[ob.field]).localeCompare(String(a[ob.field])):String(a[ob.field]).localeCompare(String(b[ob.field])));const sa=(q.clauses||[]).find(c=>c.kind==='startAfter');if(sa){const i=arr.findIndex(x=>x.id===sa.doc.id);if(i>=0)arr=arr.slice(i+1)}const lim=(q.clauses||[]).find(c=>c.kind==='limit');if(lim)arr=arr.slice(0,lim.n);return arr};
  const snap=arr=>({docs:arr.map(r=>({id:r.id,data:()=>({...r}),ref:{path:`clubs/${CLUB}/transactions/${r.id}`}})),size:arr.length,empty:arr.length===0,metadata:{fromCache:false,hasPendingWrites:false}});
  const statsSnap=ref=>({exists:()=>true,data:()=>({income:{total:100000},expense:{total:10000},members:{active:3},txCount:0,updatedAt:{seconds:2000000000}}),metadata:{fromCache:false,hasPendingWrites:false},id:ref.month});
  const sdk={collection,doc,query,where,or,orderBy,limit,startAfter,
    getDocFromServer:async ref=>{metrics.stats++;return statsSnap(ref)},getDoc:async ref=>{metrics.stats++;return statsSnap(ref)},
    getCountFromServer:async q=>{metrics.count++;return{data:()=>({count:filtered(q).length})}},
    getDocsFromServer:async q=>{const a=filtered(q);metrics.docs+=a.length;return snap(a)},getDocs:async q=>{const a=filtered(q);metrics.docs+=a.length;return snap(a)},
    setDoc:async()=>{metrics.writes++},updateDoc:async()=>{metrics.writes++},
  }; return {sdk,metrics};
}

await test('09 finance stats complete still triggers admission history recovery',async()=>{
  const dataset=[adm('hist-A','A','2026-08-05'),adm('hist-deleted','deleted-B','2026-09-01')]; const fake=createSdk(dataset); window._fb_init=fake.sdk;
  window.__store={db,clubId:CLUB,currentClubId:CLUB,currentUser:{uid:UID},uid:UID,userRole:'admin',selectedMonth:'2026-12',profiles:{A:{}},transactions:[],clubConfig:{}};
  const dash=await import(pathToFileURL(path.join(root,'js/modules/dashboard.js')).href+'?r13a14r3=completion');
  const out=await dash.fetchHistoricalDashboardFallback('2026-12','r13a14r3-test',{force:true});
  const snap=dash.getDashboardCanonicalStatsSnapshot('2026-12');
  assert.equal(snap.monthStats['2026-08'].newMembers,1);
  assert.equal(snap.monthStats['2026-08'].coverage.newMembers,true);
  assert.equal(snap.monthStats['2026-09'].newMembers,1);
  assert.equal(Number(snap.memberHistory?.orphanAdmissionParticipants||0),1);
  assert.equal(Number(snap.memberHistory?.unresolvedCount||0),0);
  assert.equal(snap.memberHistory?.historyRecoveryUsed,true);
  assert(fake.metrics.docs>0);
  assert.equal(fake.metrics.writes,0);
  assert(out);
});

await test('10 initial unresolved becomes exact after historical rows',()=>{const a=mh.buildDashboardAdmissionHistory({profiles:{A:{}},months,admissionTransactions:[]});assert.equal(a.unresolvedCount,1);const b=mh.buildDashboardAdmissionHistory({profiles:{A:{}},months,admissionTransactions:[adm('x','A','2026-08-05')]});assert.equal(b.unresolvedCount,0);assert.equal(b.months['2026-08'].newMembers,1)});
await test('11 no new listener or per-profile admission query',()=>{const src=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');const slice=src.slice(src.indexOf('// R13-A14R3 phase 1'),src.indexOf('const income = Array',src.indexOf('// R13-A14R3 phase 1')));assert.doesNotMatch(slice,/onSnapshot\s*\(/);assert.doesNotMatch(slice,/profileId\s*==/);assert.match(slice,/_loadSparkHistoricalTransactions/)});
await test('12 one history owner / peak one contract',()=>{const src=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');assert.match(src,/if \(_sparkHistoryInFlight\.has\(key\)\)/);assert.match(src,/dashboardHistoryFlightPeak = Math\.max/)});
await test('13 diagnostics expose participant union and unresolved scopes',()=>{const src=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');for(const k of ['CURRENT_PROFILE_PARTICIPANTS','ORPHAN_ADMISSION_PARTICIPANTS','UNRESOLVED_IN_WINDOW','UNRESOLVED_UNSCOPED','HISTORY_RECOVERY_USED'])assert(src.includes(k))});
await test('14 repair plan includes only unresolved/conflict/orphan identity classes',()=>{const src=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');assert.match(src,/ORPHAN_IDENTITY_UNRESOLVED/);assert.match(src,/ev\?\.status === 'CONFLICT' \|\| ev\?\.status === 'UNRESOLVED'/)});

console.log(`R13-A14R3 ADMISSION HISTORY COMPLETION ${fail?'FAIL':'PASS'} ${pass}/${pass+fail}`);
if(fail)process.exitCode=1;
