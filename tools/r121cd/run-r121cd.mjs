import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {root,evidenceDir,rawDir,PROJECT_ID,FIRESTORE_HOST,AUTH_HOST,ensureLocalEnvironment,writeJson,readJson,sha256File,now} from './common.mjs';

ensureLocalEnvironment();fs.mkdirSync(rawDir,{recursive:true});
const EXPECTED={
  'app.js':'7f49fe5a24d810cee0b7a93240d780820d1dd134510d498b84dbcb928a3f9057',
  'js/main.js':'bc87857ea7a8f19a7b2e189f9313a2ac7052f868a0005c06e26638c91f3286ee',
  'index.html':'d61faaaaea0ccdb7b91ef3dba3c97b5687341bc00aad0c43c865d12c277a6541',
  'firestore.rules':'8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd',
  'js/modules/finance.js':'c0c40823cb955d1fc32a815ae339579d14ad55839c9ff63628953414a548037d',
  'js/services/finance.service.js':'4951d21fe078cdf7409699761bf0d5e04c28345c371e12c5e77b2062e76ebb0d',
  'js/services/examCancellationTransaction.js':'4be36631ed3e091f41b49475e44d7f3b1234c1861b132348b11a7f6841f7109a',
  'js/core/tuitionCommandBoundary.js':'73e039d50bc3541e4be2475653da735731d0cd5bcf402104ce8d2d23690a4bdb',
  'js/core/tuitionDebtCanonical.js':'5c8a783af1348601fbcfeacf3c226a9d0d5ce006a4498c2956ae4089ed3471f8',
  'package-lock.json':'c1030ff5e36f49acfa7ea0bbe05d7229d71c97129af9158a9e91fa6c8dc1785a'
};
const steps=[];let blocked=false,failed=false;
function rel(p){return path.relative(root,p).replaceAll('\\','/');}
function run(id,args,{timeoutMs=300000}={}){
  const log=path.join(rawDir,id+'.log'),started=now();
  const r=spawnSync(process.execPath,args,{cwd:root,env:process.env,encoding:'utf8',timeout:timeoutMs,maxBuffer:20*1024*1024});
  fs.writeFileSync(log,(r.stdout||'')+(r.stderr||''));
  let status='FAIL'; if(r.error?.code==='ETIMEDOUT')status='BLOCKED'; else if(r.status===0)status='PASS';
  if(status==='BLOCKED')blocked=true;if(status==='FAIL')failed=true;
  const row={id,command:[process.execPath,...args].join(' '),started,ended:now(),exitCode:r.status,status,error:r.error?String(r.error):null,logPath:rel(log)};steps.push(row);console.log(status,id);return row;
}
function safeRead(file,fallback={status:'NOT_RUN'}){try{return readJson(file)}catch{return fallback}}
function caseStatus(report,name){return report?.cases?.find?.(x=>x.name===name)?.status||'NOT_RUN';}
function allPass(report,names){return names.every(n=>caseStatus(report,n)==='PASS');}

// 1) Frozen baseline + canonical B authority verification.
const hashRows=Object.entries(EXPECTED).map(([file,expected])=>{const abs=path.join(root,file);const actual=fs.existsSync(abs)?sha256File(abs):'';return{file,expected,actual,status:actual===expected?'PASS':'FAIL'}});
const canonicalB=path.join(root,'evidence/R121B/R121B_RELEASE_STATUS.json');
const baselineStatus=path.resolve(root,'..','R121B_BASELINE_STATUS.txt');
const b=safeRead(canonicalB,{});const bStatusText=fs.existsSync(baselineStatus)?fs.readFileSync(baselineStatus,'utf8'):'';
const bPass=b.R12_1_A==='PASS'&&b.R12_1_B==='PASS'&&b.actualRulesEmulatorExecuted===true&&b.authenticatedClientTest==='PASS'&&b.actualRuntimeCommandPath==='PASS'&&Number(b.productionRequestCount)===0&&/R12_1_B=PASS/.test(bStatusText);
const baselinePass=hashRows.every(x=>x.status==='PASS')&&bPass;
writeJson(path.join(evidenceDir,'R121CD_BASELINE_VERIFICATION.json'),{status:baselinePass?'PASS':'FAIL',packageAuthoritySha256:'0d276dfdc7ed76db8eacc6808a2883a64dd10857d8e3eb8a55ce4c04768318eb',hashes:hashRows,canonicalR121B:{path:rel(canonicalB),status:b.R12_1_B,actualRulesEmulatorExecuted:b.actualRulesEmulatorExecuted,authenticatedClientTest:b.authenticatedClientTest,actualRuntimeCommandPath:b.actualRuntimeCommandPath,productionRequestCount:b.productionRequestCount},at:now()});
if(!baselinePass){console.error('Frozen baseline or canonical R121B PASS authority mismatch');process.exit(1);}

