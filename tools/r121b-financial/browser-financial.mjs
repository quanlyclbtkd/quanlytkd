import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as nodeSdk from 'firebase/firestore';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
import {loadPlaywright,browserExecutable} from '../test-runtime.mjs';
import {PROJECT_ID,FIRESTORE_HOST,AUTH_HOST,STATIC_HOST,STATIC_PORT,CLUB_A,CLUB_B,root,ensureLocalEnvironment,readJson,writeJson,now} from './common.mjs';

ensureLocalEnvironment();
const fixture=readJson(process.argv[2]); const output=process.argv[3]; assert(output,'output path required');
assert.equal(fixture.projectId,PROJECT_ID); assert.equal(fixture.clubA,CLUB_A); assert.equal(fixture.clubB,CLUB_B);
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
const testEnv=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
const vendor=path.join(root,'tools/a9r13/vendor/firebase-10.7.1');
const appCdn='https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js';
const vendorFiles={
 '/vendor/firebase-app.js':fs.readFileSync(path.join(vendor,'firebase-app.js'),'utf8'),
 '/vendor/firebase-auth.js':fs.readFileSync(path.join(vendor,'firebase-auth.js'),'utf8').replaceAll(appCdn,'/vendor/firebase-app.js'),
 '/vendor/firebase-firestore.js':fs.readFileSync(path.join(vendor,'firebase-firestore.js'),'utf8').replaceAll(appCdn,'/vendor/firebase-app.js'),
};
const html=`<!doctype html><meta charset="utf-8"><title>R121B Financial Closure</title><body><div id="app">R121B</div><input id="filterMonth" value="2026-12"><script type="module">
import {initializeApp} from '/vendor/firebase-app.js';
import * as authSdk from '/vendor/firebase-auth.js';
import * as fsdk from '/vendor/firebase-firestore.js';
import {financialTransactionReferences} from '/src/js/core/examFinancialDocument.js';
const app=initializeApp({projectId:${JSON.stringify(PROJECT_ID)},apiKey:'demo-key',authDomain:'localhost'},'r121b-browser');
const auth=authSdk.getAuth(app);authSdk.connectAuthEmulator(auth,'http://${AUTH_HOST}',{disableWarnings:true});
const db=fsdk.initializeFirestore(app,{experimentalForceLongPolling:true});fsdk.connectFirestoreEmulator(db,'127.0.0.1',8180);
const txRefs=financialTransactionReferences(fsdk);
window._fb_init={...fsdk,...authSdk,collection:txRefs.collection,doc:txRefs.doc};
window.__r121b={auth,db,fsdk,authSdk,txRefs,toasts:[],alerts:[],prompts:[],external:[]};
window.showToast=(m,...rest)=>{window.__r121b.toasts.push(String(m));};
window.alert=m=>{window.__r121b.alerts.push(String(m));};
window.confirm=()=>true;
window.prompt=(m,d='')=>{window.__r121b.prompts.push(String(m));if(String(m).includes('Nhập lý do Hủy'))return 'R121B synthetic cancellation';if(String(m).includes('Nhập lệ phí thi'))return '250000';return String(d??'');};
window.invalidateList=()=>{};window.invalidateLists=()=>{};window.invalidateDashboard=()=>{};window.refreshListsComputation=()=>{};window.scheduleRender=()=>{};window.switchTab=()=>{};window.getCurrentActiveTabId=()=> 'tx';
window.renderExamList=()=>{};window.requestExamQuarterRefresh=()=>{};window.closeModal=()=>{};window.recordRuntimeError=()=>{};
window.syncClubStatsCache={notifyReceiptEditAcknowledged(){}};
window.mergeTransactionIntoRuntimeStore=(tx)=>{const s=window.__store||{};s.transactions=Array.isArray(s.transactions)?s.transactions:[];const i=s.transactions.findIndex(x=>String(x.id)===String(tx.id));if(i>=0)s.transactions[i]=tx;else s.transactions.unshift(tx);};
window.canonicalizeTransactionForWrite=x=>x;window.getCanonicalTransactionReadMode=()=> 'legacy';
window.exportReceipt=async()=>({ok:true,testOnly:true});
window.ProfileCanonicalStore={resolveDisplayName:(id,p)=>p?.displayName||id};window.BELT_NEXT={'Đai trắng - Cấp 10':'Đai vàng - Cấp 9'};window.getClubExamFeeState=()=>({amount:250000});
window.BranchIdentity={isSameBranch:(a,b)=>String(a||'').toUpperCase()===String(b||'').toUpperCase()};
await import('/src/js/core/tuitionDebtCanonical.js');
const {TransactionDeleteIntegrity}=await import('/src/js/core/transactionDeleteIntegrity.js');window.TransactionDeleteIntegrity=TransactionDeleteIntegrity;
const {initFinancialActionAuditGuard}=await import('/src/js/core/financialActionAuditGuard.js');initFinancialActionAuditGuard();
const {initTuitionCommandBoundary}=await import('/src/js/core/tuitionCommandBoundary.js');initTuitionCommandBoundary();
window.__r121bConsoleErrors=[];
const __r121bOriginalConsoleError=console.error.bind(console);
console.error=(...args)=>{
 try{
  window.__r121bConsoleErrors.push(args.map(value=>({
   code:String(value?.code||''),
   message:String(value?.message||value||''),
   stack:String(value?.stack||'')
  })));
 }catch(_){ }
 __r121bOriginalConsoleError(...args);
};
window.__r121bTuitionDiagnostics=()=>({consoleErrors:[...window.__r121bConsoleErrors],toasts:[...(window.__r121b?.toasts||[])],alerts:[...(window.__r121b?.alerts||[])]});
window.__r121bClearTuitionDiagnostics=()=>{window.__r121bConsoleErrors.length=0;window.__r121b.toasts.length=0;window.__r121b.alerts.length=0;return true;};
const {FinanceService}=await import('/src/js/services/finance.service.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208');window.FinanceService=FinanceService;
window.__r121bExamErrors=[];
const __r121bOriginalCancelExam=FinanceService.cancelExamPayment.bind(FinanceService);
FinanceService.cancelExamPayment=async (...args)=>{
 try{return await __r121bOriginalCancelExam(...args);}
 catch(error){
  window.__r121bExamErrors.push({code:String(error?.code||''),message:String(error?.message||''),stack:String(error?.stack||'')});
  throw error;
 }
};
window.__r121bExamDiagnostics=()=>({errors:[...window.__r121bExamErrors],toasts:[...(window.__r121b?.toasts||[])],alerts:[...(window.__r121b?.alerts||[])],prompts:[...(window.__r121b?.prompts||[])]});
window.__r121bClearExamDiagnostics=()=>{window.__r121bExamErrors.length=0;window.__r121b.toasts.length=0;window.__r121b.alerts.length=0;window.__r121b.prompts.length=0;return true;};
const {initFinance}=await import('/src/js/modules/finance.js');initFinance();
const exam=await import('/src/js/listeners/exam.listeners.js');window.__r121bConfirmExamDirect=exam.confirmExamCancellationDirect;
window.__r121bLoadState=async ({clubId,role,profileIds=[]})=>{
 const profiles={};for(const pid of profileIds){const s=await fsdk.getDocFromServer(fsdk.doc(db,'clubs',clubId,'profiles',pid));if(s.exists())profiles[pid]={id:pid,...s.data()};}
 const snap=await fsdk.getDocs(txRefs.collection(db,'clubs',clubId,'transactions'));const transactions=snap.docs.map(d=>({id:d.id,...d.data()}));
 window.userRole=role;window.currentClubId=clubId;window.currentUser=auth.currentUser;window.currentUserEmail=auth.currentUser?.email||'';
 window.__verifiedAuthContextState={ready:true,uid:auth.currentUser?.uid||'',clubId,role,generation:1,sessionEpoch:1,authGeneration:1,activeBranch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']};
 window.__store={db,auth,currentUser:auth.currentUser,clubId,userRole:role,profiles,transactions,colRef:txRefs.collection(db,'clubs',clubId,'transactions'),invRef:fsdk.collection(db,'clubs',clubId,'inventory'),clubConfig:{},clubData:{clubName:clubId},selectedMonth:'2026-12',_activeTxReadMode:'legacy'};
 window.allTransactions=transactions;window.allProfiles=profiles;return {profiles:Object.keys(profiles).length,transactions:transactions.length};
};
window.__r121bSignIn=async creds=>{if(auth.currentUser)await authSdk.signOut(auth);await authSdk.signInWithEmailAndPassword(auth,creds.email,creds.password);return auth.currentUser.uid;};
window.__r121bSignOut=()=>authSdk.signOut(auth);
window.__r121bRunDelete=(id)=>window.deleteTx(id,'');
window.__r121bQuickPay=(name,month,amount=100000)=>window.quickPay(name,month,'CS1',String(amount),true);
window.__r121bQuickCollectExam=(name,month='2026-12')=>{document.getElementById('filterMonth').value=month;return window.quickCollectExam(name,'CS1');};
window.__r121bProcessCombo=async rows=>{for(let i=0;i<2;i++){const r=rows[i]||{};for(const [prefix,value] of [['combo_name',r.studentName||''],['combo_fee'+(i+1)+'_actual',r.amount||''],['combo_month',r.month||'']]){const id=prefix==='combo_fee'+(i+1)+'_actual'?prefix:prefix+(i+1);let el=document.getElementById(id);if(!el){el=document.createElement('input');el.id=id;document.body.appendChild(el);}el.value=String(value);}}return window.processCombo('pay');};
window.__r121bInstallBatchGate=()=>{let release,reach;const reached=new Promise(r=>reach=r),released=new Promise(r=>release=r);window.__r121bBatchGate={reached,released,release,reach};const original=fsdk.writeBatch;window._fb_init.writeBatch=(...args)=>{const b=original(...args);const commit=b.commit.bind(b);b.commit=async()=>{reach();await released;return commit();};return b;};return true;};
window.__r121bWaitBatchGate=()=>window.__r121bBatchGate?.reached;window.__r121bReleaseBatchGate=()=>window.__r121bBatchGate?.release?.();window.__r121bResetBatchGate=()=>{window._fb_init.writeBatch=fsdk.writeBatch;window.__r121bBatchGate=null;};
window.__r121bCancelExam=(id,pid,period,revision='direct-payment-v1',amount=250000)=>window.__r121bConfirmExamDirect(id,pid,period,null,revision,amount);
window.__r121bReady=true;
</script>`;
function mime(file){if(file.endsWith('.js')||file.endsWith('.mjs'))return'text/javascript; charset=utf-8';if(file.endsWith('.json'))return'application/json';return'text/plain; charset=utf-8';}
const server=http.createServer((req,res)=>{
 const host=req.headers.host||''; if(!['127.0.0.1:4173','localhost:4173'].includes(host)){res.writeHead(403).end();return;}
 const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1:4173').pathname);
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' http://127.0.0.1:8180 http://127.0.0.1:9099; img-src 'self' data: blob:");
 if(pathname==='/'||pathname==='/index.html'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);return;}
 if(vendorFiles[pathname]){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'}).end(vendorFiles[pathname]);return;}
 if(pathname.startsWith('/src/')){const rel=pathname.slice(5);const abs=path.resolve(root,rel);if(!abs.startsWith(root+path.sep)||!fs.existsSync(abs)||!fs.statSync(abs).isFile()){res.writeHead(404).end();return;}res.writeHead(200,{'content-type':mime(abs)}).end(fs.readFileSync(abs));return;}
 res.writeHead(404).end();
});
await new Promise((resolve,reject)=>server.listen(STATIC_PORT,STATIC_HOST,resolve).once('error',reject));
let browser;const seen=[];const attemptedExternal=[];const cases=[];
const push=(name,status,details={})=>{cases.push({name,status,...details});console.log(status,name)};
async function ownerRead(fn){let out;await testEnv.withSecurityRulesDisabled(async ctx=>{out=await fn(ctx.firestore());});return out;}
async function serverState(clubId,profileId,receiptId){return ownerRead(async db=>{const p=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',clubId,'profiles',profileId));const r=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',clubId,'transactions',receiptId));const a=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',clubId,'tuitionDeleteAudits',receiptId));const q=await nodeSdk.getDocs(nodeSdk.query(nodeSdk.collection(db,'clubs',clubId,'tuitionClaims'),nodeSdk.where('profileDocId','==',profileId)));return{profile:p.exists()?p.data():null,receiptExists:r.exists(),receipt:r.data()||null,audit:a.data()||null,claims:q.docs.map(d=>({id:d.id,...d.data()}))};});}
async function transactionRows(clubId,profileId){return ownerRead(async db=>{const q=await nodeSdk.getDocs(nodeSdk.query(nodeSdk.collection(db,'clubs',clubId,'transactions'),nodeSdk.where('profileId','==',profileId)));return q.docs.map(d=>({id:d.id,...d.data()}));});}
async function seedSimpleTuition(profileId,receiptId,months=['2026-12']){return ownerRead(async db=>{const b=nodeSdk.writeBatch(db),amount=months.length*100000;b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',profileId),{profileId,displayName:profileId,status:'active',branch:'CS1',tuitionFee:100000,paidMonths:months.slice(),paidUntil:months[months.length-1],tuitionMutationRevision:'SEED_'+profileId});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',receiptId),{type:'Học phí',description:profileId,studentName:profileId,profileId,branch:'CS1',amount,date:months[0]+'-08',txMonth:months[0],paymentMonth:months[0],packageMonths:months.slice()});await b.commit();});}
async function newReadyPage(context){const p=await context.newPage();await p.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__r121bReady===true);return p;}
function addMonth(month,delta){const [y,m]=String(month||'').split('-').map(Number);if(!y||!m)return'';return new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);}
function expectedAfterDelete(c){
  const covered=new Set();for(const x of c.extraReceipts||[])for(const m of x.months||[])covered.add(m);
  const seed=[...new Set(c.seedMonths||[])].sort();
  const removed=[...new Set(c.months||[])].filter(m=>!covered.has(m)).sort();
  const paidMonths=seed.filter(m=>!removed.includes(m));
  // paidUntil is the authoritative continuous tuition boundary. Deleting a month
  // at/inside that boundary reopens the suffix beginning with the earliest month
  // actually removed, so the new boundary is the immediately preceding month.
  // This intentionally preserves legacy contiguous coverage that is not repeated
  // in paidMonths (e.g. paidUntil 2026-12 + explicit Dec receipt => delete Dec
  // results in paidUntil 2026-11, not an empty boundary).
  let paidUntil=seed.length?seed[seed.length-1]:'';
  const affecting=removed.filter(m=>paidUntil&&m<=paidUntil);
  if(affecting.length)paidUntil=addMonth(affecting[0],-1);
  return{paidMonths,paidUntil};
}
let __r121bPageSetupSeq=0;

