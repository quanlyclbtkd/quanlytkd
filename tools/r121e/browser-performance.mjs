import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadPlaywright,browserExecutable} from '../test-runtime.mjs';
import {PROJECT_ID,STATIC_HOST,STATIC_PORT,root,ensureLocalEnvironment,readJson,writeJson,now,summarize} from './common.mjs';
import {startRuntimeServer} from './runtime-server.mjs';

ensureLocalEnvironment();
const fixture=readJson(process.argv[2]);
const output=process.argv[3]||path.join(root,'evidence/R121E/R121E_BROWSER_PERFORMANCE.json');
assert.equal(fixture.projectId,PROJECT_ID);

const pw=loadPlaywright();
const server=await startRuntimeServer();
let browser;
const attemptedExternal=[];
const browserErrors=[];
const samples=[];
const tabSamples=[];
const startupAttempts=[];
const startupFailures=[];
const sessionAttempts=[];
const sessionFailures=[];
const tabBenchmarkAttempts=[];
const baseUrl=`http://${STATIC_HOST}:${STATIC_PORT}/index.html`;

function delta(before,after,key){return Number(after?.[key]||0)-Number(before?.[key]||0);}
function duplicateScopes(metrics){
  const active=metrics?.activeEntries||[],map=new Map();
  for(const e of active){
    const k=[e.owner,e.scope,e.clubId,e.tabId,e.key].join('|');
    map.set(k,(map.get(k)||0)+1);
  }
  return [...map.entries()].filter(([,n])=>n>1).map(([key,count])=>({key,count}));
}
async function snapshot(page){return page.evaluate(()=>window.__r121eTestSnapshot());}
async function diagnosePage(page){
  if(!page)return null;
  return page.evaluate(()=>{
    const a=window.__verifiedAuthContextState||{};
    const c=window.__clubAccessBootstrapState||{};
    const p=window.getProfilesListenerMetrics?.()||{};
    let s={};try{s=window.__r121eTestSnapshot?.()||{};}catch{}
    return {
      auth:{ready:a.ready===true,uid:a.uid||null,role:a.role||null,clubId:a.clubId||null,generation:Number(a.generation||0)},
      clubBootstrap:{ready:c.ready===true,status:c.status||null,clubId:c.clubId||null},
      profiles:{
        fullAuthorityComplete:p.fullAuthorityComplete===true,
        authoritySnapshotVersion:Number(p.authoritySnapshotVersion||0),
        activeListenerCount:Number(p.activeListenerCount||0),
        lastError:p.lastError||null
      },
      sdk:s.sdk||null,
      listeners:s.listeners||null,
      hydration:s.hydration||null,
      loginPerf:s.loginPerf||null
    };
  }).catch(e=>({diagnosticError:String(e?.message||e)}));
}
async function resetPerf(page){
  await page.evaluate(()=>{
    try{window.PerformanceMonitor?.reset?.();}catch{}
    if(window.__readScaleMetrics)window.__readScaleMetrics.reads=[];
  });
}
async function waitReady(page,{requireProfiles=true}={}){
  await page.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true&&window.__clubAccessBootstrapState?.ready===true,{timeout:60000});
  if(requireProfiles)await page.waitForFunction(()=>window.getProfilesListenerMetrics?.()?.fullAuthorityComplete===true,{timeout:60000});
}
async function loginSample(user,{scale,viewport,label,requireProfiles=true}){
  const context=await browser.newContext({viewport,acceptDownloads:false});
  let page=null;
  const wallStarted=Date.now();
  try{
    await context.route('**/*',async route=>{
      const u=route.request().url();
      try{
        const x=new URL(u);
        if(['http:','https:','ws:','wss:'].includes(x.protocol)&&!['127.0.0.1','localhost'].includes(x.hostname)){
          attemptedExternal.push({url:u,label});await route.abort('blockedbyclient');return;
        }
      }catch{}
      await route.continue();
    });
    page=await context.newPage();
    page.on('pageerror',e=>browserErrors.push({label,error:String(e.stack||e)}));
    await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:45000});
    await page.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121eTestSnapshot==='function',{timeout:45000});
    await page.fill('#emailInput',user.email);await page.fill('#passInput',user.password);
    const t0=await page.evaluate(()=>performance.now());
    await page.evaluate(()=>window.handleLogin());
    await waitReady(page,{requireProfiles});
    const t1=await page.evaluate(()=>performance.now());
    const snap=await snapshot(page);
    const nav=await page.evaluate(()=>{
      const n=performance.getEntriesByType('navigation')[0];
      return n?{domContentLoaded:n.domContentLoadedEventEnd,load:n.loadEventEnd,responseEnd:n.responseEnd,transferSize:n.transferSize,encodedBodySize:n.encodedBodySize,decodedBodySize:n.decodedBodySize}:null;
    });
    const out={
      kind:'cold-login',label,scale,viewport,
      loginReadyMs:Math.round(t1-t0),
      totalToShellMs:Number(snap.loginPerf?.totalToShellMs||0)||null,
      totalToFirstTabMs:Number(snap.loginPerf?.totalToFirstTabMs||0)||null,
      totalToDataHydratedMs:Number(snap.loginPerf?.totalToDataHydratedMs||0)||null,
      sdk:snap.sdk,readScale:snap.readScale,listenerActive:snap.listeners?.activeCount??null,
      listenerPeak:snap.sdk?.activeListenerPeak??null,duplicates:duplicateScopes(snap.listeners),
      heap:snap.heap,navigation:nav,hydration:snap.hydration
    };
    assert.equal(out.duplicates.length,0,`duplicate listeners in ${label}`);
    samples.push(out);
    startupAttempts.push({label,scale,viewport,status:'PASS',loginReadyMs:out.loginReadyMs});
    return out;
  }catch(error){
    const diagnostic=await diagnosePage(page);
    const failure={
      label,scale,viewport,status:'FAIL',
      elapsedMs:Date.now()-wallStarted,
      error:String(error?.stack||error),
      diagnostic
    };
    startupAttempts.push(failure);
    startupFailures.push(failure);
    return null;
  }finally{
    await context.close().catch(()=>{});
  }
}
async function signOutDirect(page){
  await page.evaluate(()=>{
    const a=window._fb_init.getAuth(window._firebaseApp);
    Promise.resolve(window._fb_init.signOut(a)).catch(e=>{window.__r121eSignOutError=String(e?.message||e);});
    return true;
  });
  await page.waitForFunction(()=>!window._fb_init?.getAuth?.(window._firebaseApp)?.currentUser||window.__verifiedAuthContextState?.ready!==true,{timeout:20000});
  await page.waitForLoadState('domcontentloaded',{timeout:20000}).catch(()=>{});
}
async function tabBenchmark(){
  const user=fixture.admins['1500']||fixture.admins[1500];
  const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:false});
  const attemptSamples=[];
  try{
    await context.route('**/*',async route=>{
      const u=route.request().url();
      try{const x=new URL(u);if(['http:','https:','ws:','wss:'].includes(x.protocol)&&!['127.0.0.1','localhost'].includes(x.hostname)){attemptedExternal.push({url:u,label:'tab-benchmark'});await route.abort('blockedbyclient');return;}}catch{}
      await route.continue();
    });
    const page=await context.newPage();
    await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:45000});
    await page.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121eTestSnapshot==='function',{timeout:45000});
    await page.fill('#emailInput',user.email);
    await page.fill('#passInput',user.password);
    await page.evaluate(()=>window.handleLogin());
    await waitReady(page);
    await resetPerf(page);

    // The benchmark viewport is mobile (390px). The desktop tab strip is
    // intentionally hidden at <=767px, so use only the visible mobile shell.
    const defs=[
      {name:'tx',mobile:'#mobileNavTuition',tab:'tx',ready:()=>document.getElementById('txList')},
      {name:'debt',mobile:'#mobileNavDebt',tab:'debt',ready:()=>{const t=document.getElementById('debtList')?.textContent||'';return t.length>0&&!t.includes('Đang đồng bộ');}},
      {name:'active',mobile:'#mobileNavStudents',tab:'active',ready:()=>{const t=document.getElementById('activeList')?.textContent||'';return t.length>0;}},
      {name:'exam',more:'#mobileMoreExam',tab:'exam',ready:()=>{const t=document.getElementById('examList')?.textContent||'';return t.length>0;}},
      {name:'inventory',more:'#mobileMoreInventory',tab:'inventory',ready:()=>{const s=window.getInventoryHistoryPaginationState?.();return s?.loaded===true&&(document.getElementById('inventoryList')?.textContent||'').length>0;}},
      {name:'dashboard',more:'#mobileMoreDashboard',tab:'dashboard',ready:()=>{const t=document.getElementById('totalIncomeDashboard')?.textContent||'';return t.trim().length>0;}}
    ];

    async function activateMobileTab(def){
      if(def.mobile){
        await page.locator(def.mobile).waitFor({state:'visible',timeout:15000});
        await page.click(def.mobile);
        return;
      }
      await page.locator('#mobileNavMore').waitFor({state:'visible',timeout:15000});
      await page.click('#mobileNavMore');
      await page.waitForFunction(()=>document.getElementById('mobileMenuSheet')?.classList.contains('open'),{timeout:15000});
      await page.locator(def.more).waitFor({state:'visible',timeout:15000});
      await page.click(def.more);
    }

    for(const def of defs){
      const before=await snapshot(page);
      const t0=await page.evaluate(()=>performance.now());
      await activateMobileTab(def);
      await page.waitForFunction(tab=>document.getElementById('tab_'+tab)?.classList.contains('active'),def.tab,{timeout:30000});
      if(def.name==='inventory'){
        await page.evaluate(async()=>{
          if(typeof window.ensureInventoryHistoryLoaded==='function'){
            await window.ensureInventoryHistoryLoaded('r121e-performance');
          }
        });
      }
      await page.waitForFunction(def.ready,{timeout:60000});
      const t1=await page.evaluate(()=>performance.now());
      const after=await snapshot(page);
      const row={
        name:def.name,phase:'first-open',durationMs:Math.round(t1-t0),
        sdkDelta:{
          getDocCalls:delta(before.sdk,after.sdk,'getDocCalls'),
          getDocsCalls:delta(before.sdk,after.sdk,'getDocsCalls'),
          onSnapshotAttach:delta(before.sdk,after.sdk,'onSnapshotAttach'),
          docsReturnedByGetDoc:delta(before.sdk,after.sdk,'docsReturnedByGetDoc'),
          docsReturnedByGetDocs:delta(before.sdk,after.sdk,'docsReturnedByGetDocs'),
          snapshotDocsObserved:delta(before.sdk,after.sdk,'snapshotDocsObserved')
        },
        activeListeners:after.listeners?.activeCount??null,
        navigationSurface:'mobile-shell',
        viewport:{width:390,height:844},
        perfStats:after.perfStats,
        readScale:after.readScale,
        duplicateScopes:duplicateScopes(after.listeners)
      };
      assert.equal(row.duplicateScopes.length,0,`duplicate listener scope after ${def.name}`);
      attemptSamples.push(row);
    }

    // Revisit uses the exact same visible mobile controls. This intentionally
    // measures cached/revisit behavior rather than calling hidden desktop #btn_* tabs.
    for(const def of defs){
      const before=await snapshot(page);
      const t0=await page.evaluate(()=>performance.now());
      await activateMobileTab(def);
      await page.waitForFunction(tab=>document.getElementById('tab_'+tab)?.classList.contains('active'),def.tab,{timeout:30000});
      await page.waitForTimeout(100);
      const t1=await page.evaluate(()=>performance.now());
      const after=await snapshot(page);
      const row={
        name:def.name,phase:'revisit',durationMs:Math.round(t1-t0),
        sdkDelta:{
          getDocCalls:delta(before.sdk,after.sdk,'getDocCalls'),
          getDocsCalls:delta(before.sdk,after.sdk,'getDocsCalls'),
          onSnapshotAttach:delta(before.sdk,after.sdk,'onSnapshotAttach'),
          docsReturnedByGetDoc:delta(before.sdk,after.sdk,'docsReturnedByGetDoc'),
          docsReturnedByGetDocs:delta(before.sdk,after.sdk,'docsReturnedByGetDocs'),
          snapshotDocsObserved:delta(before.sdk,after.sdk,'snapshotDocsObserved')
        },
        activeListeners:after.listeners?.activeCount??null,
        navigationSurface:'mobile-shell',
        viewport:{width:390,height:844},
        duplicateScopes:duplicateScopes(after.listeners)
      };
      assert.equal(row.duplicateScopes.length,0,`duplicate listener scope after revisit ${def.name}`);
      attemptSamples.push(row);
    }

    const final=await snapshot(page);

    // Commit atomically only after all 12 measurements complete. Failed retry
    // attempts remain represented by tabBenchmarkAttempts, but cannot contaminate
    // tabSummary with partial rows.
    assert.equal(attemptSamples.length,12,'tab benchmark must complete 6 first-open + 6 revisit samples');
    tabSamples.push(...attemptSamples);
    return final;
  }finally{
    await context.close().catch(()=>{});
  }
}