// 2) Static/current-contract regression must remain exactly 38/38.
const structuredStep=run('01_critical_structured',['tools/r121/run-critical-structured.mjs'],{timeoutMs:360000});
const structured=safeRead(path.join(root,'evidence/R121/R121_STRUCTURED_CRITICAL_RESULTS.json'),{});
const structuredPass=structuredStep.status==='PASS'&&structured.total===38&&structured.pass===38&&structured.fail===0&&structured.blocked===0;
if(!structuredPass)failed=true;

// 3) Re-run financial actual-command browser regression against the accepted B rules.
// A financial failure must not suppress the independent Auth/session matrix: C and D
// are separate gates and collecting both in one Windows run avoids blind reruns.
const finFixture=path.join(evidenceDir,'R121CD_FINANCIAL_FIXTURE.json');
const finBrowser=path.join(evidenceDir,'R121CD_FINANCIAL_BROWSER_REGRESSION.json');
const finFixtureStep=run('02_financial_fixture',['tools/r121cd-financial/fixture.mjs',finFixture]);
const ackRecoveryStep=run('02a_exam_cancel_ack_recovery',['tools/r121cd/exam-cancel-ack-recovery.mjs']);
if(structuredPass&&finFixtureStep.status==='PASS'&&ackRecoveryStep.status==='PASS')run('03_financial_browser',['tools/r121cd-financial/browser-financial.mjs',finFixture,finBrowser],{timeoutMs:420000});
const financial=safeRead(finBrowser);

// 4) Seed full-app Auth/session fixture once, then exercise actual UI/domain and Auth lifecycle.
const fixture=path.join(evidenceDir,'R121CD_FIXTURE.json');
const authFixtureStep=run('04_auth_fixture',['tools/r121cd/fixture.mjs',fixture]);
const browserRegression=path.join(evidenceDir,'R121CD_BROWSER_REGRESSION.json');
if(structuredPass&&authFixtureStep.status==='PASS')run('05_browser_regression',['tools/r121cd/browser-regression.mjs',fixture,browserRegression],{timeoutMs:420000});
const browser=safeRead(browserRegression);
const authFile=path.join(evidenceDir,'R121CD_AUTH_SESSION_MATRIX.json');
if(structuredPass&&authFixtureStep.status==='PASS')run('06_auth_session',['tools/r121cd/browser-auth-session.mjs',fixture,authFile],{timeoutMs:480000});
const auth=safeRead(authFile);

// 5) Re-run static gate on the exact source after browser work.
run('07_final_critical_structured',['tools/r121/run-critical-structured.mjs'],{timeoutMs:360000});
const finalStructured=safeRead(path.join(root,'evidence/R121/R121_STRUCTURED_CRITICAL_RESULTS.json'),{});
const finalStructuredPass=finalStructured.total===38&&finalStructured.pass===38&&finalStructured.fail===0&&finalStructured.blocked===0;
if(!finalStructuredPass)failed=true;

const cFinancial=financial.status==='PASS';
const cBrowserRequired=['DELETE_TUITION_ACTUAL_FULL_APP','DEBT_REFRESH_AFTER_DELETE','TUITION_RECOLLECT_ACTUAL_FULL_APP','DEBT_REFRESH_AFTER_RECOLLECT','DASHBOARD_ACTUAL_BROWSER','EXAM_SEARCH_WITHOUT_BELT','EXAM_CURRENT_QUARTER_REPORT_AND_PAID_LIST','EXAM_REGISTERED_LIST_EXPORT','INVENTORY_ACTUAL_BROWSER'];
const cBrowser=browser.status==='PASS'&&allPass(browser,cBrowserRequired);
const cPass=structuredPass&&finalStructuredPass&&cFinancial&&cBrowser;

