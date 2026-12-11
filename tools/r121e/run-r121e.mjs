import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {root,evidenceDir,rawDir,ensureLocalEnvironment,writeJson,readJson,sha256File,now} from './common.mjs';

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
  'js/core/exam-export-release.json':'112596979df85e3fa713b1d28a49035e748bd5a58bc29b581a9f31846f279517',
  'public/js/core/exam-export-release.json':'112596979df85e3fa713b1d28a49035e748bd5a58bc29b581a9f31846f279517',
  'package-lock.json':'c1030ff5e36f49acfa7ea0bbe05d7229d71c97129af9158a9e91fa6c8dc1785a'
};

const steps=[];let blocked=false,failed=false;
function rel(p){return path.relative(root,p).replaceAll('\\','/');}
function run(id,args,{timeoutMs=900000}={}){
  const log=path.join(rawDir,id+'.log'),started=now();
  const r=spawnSync(process.execPath,args,{cwd:root,env:process.env,encoding:'utf8',timeout:timeoutMs,maxBuffer:40*1024*1024});
  fs.writeFileSync(log,(r.stdout||'')+(r.stderr||''));
  let status='FAIL';if(r.error?.code==='ETIMEDOUT')status='BLOCKED';else if(r.status===0)status='PASS';
  if(status==='BLOCKED')blocked=true;if(status==='FAIL')failed=true;
  const row={id,command:[process.execPath,...args].join(' '),started,ended:now(),exitCode:r.status,status,error:r.error?String(r.error):null,logPath:rel(log)};
  steps.push(row);console.log(status,id);return row;
}
function safe(file,fallback={status:'NOT_RUN'}){try{return readJson(file)}catch{return fallback}}

const hashes=Object.entries(EXPECTED).map(([file,expected])=>{
  const abs=path.join(root,file);const actual=fs.existsSync(abs)?sha256File(abs):'';
  return {file,expected,actual,status:actual===expected?'PASS':'FAIL'};
});
const pkgRoot=path.resolve(root,'..');
const addendumPath=path.join(pkgRoot,'R121CD_CLOSURE_ADDENDUM.json');
const addendum=safe(addendumPath,{});
const baselinePass=hashes.every(x=>x.status==='PASS')&&
  addendum.R12_1_A==='PASS'&&addendum.R12_1_B==='PASS'&&addendum.R12_1_C==='PASS'&&addendum.R12_1_D==='PASS'&&
  addendum.baselineFrozenForR121E===true&&Number(addendum.productionRequestCount)===0&&
  addendum.ownership?.newReaderOwner===false&&addendum.ownership?.newWriterOwner===false&&addendum.ownership?.newListenerOwner===false;
writeJson(path.join(evidenceDir,'R121E_BASELINE_VERIFICATION.json'),{status:baselinePass?'PASS':'FAIL',hashes,closureAddendum:addendumPath,at:now()});
if(!baselinePass){console.error('R121E frozen baseline verification failed');process.exit(1);}

const structuredBefore=run('01_critical_structured_before',['tools/r121/run-critical-structured.mjs'],{timeoutMs:420000});
run('02_static_footprint',['tools/r121e/static-footprint.mjs',path.join(evidenceDir,'R121E_STATIC_FOOTPRINT.json')]);
run('03_mobile_startup_static',['tools/check-mobile-startup-performance.mjs']);
run('04_login_performance_static',['tools/check-login-performance.mjs']);
run('05_performance_stability_static',['tools/r121e/performance-stability-baseline.mjs']);
const fixtureFile=path.join(evidenceDir,'R121E_FIXTURE.json');
const fixtureStep=run('06_fixture',['tools/r121e/fixture.mjs',fixtureFile],{timeoutMs:600000});
const browserFile=path.join(evidenceDir,'R121E_BROWSER_PERFORMANCE.json');
if(fixtureStep.status==='PASS')run('07_browser_performance',['tools/r121e/browser-performance.mjs',fixtureFile,browserFile],{timeoutMs:1200000});
const structuredAfter=run('08_critical_structured_after',['tools/r121/run-critical-structured.mjs'],{timeoutMs:420000});