try{
  browser=await pw.chromium.launch({headless:true,executablePath:browserExecutable(pw),args:['--no-sandbox','--disable-background-networking']});
  const standardViewport={width:390,height:844};
  const scaleSamples={100:3,500:3,1000:3,1500:5};
  for(const scale of fixture.scales){
    const user=fixture.admins[String(scale)]||fixture.admins[scale];
    for(let i=0;i<scaleSamples[scale];i++)await loginSample(user,{scale,viewport:standardViewport,label:`scale-${scale}-cold-${i+1}`});
  }
  const big=fixture.admins['1500']||fixture.admins[1500];
  for(const width of [320,360,430]){
    for(let i=0;i<2;i++)await loginSample(big,{scale:1500,viewport:{width,height:844},label:`viewport-${width}-${i+1}`});
  }
  for(let i=0;i<3;i++)await loginSample(fixture.coach,{scale:1500,viewport:standardViewport,label:`coach-1500-cold-${i+1}`,requireProfiles:false});

  // Warm + restored session on the large-club admin.
  // A single restored-session timeout is recorded as stability evidence rather than
  // aborting the rest of the performance baseline. At least one successful warm and
  // one successful restored sample are still required by run-r121e.mjs.
  for(let cycle=0;cycle<3;cycle++){
    const context=await browser.newContext({viewport:standardViewport});
    let page=null;
    try{
      page=await context.newPage();
      await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121eTestSnapshot==='function',{timeout:45000});
      await page.fill('#emailInput',big.email);await page.fill('#passInput',big.password);
      await page.evaluate(()=>window.handleLogin());
      await waitReady(page);
      await signOutDirect(page);
      await page.reload({waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForFunction(()=>typeof window.handleLogin==='function'&&!document.getElementById('btnLogin')?.disabled,{timeout:45000});
      await page.fill('#emailInput',big.email);await page.fill('#passInput',big.password);
      let t0=await page.evaluate(()=>performance.now());
      await page.evaluate(()=>window.handleLogin());
      await waitReady(page);
      let t1=await page.evaluate(()=>performance.now());
      let s=await snapshot(page);
      const warmRow={kind:'warm-login',label:`warm-${cycle+1}`,scale:1500,viewport:standardViewport,loginReadyMs:Math.round(t1-t0),totalToShellMs:Number(s.loginPerf?.totalToShellMs||0)||null,totalToFirstTabMs:Number(s.loginPerf?.totalToFirstTabMs||0)||null,totalToDataHydratedMs:Number(s.loginPerf?.totalToDataHydratedMs||0)||null,sdk:s.sdk,listenerActive:s.listeners?.activeCount??null,listenerPeak:s.sdk?.activeListenerPeak??null,duplicates:duplicateScopes(s.listeners),heap:s.heap};
      assert.equal(warmRow.duplicates.length,0,`duplicate listeners in ${warmRow.label}`);
      samples.push(warmRow);
      sessionAttempts.push({label:warmRow.label,kind:'warm-login',status:'PASS',loginReadyMs:warmRow.loginReadyMs});

      const restored=await context.newPage();
      const restoredLabel=`restored-${cycle+1}`;
      const r0=Date.now();
      try{
        await restored.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:45000});
        await restored.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true&&window.getProfilesListenerMetrics?.()?.fullAuthorityComplete===true,{timeout:60000});
        const r1=Date.now();
        s=await snapshot(restored);
        const restoredRow={kind:'restored-session',label:restoredLabel,scale:1500,viewport:standardViewport,loginReadyMs:r1-r0,totalToShellMs:null,totalToFirstTabMs:null,totalToDataHydratedMs:null,sdk:s.sdk,listenerActive:s.listeners?.activeCount??null,listenerPeak:s.sdk?.activeListenerPeak??null,duplicates:duplicateScopes(s.listeners),heap:s.heap};
        assert.equal(restoredRow.duplicates.length,0,`duplicate listeners in ${restoredLabel}`);
        samples.push(restoredRow);
        sessionAttempts.push({label:restoredLabel,kind:'restored-session',status:'PASS',loginReadyMs:restoredRow.loginReadyMs});
      }catch(error){
        const failure={label:restoredLabel,kind:'restored-session',status:'FAIL',elapsedMs:Date.now()-r0,error:String(error?.stack||error),diagnostic:await diagnosePage(restored)};
        sessionAttempts.push(failure);
        sessionFailures.push(failure);
      }finally{
        await restored.close().catch(()=>{});
      }
    }catch(error){
      const failure={label:`warm-cycle-${cycle+1}`,kind:'warm-login-setup',status:'FAIL',error:String(error?.stack||error),diagnostic:await diagnosePage(page)};
      sessionAttempts.push(failure);
      sessionFailures.push(failure);
    }finally{
      await context.close().catch(()=>{});
    }
  }

  let finalTabSnapshot=null;
  let lastTabError=null;
  for(let attempt=1;attempt<=3&&!finalTabSnapshot;attempt++){
    try{
      finalTabSnapshot=await tabBenchmark();
      tabBenchmarkAttempts.push({attempt,status:'PASS'});
    }catch(error){
      lastTabError=error;
      tabBenchmarkAttempts.push({attempt,status:'FAIL',error:String(error?.stack||error)});
    }
  }
  if(!finalTabSnapshot)throw lastTabError||new Error('R121E_TAB_BENCHMARK_NOT_COMPLETED');
  assert.equal(attemptedExternal.length,0,'Unexpected external requests attempted');

  const groups={};
  for(const s of samples){
    const key=s.kind==='cold-login'&&s.label.startsWith('scale-')?`scale-${s.scale}`:
      s.kind==='cold-login'&&s.label.startsWith('viewport-')?`viewport-${s.viewport.width}`:
      s.kind==='cold-login'&&s.label.startsWith('coach-')?'coach-1500':
      s.kind;
    (groups[key]||(groups[key]=[])).push(s);
  }
  const summaries={};
  for(const [key,rows] of Object.entries(groups)){
    summaries[key]={
      loginReadyMs:summarize(rows.map(x=>x.loginReadyMs)),
      totalToShellMs:summarize(rows.map(x=>x.totalToShellMs)),
      totalToFirstTabMs:summarize(rows.map(x=>x.totalToFirstTabMs)),
      totalToDataHydratedMs:summarize(rows.map(x=>x.totalToDataHydratedMs)),
      observedGetDocCalls:summarize(rows.map(x=>Number(x.sdk?.getDocCalls||0))),
      observedGetDocsCalls:summarize(rows.map(x=>Number(x.sdk?.getDocsCalls||0))),
      observedSnapshotDocs:summarize(rows.map(x=>Number(x.sdk?.snapshotDocsObserved||0))),
      listenerPeak:summarize(rows.map(x=>Number(x.listenerPeak||0)))
    };
  }
  const tabSummary={};
  for(const name of [...new Set(tabSamples.map(x=>x.name))]){
    tabSummary[name]={firstOpen:summarize(tabSamples.filter(x=>x.name===name&&x.phase==='first-open').map(x=>x.durationMs)),revisit:summarize(tabSamples.filter(x=>x.name===name&&x.phase==='revisit').map(x=>x.durationMs))};
  }

  const report={
    status:'PASS',measurementScope:'LOCAL_EMULATOR_SYNTHETIC',productionLatencyVerified:false,billableReadsVerified:false,
    attemptCount:startupAttempts.length,
    startupFailureCount:startupFailures.length,
    startupFailureRate:startupAttempts.length?startupFailures.length/startupAttempts.length:0,
    startupAttempts,startupFailures,
    sessionAttemptCount:sessionAttempts.length,
    sessionFailureCount:sessionFailures.length,
    sessionAttempts,sessionFailures,
    tabBenchmarkAttempts,
    sampleCount:samples.length,samples,summaries,tabSamples,tabSummary,
    finalTabSnapshot:{sdk:finalTabSnapshot.sdk,listeners:finalTabSnapshot.listeners,readScale:finalTabSnapshot.readScale,perfStats:finalTabSnapshot.perfStats,heap:finalTabSnapshot.heap},
    attemptedExternalRequests:attemptedExternal,browserErrors,at:now()
  };
  writeJson(output,report);
  console.log(JSON.stringify({
    status:'PASS',attemptCount:startupAttempts.length,sampleCount:samples.length,
    startupFailureCount:startupFailures.length,
    startupFailureRate:report.startupFailureRate,
    scaleGroups:Object.keys(summaries),tabSummary,external:0
  },null,2));
}catch(error){
  writeJson(output,{
    status:'FAIL',error:String(error.stack||error),
    attemptCount:startupAttempts.length,startupFailureCount:startupFailures.length,
    startupFailureRate:startupAttempts.length?startupFailures.length/startupAttempts.length:0,
    startupAttempts,startupFailures,
    sessionAttemptCount:sessionAttempts.length,sessionFailureCount:sessionFailures.length,
    sessionAttempts,sessionFailures,tabBenchmarkAttempts,
    sampleCount:samples.length,samples,tabSamples,
    attemptedExternalRequests:attemptedExternal,browserErrors,at:now()
  });
  throw error;
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));
}