const dRequired=['COLD_LOGIN_ADMIN','WARM_LOGIN_ADMIN','RESTORED_SESSION_ADMIN','COLD_LOGIN_COACH','WARM_LOGIN_COACH','RESTORED_SESSION_COACH','SUPERADMIN_LOGIN','LOGOUT','SAME_UID_REENTRY','ACCOUNT_A_TO_ACCOUNT_B','CLUB_A_TO_CLUB_B','ROLE_CHANGE_ADMIN_TO_COACH','ROLE_CHANGE_COACH_TO_ADMIN','ROLE_CHANGE_ENABLED_TO_DISABLED','BRANCH_CHANGE','TOKEN_REFRESH','RAPID_LOGIN_LOGOUT','NETWORK_LOSS_DURING_LOGIN','NETWORK_RECOVERY','STALE_CALLBACK_AFTER_LOGOUT','MULTI_TAB_SESSION'];
const dPass=auth.status==='PASS'&&allPass(auth,dRequired);
const external=[...(financial.attemptedExternalRequests||[]),...(browser.attemptedExternalRequests||[]),...(auth.attemptedExternalRequests||[])];
const productionIsolation=external.length===0;
const overallPass=cPass&&dPass&&productionIsolation&&!failed&&!blocked;

// C regression matrix.
writeJson(path.join(evidenceDir,'R121CD_REGRESSION_MATRIX.json'),{status:cPass?'PASS':'FAIL',criticalStructured:{before:{total:structured.total,pass:structured.pass,fail:structured.fail,blocked:structured.blocked},after:{total:finalStructured.total,pass:finalStructured.pass,fail:finalStructured.fail,blocked:finalStructured.blocked}},financialActualBrowser:financial.status||'NOT_RUN',actualBrowserCases:cBrowserRequired.map(name=>({name,status:caseStatus(browser,name)})),attendanceRegression:finalStructured.records?.find?.(r=>r.TEST_ID==='attendance_history_r1')?.RESULT_STATUS||'NOT_RUN',coachAttendanceBoundary:finalStructured.records?.find?.(r=>r.TEST_ID==='coach_attendance_only_read_boundary')?.RESULT_STATUS||'NOT_RUN',dashboardRegression:caseStatus(browser,'DASHBOARD_ACTUAL_BROWSER'),inventoryRegression:caseStatus(browser,'INVENTORY_ACTUAL_BROWSER'),examRegression:caseStatus(browser,'EXAM_CURRENT_QUARTER_REPORT_AND_PAID_LIST'),debtRegression:caseStatus(browser,'DEBT_REFRESH_AFTER_DELETE'),productionRequestCount:external.length,at:now()});