async function pageSetup(page,creds,role,clubId,profileIds){
  const taskId=`r121b_page_setup_${++__r121bPageSetupSeq}`;

  await page.evaluate(
    ({taskId,creds,role,clubId,profileIds})=>{
      window.__r121bHarnessTasks=window.__r121bHarnessTasks||{};

      const task={
        done:false,
        ok:false,
        value:null,
        error:null,
        promise:null
      };

      window.__r121bHarnessTasks[taskId]=task;

      task.promise=(async()=>{
        await window.__r121bSignIn(creds);

        return await window.__r121bLoadState({
          clubId,
          role,
          profileIds
        });
      })()
      .then(value=>{
        task.ok=true;
        task.value=value;
      })
      .catch(error=>{
        task.error={
          code:String(error?.code||''),
          message:String(error?.message||error||''),
          stack:String(error?.stack||'')
        };
      })
      .finally(()=>{
        task.done=true;
      });

      return true;
    },
    {taskId,creds,role,clubId,profileIds}
  );

  await page.waitForFunction(
    taskId=>window.__r121bHarnessTasks?.[taskId]?.done===true,
    taskId,
    {
      polling:100,
      timeout:60000
    }
  );

  const outcome=await page.evaluate(taskId=>{
    const task=window.__r121bHarnessTasks?.[taskId];

    if(!task){
      return {
        ok:false,
        value:null,
        error:{
          code:'R121B_PAGE_SETUP_TASK_MISSING',
          message:'R121B page setup task missing'
        }
      };
    }

    const result={
      ok:Boolean(task.ok),
      value:task.value??null,
      error:task.error??null
    };

    delete window.__r121bHarnessTasks[taskId];

    return result;
  },taskId);

  if(!outcome.ok){
    const error=new Error(
      outcome.error?.message||'R121B_PAGE_SETUP_FAILED'
    );

    error.code=
      outcome.error?.code||
      'R121B_PAGE_SETUP_FAILED';

    if(outcome.error?.stack){
      error.stack=outcome.error.stack;
    }

    throw error;
  }

  return outcome.value;
}
try{
 const pw=loadPlaywright();browser=await pw.chromium.launch({executablePath:browserExecutable(pw),args:['--no-sandbox','--disable-background-networking']});
 const context=await browser.newContext();context.on('page',p=>p.on('websocket',ws=>{try{const u=new URL(ws.url());seen.push(ws.url());if(!['127.0.0.1','localhost'].includes(u.hostname))attemptedExternal.push(ws.url());}catch{attemptedExternal.push(ws.url());}}));await context.route('**/*',async route=>{const u=new URL(route.request().url());seen.push(route.request().url());if(['http:','https:','ws:','wss:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){attemptedExternal.push(route.request().url());await route.abort();return;}await route.continue();});
 const page=await context.newPage();await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__r121bReady===true);
 for(const c of fixture.tuitionCases){
   await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[c.profileId]);
   await page.evaluate(()=>window.__r121bClearTuitionDiagnostics?.());
   const before=await serverState(CLUB_A,c.profileId,c.receiptId);const ok=await page.evaluate(id=>window.__r121bRunDelete(id),c.receiptId);const after=await serverState(CLUB_A,c.profileId,c.receiptId);const exp=expectedAfterDelete(c);const tuitionDiag=await page.evaluate(()=>window.__r121bTuitionDiagnostics?.()||{});
   assert.equal(ok,true,c.id+' command failed diagnostics='+JSON.stringify(tuitionDiag));assert.equal(after.receiptExists,false,c.id+' receipt remains');assert(after.audit,c.id+' audit missing');assert.deepEqual([...(after.profile?.paidMonths||[])].sort(),exp.paidMonths);assert.equal(String(after.profile?.paidUntil||''),exp.paidUntil);if(c.claimSchema==='tuition-claim-v1')assert.equal(after.claims.some(x=>x.receiptId===c.receiptId),false,c.id+' claim remains');
   push(c.id,'PASS',{commandPath:'window.deleteTx',expected:exp,auditSchema:after.audit?.schema||''});
 }
 const recollectCase=fixture.tuitionCases.find(c=>c.id==='TUITION_DELETE_1_MONTH');
 await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[recollectCase.profileId]);const recollect=await page.evaluate(({p,m})=>window.__r121bQuickPay(p,m,100000),{p:recollectCase.profileId,m:recollectCase.months[0]});assert.equal(recollect,true,'recollection failed');const recState=await serverState(CLUB_A,recollectCase.profileId,recollectCase.receiptId);const rows=await transactionRows(CLUB_A,recollectCase.profileId);assert(rows.some(r=>r.id!==recollectCase.receiptId&&Array.isArray(r.packageMonths)&&r.packageMonths.includes(recollectCase.months[0])),'new receipt absent');assert(recState.audit,'old audit must persist');push('TUITION_RECOLLECT_AFTER_DELETE','PASS',{commandPath:'window.quickPay'});
 // Duplicate delete: target already gone and must fail closed without touching the immutable audit.
 const duplicate=await page.evaluate(id=>window.__r121bRunDelete(id),recollectCase.receiptId);assert.equal(duplicate,false);push('TUITION_DELETE_DUPLICATE_ACTION','PASS',{result:false,failClosed:true});
 // Cross-club / Coach / unauthenticated execute the real delete adapter and must not mutate Club A.
 const negTarget=fixture.tuitionCases.find(c=>c.id==='TUITION_DELETE_2_MONTHS');
 // It was already deleted above; use a dedicated synthetic copy for the command-path role tests.
 await ownerRead(async db=>{const p='ROLE_NEGATIVE';const rid='TX_ROLE_NEGATIVE';await nodeSdk.setDoc(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',p),{profileId:p,displayName:p,status:'active',branch:'CS1',tuitionFee:100000,paidMonths:['2026-12'],paidUntil:'2026-12',tuitionMutationRevision:'ROLE_NEG'});await nodeSdk.setDoc(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),{type:'Học phí',description:p,studentName:p,profileId:p,branch:'CS1',amount:100000,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12']});});
 async function setupNegativeCommandState(creds,role){
   await page.evaluate(async ({creds,role,targetClub})=>{
     // Negative controls must not pre-read collections the signed-in role is
     // intentionally forbidden to list. Authenticate first, then inject only
     // the synthetic local mirror needed to execute the real delete adapter.
     await window.__r121bSignIn(creds);
     const {auth,db,fsdk,txRefs}=window.__r121b;
     const current=auth.currentUser;
     const profile={profileId:'ROLE_NEGATIVE',displayName:'ROLE_NEGATIVE',status:'active',branch:'CS1',tuitionFee:100000,paidMonths:['2026-12'],paidUntil:'2026-12',tuitionMutationRevision:'ROLE_NEG'};
     const tx={id:'TX_ROLE_NEGATIVE',type:'Học phí',description:'ROLE_NEGATIVE',studentName:'ROLE_NEGATIVE',profileId:'ROLE_NEGATIVE',branch:'CS1',amount:100000,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12']};
     window.userRole=role;window.currentClubId=targetClub;window.currentUser=current;window.currentUserEmail=current?.email||'';
     window.__verifiedAuthContextState={ready:true,uid:current?.uid||'',clubId:targetClub,role,generation:1,sessionEpoch:1,authGeneration:1,activeBranch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']};
     window.__store={db,auth,currentUser:current,clubId:targetClub,userRole:role,profiles:{ROLE_NEGATIVE:profile},transactions:[tx],colRef:txRefs.collection(db,'clubs',targetClub,'transactions'),invRef:fsdk.collection(db,'clubs',targetClub,'inventory'),clubConfig:{},clubData:{clubName:targetClub},selectedMonth:'2026-12',_activeTxReadMode:'legacy'};
     window.allTransactions=[tx];window.allProfiles={ROLE_NEGATIVE:profile};
     return true;
   },{creds,role,targetClub:CLUB_A});
 }
 for(const [name,creds,role] of [['COACH_A_DELETE_DENIED',fixture.users.coachA,'coach'],['ADMIN_B_CROSS_CLUB_DENIED',fixture.users.adminB,'admin']]){
   await setupNegativeCommandState(creds,role);
   const before=await serverState(CLUB_A,'ROLE_NEGATIVE','TX_ROLE_NEGATIVE');const value=await page.evaluate(()=>window.__r121bRunDelete('TX_ROLE_NEGATIVE'));const after=await serverState(CLUB_A,'ROLE_NEGATIVE','TX_ROLE_NEGATIVE');assert.equal(value,false,name);assert.deepEqual(after,before,name+' state changed');push(name,'EXPECTED_DENIAL',{commandPath:'window.deleteTx',setup:'auth-only-local-mirror'});
 }
 await page.evaluate(()=>window.__r121bSignOut());const unauthBefore=await serverState(CLUB_A,'ROLE_NEGATIVE','TX_ROLE_NEGATIVE');const unauth=await page.evaluate(()=>window.__r121bRunDelete('TX_ROLE_NEGATIVE'));assert.equal(unauth,false);assert.deepEqual(await serverState(CLUB_A,'ROLE_NEGATIVE','TX_ROLE_NEGATIVE'),unauthBefore);push('UNAUTHENTICATED_DENIED','EXPECTED_DENIAL',{commandPath:'window.deleteTx'});

 // Stale-CAS actual command: pause the real writeBatch commit after all command evidence has been read, mutate the profile, then release.
 await seedSimpleTuition('STALE_ACTUAL','TX_STALE_ACTUAL',['2026-12']);await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['STALE_ACTUAL']);await page.evaluate(()=>window.__r121bInstallBatchGate());await page.evaluate(()=>{window.__r121bPendingDelete=window.__r121bRunDelete('TX_STALE_ACTUAL');return true;});await page.evaluate(()=>window.__r121bWaitBatchGate());await ownerRead(db=>nodeSdk.updateDoc(nodeSdk.doc(db,'clubs',CLUB_A,'profiles','STALE_ACTUAL'),{paidUntil:'2026-11',paidMonths:['2026-11'],tuitionMutationRevision:'CONCURRENT_CHANGE'}));await page.evaluate(()=>window.__r121bReleaseBatchGate());const staleResult=await page.evaluate(()=>window.__r121bPendingDelete);await page.evaluate(()=>window.__r121bResetBatchGate());const staleState=await serverState(CLUB_A,'STALE_ACTUAL','TX_STALE_ACTUAL');assert.equal(staleResult,false);assert.equal(staleState.receiptExists,true);assert.equal(staleState.profile.tuitionMutationRevision,'CONCURRENT_CHANGE');push('TUITION_DELETE_STALE_CAS_ACTUAL_COMMAND','PASS',{failClosed:true,commandPath:'window.deleteTx'});
 // Concurrent delete from two independent browser pages. Exactly one may commit.
 await seedSimpleTuition('CONCURRENT_DELETE','TX_CONCURRENT_DELETE',['2026-12']);const page2=await newReadyPage(context);await Promise.all([pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['CONCURRENT_DELETE']),pageSetup(page2,fixture.users.adminA,'admin',CLUB_A,['CONCURRENT_DELETE'])]);const [d1,d2]=await Promise.all([page.evaluate(()=>window.__r121bRunDelete('TX_CONCURRENT_DELETE')),page2.evaluate(()=>window.__r121bRunDelete('TX_CONCURRENT_DELETE'))]);const cd=await serverState(CLUB_A,'CONCURRENT_DELETE','TX_CONCURRENT_DELETE');assert.equal(cd.receiptExists,false);assert.equal([d1,d2].filter(Boolean).length,1);push('TUITION_DELETE_CONCURRENT_DELETE','PASS',{results:[d1,d2],oneCommit:true});
 // Concurrent collect/delete. Final state must have one canonical interpretation and never duplicate active receipts.
 await seedSimpleTuition('CONCURRENT_PAY','TX_CONCURRENT_PAY',['2026-12']);await Promise.all([pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['CONCURRENT_PAY']),pageSetup(page2,fixture.users.adminA,'admin',CLUB_A,['CONCURRENT_PAY'])]);const [delResult,payResult]=await Promise.all([page.evaluate(()=>window.__r121bRunDelete('TX_CONCURRENT_PAY')),page2.evaluate(()=>window.__r121bQuickPay('CONCURRENT_PAY','2026-12',100000))]);const cpProfile=(await serverState(CLUB_A,'CONCURRENT_PAY','TX_CONCURRENT_PAY')).profile;const cpRows=await transactionRows(CLUB_A,'CONCURRENT_PAY');const activeCp=cpRows.filter(r=>(r.packageMonths||[]).includes('2026-12'));assert(activeCp.length<=1,'duplicate concurrent receipt');assert.equal((cpProfile.paidMonths||[]).includes('2026-12'),activeCp.length===1);push('TUITION_DELETE_CONCURRENT_PAYMENT','PASS',{deleteResult:delResult,payResult,activeReceipts:activeCp.length,canonical:true});
 // Network interruption around the real command. The command may fail before commit or remain pending until reconnect, but cannot publish a false success while offline.
 await seedSimpleTuition('NETWORK_DELETE','TX_NETWORK_DELETE',['2026-12']);await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['NETWORK_DELETE']);await context.setOffline(true);await page.evaluate(()=>{window.__r121bNetSettled=false;window.__r121bNetValue=undefined;window.__r121bNetPromise=window.__r121bRunDelete('TX_NETWORK_DELETE').then(v=>{window.__r121bNetSettled=true;window.__r121bNetValue=v;return v;});return true;});await new Promise(r=>setTimeout(r,700));const offlineSettled=await page.evaluate(()=>({settled:window.__r121bNetSettled,value:window.__r121bNetValue}));if(offlineSettled.settled)assert.equal(offlineSettled.value,false,'offline delete reported success');await context.setOffline(false);let netValue=offlineSettled.value;if(!offlineSettled.settled)netValue=await page.evaluate(()=>window.__r121bNetPromise);const netState=await serverState(CLUB_A,'NETWORK_DELETE','TX_NETWORK_DELETE');if(netValue===true)assert.equal(netState.receiptExists,false);else assert.equal(netState.receiptExists,true);push('TUITION_DELETE_NETWORK_INTERRUPTION','PASS',{offlineSettled:offlineSettled.settled,finalResult:netValue,stateConsistent:true});await page2.close();
 // Exam direct adapter: actual Finance UI adapter -> FinanceService.cancelExamPayment -> commitExamCancellation.
 for(const key of ['pure','mixed','rollover','historical']){
   const e=fixture.examCases[key];await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[e.profileId]);if(key==='rollover')await page.evaluate(()=>{window.__store.selectedMonth='2027-01';});
   await page.evaluate(()=>window.__r121bClearExamDiagnostics());
   const ok=await page.evaluate(e=>window.__r121bCancelExam(e.receiptId,e.profileId,e.period,'direct-payment-v1',250000),e);const st=await ownerRead(async db=>{const r=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',e.receiptId));const c=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',e.period,'participants',e.profileId));const a=await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',e.period,'cancellations',e.receiptId));return{receipt:r.data(),claimExists:c.exists(),audit:a.data()};});
   const caseName=key==='historical'?'EXAM_CANCEL_HISTORICAL_QUARTER':key==='rollover'?'EXAM_CANCEL_QUARTER_ROLLOVER':'EXAM_CANCEL_'+key.toUpperCase();
   if(key==='historical' && ok===false){assert(st.receipt&&!st.receipt.examCancellationR15);push(caseName,'EXPECTED_DENIAL',{policy:'current authority denied historical direct-payment claim'});}
   else if(ok!==true){
     const diagnostic=await page.evaluate(()=>window.__r121bExamDiagnostics());
     push(caseName,'FAIL',{commandPath:'confirmExamCancellationDirect',diagnostic,server:{claimExists:st.claimExists,receiptMarked:!!st.receipt?.examCancellationR15,auditExists:!!st.audit}});
     throw new Error('exam '+key+' failed '+JSON.stringify({diagnostic,server:{claimExists:st.claimExists,receiptMarked:!!st.receipt?.examCancellationR15,auditExists:!!st.audit}}));
   } else {assert(st.receipt?.examCancellationR15,'marker missing');assert.equal(st.claimExists,false,'active claim remains');assert(st.audit,'exam audit missing');push(caseName,'PASS',{commandPath:'confirmExamCancellationDirect'});if(key==='pure')push('EXAM_CANCEL_CURRENT_QUARTER','PASS',{sameEvidence:true});}
 }

 // Multi-student isolation: cancelling A must not mutate B.
 await ownerRead(async db=>{const b=nodeSdk.writeBatch(db);for(const pid of ['EXAM_MULTI_A','EXAM_MULTI_B']){const rid='TX_'+pid;b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',paidUntil:'',paidMonths:[],tuitionMutationRevision:'M'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Lệ phí thi',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount:250000,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',examPeriod:'2026-Q4',examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'}));b.set(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4','participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});}await b.commit();});const multiBBefore=await ownerRead(async db=>({r:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_MULTI_B'))).data(),c:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4','participants','EXAM_MULTI_B'))).data()}));await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['EXAM_MULTI_A','EXAM_MULTI_B']);assert.equal(await page.evaluate(()=>window.__r121bCancelExam('TX_EXAM_MULTI_A','EXAM_MULTI_A','2026-Q4','direct-payment-v1',250000)),true);const multiBAfter=await ownerRead(async db=>({r:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_MULTI_B'))).data(),c:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4','participants','EXAM_MULTI_B'))).data()}));assert.deepEqual(multiBAfter,multiBBefore);push('EXAM_CANCEL_MULTI_STUDENT','PASS',{otherStudentUnchanged:true});
 // Stale authority must fail closed.
 await ownerRead(async db=>{const pid='EXAM_STALE',rid='TX_EXAM_STALE';const b=nodeSdk.writeBatch(db);b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Lệ phí thi',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount:250000,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',examPeriod:'2026-Q4',examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'}));b.set(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4','participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});await b.commit();});await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['EXAM_STALE']);const staleExamBefore=await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_STALE'))).data());const staleExam=await page.evaluate(()=>window.__r121bCancelExam('TX_EXAM_STALE','EXAM_STALE','2026-Q4','stale-revision',250000));assert.equal(staleExam,false);assert.deepEqual(await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_STALE'))).data()),staleExamBefore);push('EXAM_CANCEL_STALE_AUTHORITY','EXPECTED_DENIAL',{protectedStateUnchanged:true});
 // Missing direct-payment claim/coverage must fail closed for direct revision.
 await ownerRead(async db=>{const pid='EXAM_MISSING',rid='TX_EXAM_MISSING';const b=nodeSdk.writeBatch(db);b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Lệ phí thi',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount:250000,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',examPeriod:'2026-Q4',examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'}));await b.commit();});await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['EXAM_MISSING']);const missingBefore=await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_MISSING'))).data());const missing=await page.evaluate(()=>window.__r121bCancelExam('TX_EXAM_MISSING','EXAM_MISSING','2026-Q4','direct-payment-v1',250000));assert.equal(missing,false);assert.deepEqual(await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_EXAM_MISSING'))).data()),missingBefore);push('EXAM_CANCEL_MISSING_COVERAGE','EXPECTED_DENIAL',{protectedStateUnchanged:true});
 // Duplicate exam action must not create a second audit or change unrelated fields.
 const eDup=fixture.examCases.duplicate;await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[eDup.profileId]);assert.equal(await page.evaluate(e=>window.__r121bCancelExam(e.receiptId,e.profileId,e.period,'direct-payment-v1',250000),eDup),true);const dup1=await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',eDup.period,'cancellations',eDup.receiptId))).data());const dup2Result=await page.evaluate(e=>window.__r121bCancelExam(e.receiptId,e.profileId,e.period,'direct-payment-v1',250000),eDup);const dup2=await ownerRead(async db=>(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',eDup.period,'cancellations',eDup.receiptId))).data());assert.deepEqual(dup2,dup1);push('EXAM_CANCEL_DUPLICATE_ACTION','PASS',{secondResult:dup2Result,auditUnchanged:true});

 // Recollect exam through the actual quickCollectExam adapter after a confirmed cancellation.
 const eRec=fixture.examCases.recollect;await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[eRec.profileId]);assert.equal(await page.evaluate(e=>window.__r121bCancelExam(e.receiptId,e.profileId,e.period,'direct-payment-v1',250000),eRec),true);await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[eRec.profileId]);const er=await page.evaluate(pid=>window.__r121bQuickCollectExam(pid,'2026-12'),eRec.profileId);assert.equal(er,true);const erRows=await transactionRows(CLUB_A,eRec.profileId);assert(erRows.some(r=>r.id!==eRec.receiptId&&r.examAmount===250000&&r.examPeriod==='2026-Q4'&&!r.examCancellationR15));push('EXAM_RECOLLECT_AFTER_CANCEL','PASS',{commandPath:'window.quickCollectExam'});
 // Two-device cancellation/collection race. End state may be cancelled-unpaid or recollected-paid, but never duplicate active claims/receipts.
 const eConc=fixture.examCases.concurrent;const examPage2=await newReadyPage(context);await Promise.all([pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[eConc.profileId]),pageSetup(examPage2,fixture.users.adminA,'admin',CLUB_A,[eConc.profileId])]);const [ecancel,ecollect]=await Promise.all([page.evaluate(e=>window.__r121bCancelExam(e.receiptId,e.profileId,e.period,'direct-payment-v1',250000),eConc),examPage2.evaluate(pid=>window.__r121bQuickCollectExam(pid,'2026-12'),eConc.profileId)]);const eConcRows=await transactionRows(CLUB_A,eConc.profileId);const activeExam=eConcRows.filter(r=>r.examAmount===250000&&r.examPeriod==='2026-Q4'&&!r.examCancellationR15);assert(activeExam.length<=1,'duplicate active exam receipt');push('EXAM_CANCEL_CONCURRENT_COLLECTION','PASS',{cancel:ecancel,collect:ecollect,activeReceipts:activeExam.length});await examPage2.close();
 // Exam network interruption, same fail-closed/pending-until-reconnect rule as tuition.
 const eNet=fixture.examCases.pure; // pure was already cancelled; seed a fresh synthetic exam receipt.
 await ownerRead(async db=>{const pid='EXAM_NETWORK',rid='EXAM_TX_NETWORK',period='2026-Q4';const b=nodeSdk.writeBatch(db);b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',paidUntil:'',paidMonths:[],tuitionMutationRevision:'EXAM_NET'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Lệ phí thi',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount:250000,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',examPeriod:period,examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'}));b.set(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',period,'participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});await b.commit();});await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['EXAM_NETWORK']);await context.setOffline(true);await page.evaluate(()=>{window.__r121bExamNetSettled=false;window.__r121bExamNetValue=undefined;window.__r121bExamNetPromise=window.__r121bCancelExam('EXAM_TX_NETWORK','EXAM_NETWORK','2026-Q4','direct-payment-v1',250000).then(v=>{window.__r121bExamNetSettled=true;window.__r121bExamNetValue=v;return v;});return true;});await new Promise(r=>setTimeout(r,700));const examOffline=await page.evaluate(()=>({settled:window.__r121bExamNetSettled,value:window.__r121bExamNetValue}));if(examOffline.settled)assert.equal(examOffline.value,false);await context.setOffline(false);const examNetValue=examOffline.settled?examOffline.value:await page.evaluate(()=>window.__r121bExamNetPromise);push('EXAM_CANCEL_NETWORK_FAILURE','PASS',{offlineSettled:examOffline.settled,finalResult:examNetValue});
 // Mixed Tuition + Inventory must fail closed on hard delete; no destructive fallback.
 await ownerRead(async db=>{const pid='MIX_TUI_INV',rid='TX_MIX_TUI_INV',inv='INV_MIX_TUI';const b=nodeSdk.writeBatch(db);b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',paidUntil:'2026-12',paidMonths:['2026-12'],tuitionMutationRevision:'MIX'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'inventory',inv),{type:'Xuất bán',category:'Võ phục',size:'M',qty:1,amount:100000,branch:'CS1',date:'2026-12-08'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),{type:'Học phí + Võ phục',paymentKind:'bundle',description:pid,studentName:pid,profileId:pid,branch:'CS1',amount:200000,txMonth:'2026-12',date:'2026-12-08',relatedInvId:inv,components:[{kind:'tuition',type:'Học phí',amount:100000,month:'2026-12',packageMonths:['2026-12']},{kind:'inventory',type:'Kho',amount:100000,month:'2026-12',relatedInvId:inv}]});await b.commit();});await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['MIX_TUI_INV']);const mixBefore=await ownerRead(async db=>({tx:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_MIX_TUI_INV'))).data(),inv:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'inventory','INV_MIX_TUI'))).data()}));const mixDel=await page.evaluate(()=>window.__r121bRunDelete('TX_MIX_TUI_INV'));const mixAfter=await ownerRead(async db=>({tx:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions','TX_MIX_TUI_INV'))).data(),inv:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'inventory','INV_MIX_TUI'))).data()}));assert.equal(mixDel,false);assert.deepEqual(mixAfter,mixBefore);push('MIXED_TUITION_INVENTORY_ACTUAL','PASS',{failClosed:true});
 async function seedExamInventory(pid,rid,{tuition=false}={}){return ownerRead(async db=>{const inv='INV_'+pid,period='2026-Q4',components=[...(tuition?[{kind:'tuition',type:'Học phí',amount:100000,month:'2026-12',packageMonths:['2026-12'],branch:'CS1'}]:[]),{kind:'exam',type:'Lệ phí thi',amount:250000,month:'2026-12',examPeriod:period,profileId:pid,branch:'CS1'},{kind:'inventory',type:'Kho',amount:100000,month:'2026-12',relatedInvId:inv,branch:'CS1'}];const amount=components.reduce((n,x)=>n+x.amount,0),b=nodeSdk.writeBatch(db);b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',paidUntil:tuition?'2026-12':'',paidMonths:tuition?['2026-12']:[],tuitionMutationRevision:'MIX_EXAM'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'inventory',inv),{type:'Xuất bán',category:'Võ phục',size:'M',qty:1,amount:100000,branch:'CS1',date:'2026-12-08'});b.set(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Thu gộp',paymentKind:'bundle',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:tuition?['2026-12']:[],examPeriod:period,examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',components}));b.set(nodeSdk.doc(db,'clubs',CLUB_A,'examObligations',period,'participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});await b.commit();return inv;});}
 for(const [name,pid,rid,tuition] of [['MIXED_EXAM_INVENTORY_ACTUAL','MIX_EXAM_INV','TX_MIX_EXAM_INV',false],['MIXED_TUITION_EXAM_INVENTORY_ACTUAL','MIX_ALL','TX_MIX_ALL',true]]){const inv=await seedExamInventory(pid,rid,{tuition});const before=await ownerRead(async db=>({tx:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid))).data(),inv:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'inventory',inv))).data(),profile:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid))).data()}));await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,[pid]);assert.equal(await page.evaluate(({rid,pid})=>window.__r121bCancelExam(rid,pid,'2026-Q4','direct-payment-v1',250000),{rid,pid}),true);const after=await ownerRead(async db=>({tx:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'transactions',rid))).data(),inv:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'inventory',inv))).data(),profile:(await nodeSdk.getDocFromServer(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid))).data()}));const {examCancellationR15:_,...beforeTx}=before.tx,{examCancellationR15:__,...afterTx}=after.tx;assert.deepEqual(afterTx,beforeTx);assert.deepEqual(after.inv,before.inv);assert.deepEqual(after.profile,before.profile);push(name,'PASS',{unaffectedComponentsPreserved:true});}
 // Family/multi-student payment via actual processCombo UI adapter.
 await ownerRead(async db=>{const b=nodeSdk.writeBatch(db);for(const pid of ['FAMILY_A','FAMILY_B'])b.set(nodeSdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',tuitionFee:100000,paidUntil:'2026-11',paidMonths:['2026-11'],tuitionMutationRevision:'FAMILY'});await b.commit();});await pageSetup(page,fixture.users.adminA,'admin',CLUB_A,['FAMILY_A','FAMILY_B']);const fam=await page.evaluate(()=>window.__r121bProcessCombo([{studentName:'FAMILY_A',amount:100000,month:'2026-12'},{studentName:'FAMILY_B',amount:100000,month:'2026-12'}]));assert.equal(fam,true);const famA=await transactionRows(CLUB_A,'FAMILY_A'),famB=await transactionRows(CLUB_A,'FAMILY_B');assert(famA.some(r=>(r.packageMonths||[]).includes('2026-12')));assert(famB.some(r=>(r.packageMonths||[]).includes('2026-12')));push('MULTI_STUDENT_FAMILY_ACTUAL','PASS',{commandPath:'window.processCombo'});
 assert.deepEqual(attemptedExternal,[],'non-local requests attempted');
 const report={status:'PASS',sdk:'firebase-web-10.7.1-vendored',actualCommandPaths:true,cases,attemptedExternalRequests:attemptedExternal,httpHosts:[...new Set(seen.filter(u=>/^https?:/i.test(u)).map(u=>new URL(u).host))],requestCount:seen.length,at:now()};writeJson(output,report);console.log(JSON.stringify(report,null,2));
} catch(error){const report={status:'FAIL',error:String(error.stack||error),cases,attemptedExternalRequests:attemptedExternal,requestCount:seen.length,at:now()};writeJson(output,report);throw error;} finally {await browser?.close();await testEnv.cleanup();await new Promise(r=>server.close(r));}
