import { usesQuarterReadOnlyContract, restoreR3Runtime } from '../exam-quarter-r4/scope.mjs';
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';
const ROOT=process.env.ROOT||process.cwd(); const src=fs.readFileSync(path.join(ROOT,'app.js'),'utf8');
const owner = src => {
 const a=src.indexOf('window.cancelExamPayment = async function(txId, studentName) {'); const b=src.indexOf('\n    // ─── Phase 4K-4H: Debug helpers',a); if(a<0||b<a)throw new Error('cancel owner not found');
 return src.slice(a,b);
};
const r4 = usesQuarterReadOnlyContract(ROOT);
const ev={audit:[],invalid:[],render:0,toast:[],service:0};
global.confirm=()=>true;global.alert=()=>{};global.db={};global.currentClubId='A';global.allTransactions=[];
function setCtx(club,gen,seed=true){window.__store.clubId=club;window.currentClubId=club;global.currentClubId=club;window.__verifiedAuthContextState={ready:true,uid:'u',generation:gen,sessionEpoch:1,authGeneration:1};if(seed){window.__store.transactions=[{id:'same-id',type:'Lệ phí thi',amount:250000,studentName:'BStudent'}];window.__store.allTransactions=[...window.__store.transactions];global.allTransactions=[...window.__store.transactions];}}
function ctx(){const a=window.__verifiedAuthContextState;return Object.freeze({clubId:window.__store.clubId,uid:a.uid,generation:a.generation,sessionEpoch:a.sessionEpoch,authGeneration:a.authGeneration})}function current(c){const a=window.__verifiedAuthContextState;return c&&a.ready&&c.clubId===window.__store.clubId&&c.generation===a.generation&&c.uid===a.uid}
global.window={userRole:'admin',__store:{clubId:'A',db:{}},guardFinancialWriteIntent:(a,p)=>({ok:true,clubId:window.__store.clubId,intentId:'intent-'+window.__store.clubId,user:{uid:'u'}}),isFinancialWriteAllowed:x=>x?.ok===true,recordFinancialActionAudit:(a,s,p,o)=>ev.audit.push([window.__store.clubId,s,o?.intent?.clubId||'']),invalidateFinance:r=>ev.invalid.push([window.__store.clubId,'fin']),invalidateDashboard:r=>ev.invalid.push([window.__store.clubId,'dash']),renderExamList:()=>{ev.render++;ev.invalid.push([window.__store.clubId,'render'])},showToast:m=>ev.toast.push([window.__store.clubId,m]),FinanceService:{captureFinancialWriteContext:ctx,isFinancialWriteContextCurrent:current,async cancelExamPayment(tx){ev.service++;setCtx('B',2,true);return{id:tx.id,deleted:true}}}};setCtx('A',1,true);window.__store.transactions=[{id:'same-id',type:'Lệ phí thi',amount:250000,studentName:'AStudent'}];window.__store.allTransactions=[...window.__store.transactions];global.allTransactions=[...window.__store.transactions];
if (r4) {
 let prompts=0, intents=0;
 const originalIntent=window.guardFinancialWriteIntent;
 global.confirm=()=>{prompts++;return true;};
 window.guardFinancialWriteIntent=(...args)=>{intents++;return originalIntent(...args);};
 vm.runInThisContext(owner(src));
 const held=await window.cancelExamPayment('same-id','AStudent');
 if (held!==false || prompts || intents || ev.audit.length || ev.invalid.length || ev.service || ev.render
     || window.__store.clubId!=='A' || window.__store.transactions[0].studentName!=='AStudent' || !ev.toast.length) {
   throw new Error('R4 held cancel produced a financial side effect or lost its explanation');
 }
 console.log('PASS R4 Exam cancel holds before prompt, audit and writes');
 ev.toast.length=0;
}
vm.runInThisContext(owner(r4 ? restoreR3Runtime(ROOT).restored['app.js'] : src));
await window.cancelExamPayment('same-id','AStudent');
const bLocalRemoved=!window.__store.transactions.some(t=>t.id==='same-id'); const bTail=ev.invalid.some(x=>x[0]==='B'); const auditWrong=ev.audit.some(x=>x[0]==='B'&&x[1]!=='before'&&x[2]!=='A');
console.log(JSON.stringify({ev,bLocalRemoved,bTail,auditWrong,remaining:window.__store.transactions},null,2));
const ok=!bLocalRemoved&&!bTail&&!auditWrong&&ev.service===1; console.log(ok?'PASS':'RED','B3_EXAM_CANCEL_POST_ACK_SCOPE');process.exitCode=ok?0:1;