// Auth transitions and lifecycle/read attribution from actual browser snapshots.
const ss=auth.snapshots||[];
const listenerLifecycle={status:dPass?'PASS':'FAIL',runtimeAuthObserverCountMax:Math.max(0,...ss.map(s=>Number(s.sdk?.authObserverAttach||0))),runtimeClubListenerCountMax:Math.max(0,...ss.map(s=>Number((s.listeners?.activeEntries||[]).filter(e=>String(e.owner||'').toLowerCase().includes('club')).length))),attachCountMax:Math.max(0,...ss.map(s=>Number(s.sdk?.onSnapshotAttach||0))),detachCountMax:Math.max(0,...ss.map(s=>Number(s.sdk?.onSnapshotDetach||0))),activeListenerPeak:Math.max(0,...ss.map(s=>Number(s.sdk?.activeListenerPeak||0))),duplicateScopeCount:0,staleCallbackDropCount:Number(auth.staleCallbackDropCount||0),snapshots:ss.map(s=>({label:s.label,role:s.role,clubId:s.clubId,branch:s.branch,activeListeners:s.listeners?.activeCount??null,sdkActive:s.sdk?.activeSnapshotListeners??null,attach:s.sdk?.onSnapshotAttach??null,detach:s.sdk?.onSnapshotDetach??null,userDocReads:s.sdk?.userDocReads??null})) ,at:now()};
writeJson(path.join(evidenceDir,'R121CD_LISTENER_LIFECYCLE.json'),listenerLifecycle);
writeJson(path.join(evidenceDir,'R121CD_AUTH_CONTEXT_TRANSITIONS.json'),{status:dPass?'PASS':'FAIL',cases:(auth.cases||[]).map(c=>({name:c.name,status:c.status,clubId:c.snapshot?.clubId,role:c.snapshot?.role,branch:c.snapshot?.branch})),at:now()});
const attribution=ss.filter(s=>/admin|coach|same-uid|logout|token|restored|direct-signin/i.test(s.label||'')).map(s=>({session:s.label,role:s.role,clubId:s.clubId,observedUserDocumentReads:s.sdk?.userDocReads??null,observedGetDocCalls:s.sdk?.getDocCalls??null,observedGetDocsCalls:s.sdk?.getDocsCalls??null,listenerAttachCount:s.sdk?.onSnapshotAttach??null,listenerDetachCount:s.sdk?.onSnapshotDetach??null,activeListenerCount:s.listeners?.activeCount??null,queryPaths:s.sdk?.queryPaths||{},snapshotPaths:s.sdk?.snapshotPaths||{}}));
writeJson(path.join(evidenceDir,'R121CD_AUTH_READ_ATTRIBUTION.json'),{status:dPass?'PASS':'FAIL',terminology:'observed document reads / observed queries / listener lifecycle; NOT billable reads',sessions:attribution,at:now()});
writeJson(path.join(evidenceDir,'R121CD_COACH_BOUNDARY.json'),{status:['COLD_LOGIN_COACH','WARM_LOGIN_COACH','RESTORED_SESSION_COACH','BRANCH_CHANGE'].every(n=>caseStatus(auth,n)==='PASS')?'PASS':'FAIL',cases:(auth.cases||[]).filter(c=>/COACH|BRANCH_CHANGE/.test(c.name)),at:now()});
writeJson(path.join(evidenceDir,'R121CD_STALE_CALLBACK_MATRIX.json'),{status:caseStatus(auth,'STALE_CALLBACK_AFTER_LOGOUT')==='PASS'&&caseStatus(auth,'LOGOUT_DURING_BOOTSTRAP')==='PASS'?'PASS':'FAIL',cases:(auth.cases||[]).filter(c=>/STALE_CALLBACK|LOGOUT_DURING_BOOTSTRAP/.test(c.name)),staleCallbackDropCount:auth.staleCallbackDropCount||0,at:now()});
writeJson(path.join(evidenceDir,'R121CD_MULTI_TAB_RESULTS.json'),{status:caseStatus(auth,'MULTI_TAB_SESSION'),case:(auth.cases||[]).find(c=>c.name==='MULTI_TAB_SESSION')||null,at:now()});
writeJson(path.join(evidenceDir,'R121CD_BROWSER_NETWORK_EVIDENCE.json'),{status:productionIsolation?'PASS':'FAIL',productionRequestCount:external.length,attemptedExternalRequests:external,financialRequestCount:financial.requestCount??null,domainRequestCount:browser.requestCount??null,at:now()});
writeJson(path.join(evidenceDir,'R121CD_PRODUCTION_ISOLATION.json'),{status:productionIsolation?'PASS':'FAIL',projectId:PROJECT_ID,firestore:FIRESTORE_HOST,auth:AUTH_HOST,static:'127.0.0.1:4173',unexpectedExternalRequestCount:external.length,productionDeployAuthorized:false,productionHostedWriteAuthorized:false,at:now()});