const structured=safe(path.join(root,'evidence/R121/R121_STRUCTURED_CRITICAL_RESULTS.json'),{});
const browser=safe(browserFile);
const footprint=safe(path.join(evidenceDir,'R121E_STATIC_FOOTPRINT.json'));
const structuredPass=structured.total===38&&structured.pass===38&&structured.fail===0&&structured.blocked===0&&structuredBefore.status==='PASS'&&structuredAfter.status==='PASS';
const productionIsolation=(browser.attemptedExternalRequests||[]).length===0;
const requiredTabs=['tx','debt','active','exam','inventory','dashboard'];
const measurementChecks={
  browserStatusPass:browser.status==='PASS',
  startupAttemptCount:Number(browser.attemptCount||0)>=23,
  sampleCount:Number(browser.sampleCount||0)>=20,
  sessionAttemptCount:Number(browser.sessionAttemptCount||0)>=6,
  warmLoginSamples:Number(browser.summaries?.['warm-login']?.loginReadyMs?.n||0)>=1,
  restoredSessionSamples:Number(browser.summaries?.['restored-session']?.loginReadyMs?.n||0)>=1,
  startupSummaryGroups:Object.keys(browser.summaries||{}).length>=9,
  requiredTabsComplete:requiredTabs.every(name=>
    Number(browser.tabSummary?.[name]?.firstOpen?.n||0)>=1&&
    Number(browser.tabSummary?.[name]?.revisit?.n||0)>=1
  )
};
const measurementComplete=Object.values(measurementChecks).every(Boolean);
const pass=baselinePass&&structuredPass&&productionIsolation&&measurementComplete&&!failed&&!blocked;

const hotspots=[];
for(const [key,val] of Object.entries(browser.summaries||{})){
  const p95=val.loginReadyMs?.p95;
  if(Number.isFinite(p95))hotspots.push({kind:'startup',key,p95Ms:p95});
}
for(const [key,val] of Object.entries(browser.tabSummary||{})){
  const p95=val.firstOpen?.p95;
  if(Number.isFinite(p95))hotspots.push({kind:'tab-first-open',key,p95Ms:p95});
}
hotspots.sort((a,b)=>Number(b.p95Ms||0)-Number(a.p95Ms||0));