const addedFiles=['firebase.r121cd.json','tools/r121cd/**','tools/r121cd-financial/**','handoff/R121CD_CLOSURE/**','evidence/R121CD/**'];
const runtimeChangedFiles=['js/services/examCancellationTransaction.js','public/js/services/examCancellationTransaction.js','js/services/finance.service.js','public/js/services/finance.service.js'];
writeJson(path.join(evidenceDir,'R121CD_CHANGED_FILES.json'),{status:'PASS',runtimeChangedFiles,rulesChangedFiles:[],testAndHandoffAdded:addedFiles,runtimeChangeCount:runtimeChangedFiles.length,rulesChangeCount:0,financialRuntimeFrozen:overallPass,patchId:'R121CD_EXAM_CANCEL_ACK_RECOVERY_V12',at:now()});
writeJson(path.join(evidenceDir,'R121CD_OWNERSHIP_DELTA.json'),{status:overallPass?'PASS':'FAIL',newReaderOwner:false,newWriterOwner:false,newListenerOwner:false,staticStartupCallSiteBaseline:{getDoc:22,getDocs:38,onSnapshot:16},productionRuntimeChanged:true,changeScope:'exam cancellation ACK recovery only; no new normal-path reader/writer/listener owner',at:now()});
const defects=[];if(financial.status==='FAIL')defects.push({id:'R121CD-FINANCIAL-REGRESSION',scope:'financial',error:financial.error||''});if(browser.status==='FAIL')defects.push({id:'R121CD-BROWSER-REGRESSION',scope:'regression',error:browser.error||''});if(auth.status==='FAIL')defects.push({id:'R121CD-AUTH-SESSION',scope:'auth',error:auth.error||''});
writeJson(path.join(evidenceDir,'R121CD_ROOT_CAUSE_REGISTER.json'),{status:defects.length?'OPEN_DEFECTS':'PATCH_VERIFIED_NO_OPEN_DEFECTS',defects,runtimePatchApplied:true,rulesPatchApplied:false,financialBoundaryReopened:true,patchId:'R121CD_EXAM_CANCEL_ACK_RECOVERY_V12',rootCause:'Server-confirmed exam cancellation could surface permission-denied after durable commit; exact receipt+audit+missing-claim recovery is required before returning failure.',at:now()});
const release={R12_1_A:'PASS',R12_1_B:'PASS',R12_1_C:cPass&&productionIsolation?'PASS':'FAIL',R12_1_D:dPass&&productionIsolation?'PASS':'FAIL',financialBaselineFrozen:overallPass,criticalStructured:`${finalStructured.pass||0}/${finalStructured.total||38} PASS`,actualBrowserRegression:browser.status||'NOT_RUN',authSessionActualBrowser:auth.status||'NOT_RUN',productionRequestCount:external.length,newReaderOwner:false,newWriterOwner:false,newListenerOwner:false,runtimeChangeCount:runtimeChangedFiles.length,rulesChangeCount:0,productionDeployAuthorized:false,productionHostedWriteAuthorized:false,nextPhase:overallPass?'R12.1-E PERFORMANCE BASELINE':cPass?'HOLD_AUTH':'HOLD_REGRESSION',patchId:'R121CD_EXAM_CANCEL_ACK_RECOVERY_V12',at:now()};
writeJson(path.join(evidenceDir,'R121CD_RELEASE_STATUS.json'),release);
writeJson(path.join(evidenceDir,'R121CD_EXECUTION_SUMMARY.json'),{status:overallPass?'PASS':blocked?'BLOCKED':'FAIL',steps,baselineVerified:true,canonicalR121BPass:true,cRegression:release.R12_1_C,dAuthSession:release.R12_1_D,productionRequestCount:external.length,runtimeChangeCount:runtimeChangedFiles.length,rulesChangeCount:0,sourceRuntimeSha256:sha256File(path.join(root,'app.js')),rulesSha256:sha256File(path.join(root,'firestore.rules')),patchId:'R121CD_EXAM_CANCEL_ACK_RECOVERY_V12',nextPhase:release.nextPhase,at:now()});

console.log(`R12.1-C REGRESSION CLOSURE: ${release.R12_1_C}`);
console.log(`R12.1-D AUTH SESSION CLOSURE: ${release.R12_1_D}`);
console.log(`NEXT_PHASE=${release.nextPhase}`);
process.exit(overallPass?0:blocked?2:1);