writeJson(path.join(evidenceDir,'R121E_READ_ATTRIBUTION.json'),{
  status:measurementComplete?'PASS':'FAIL',
  terminology:'Observed local-emulator SDK calls/document deliveries; NOT billable Firestore reads.',
  groups:Object.fromEntries(Object.entries(browser.summaries||{}).map(([k,v])=>[k,{
    observedGetDocCalls:v.observedGetDocCalls,
    observedGetDocsCalls:v.observedGetDocsCalls,
    observedSnapshotDocs:v.observedSnapshotDocs
  }])),
  tabs:(browser.tabSamples||[]).map(x=>({name:x.name,phase:x.phase,sdkDelta:x.sdkDelta})),at:now()
});
writeJson(path.join(evidenceDir,'R121E_LISTENER_LIFECYCLE.json'),{
  status:measurementComplete?'PASS':'FAIL',
  startupGroups:Object.fromEntries(Object.entries(browser.summaries||{}).map(([k,v])=>[k,{listenerPeak:v.listenerPeak}])),
  finalActiveListeners:browser.finalTabSnapshot?.listeners?.activeCount??null,
  duplicateScopeCount:(browser.samples||[]).reduce((n,s)=>n+(s.duplicates||[]).length,0)+(browser.tabSamples||[]).reduce((n,s)=>n+(s.duplicateScopes||[]).length,0),
  note:'Measured on local emulator; no new runtime listener owner was introduced by R12.1-E.',at:now()
});
writeJson(path.join(evidenceDir,'R121E_PERFORMANCE_BASELINE.json'),{
  status:pass?'PASS':blocked?'BLOCKED':'FAIL',
  measurementScope:'LOCAL_EMULATOR_SYNTHETIC',
  performanceThresholdGate:'NOT_APPLIED_BASELINE_ONLY',
  optimizationApplied:false,
  productionLatencyVerified:false,
  billableReadsVerified:false,
  measurementChecks,
  scales:[100,500,1000,1500],
  mobileViewports:[320,360,390,430],
  startupSummaries:browser.summaries||{},
  startupStability:{
    attemptCount:Number(browser.attemptCount||0),
    successfulColdCoachMobileSampleCount:(browser.samples||[]).filter(x=>x.kind==='cold-login').length,
    failureCount:Number(browser.startupFailureCount||0),
    failureRate:Number(browser.startupFailureRate||0),
    failures:browser.startupFailures||[]
  },
  sessionStability:{
    attemptCount:Number(browser.sessionAttemptCount||0),
    failureCount:Number(browser.sessionFailureCount||0),
    failures:browser.sessionFailures||[]
  },
  tabBenchmarkAttempts:browser.tabBenchmarkAttempts||[],
  tabSummary:browser.tabSummary||{},
  staticFootprint:footprint,
  hotspots:hotspots.slice(0,12),
  productionRequestCount:(browser.attemptedExternalRequests||[]).length,
  criticalStructured:`${structured.pass||0}/${structured.total||38} PASS`,
  rulesSha256:sha256File(path.join(root,'firestore.rules')),
  sourceRuntimeSha256:sha256File(path.join(root,'app.js')),
  at:now()
});
writeJson(path.join(evidenceDir,'R121E_PRODUCTION_ISOLATION.json'),{
  status:productionIsolation?'PASS':'FAIL',projectId:'demo-a9r18-r121e',
  firestore:'127.0.0.1:8180',auth:'127.0.0.1:9099',static:'127.0.0.1:4173',
  unexpectedExternalRequestCount:(browser.attemptedExternalRequests||[]).length,
  productionDeployAuthorized:false,productionHostedWriteAuthorized:false,at:now()
});
writeJson(path.join(evidenceDir,'R121E_OWNERSHIP_DELTA.json'),{
  status:'PASS',newReaderOwner:false,newWriterOwner:false,newListenerOwner:false,
  runtimeChangedByR121E:false,rulesChangedByR121E:false,
  note:'R12.1-E adds test-only measurement tooling; application runtime and Rules are frozen.',at:now()
});
writeJson(path.join(evidenceDir,'R121E_RELEASE_STATUS.json'),{
  R12_1_A:'PASS',R12_1_B:'PASS',R12_1_C:'PASS',R12_1_D:'PASS',
  R12_1_E:pass?'PASS':blocked?'BLOCKED':'FAIL',
  baselineCapture:pass?'PASS':blocked?'BLOCKED':'FAIL',
  measurementScope:'LOCAL_EMULATOR_SYNTHETIC',
  optimizationApplied:false,
  productionRequestCount:(browser.attemptedExternalRequests||[]).length,
  newReaderOwner:false,newWriterOwner:false,newListenerOwner:false,
  runtimeChangeCount:0,rulesChangeCount:0,
  productionDeployAuthorized:false,productionHostedWriteAuthorized:false,
  nextPhase:pass?'R12.1-E REVIEW / OPTIMIZATION DECISION':'HOLD_PERFORMANCE_BASELINE',
  at:now()
});
writeJson(path.join(evidenceDir,'R121E_EXECUTION_SUMMARY.json'),{
  status:pass?'PASS':blocked?'BLOCKED':'FAIL',steps,
  baselineVerified:baselinePass,measurementComplete,measurementChecks,productionIsolation,structuredPass,
  attemptCount:browser.attemptCount||0,sampleCount:browser.sampleCount||0,startupFailureCount:browser.startupFailureCount||0,
  sessionAttemptCount:browser.sessionAttemptCount||0,sessionFailureCount:browser.sessionFailureCount||0,
  tabBenchmarkAttempts:browser.tabBenchmarkAttempts||[],hotspots:hotspots.slice(0,12),
  nextPhase:pass?'R12.1-E REVIEW / OPTIMIZATION DECISION':'HOLD_PERFORMANCE_BASELINE',at:now()
});

console.log(`R12.1-E PERFORMANCE BASELINE: ${pass?'PASS':blocked?'BLOCKED':'FAIL'}`);
console.log('MEASUREMENT_SCOPE=LOCAL_EMULATOR_SYNTHETIC');
console.log('OPTIMIZATION_APPLIED=FALSE');
console.log(`NEXT_PHASE=${pass?'R12.1-E REVIEW / OPTIMIZATION DECISION':'HOLD_PERFORMANCE_BASELINE'}`);
process.exit(pass?0:blocked?2:1);
