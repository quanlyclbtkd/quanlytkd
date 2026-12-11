import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {loadPlaywright,browserExecutable} from '../test-runtime.mjs';
import {PROJECT_ID,CLUB_A,CLUB_B,STATIC_HOST,STATIC_PORT,root,ensureLocalEnvironment,readJson,writeJson,now} from './common.mjs';
import {startRuntimeServer} from './runtime-server.mjs';
ensureLocalEnvironment();
const fixture=readJson(process.argv[2]);
const output=process.argv[3]||path.join(root,'evidence/R121CD/R121CD_AUTH_SESSION_MATRIX.json');
assert.equal(fixture.projectId,PROJECT_ID);
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
const testEnv=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
const pw=loadPlaywright(); const executablePath=browserExecutable(pw);
const server=await startRuntimeServer();
let browser; const cases=[]; const snapshots=[]; const attemptedExternal=[]; const browserConnectivityProbes=[]; const stale=[];
const baseUrl=`http://${STATIC_HOST}:${STATIC_PORT}/index.html`;
const forbiddenCoachOwners=/finance|transactions|inventory|dashboard|profiles/i;
function push(name,status,details={}){const row={name,status,...details};cases.push(row);console.log(status,name);return row;}
function pathDup(snapshot){const a=snapshot?.listeners?.activeEntries||[];const m=new Map();for(const e of a){const k=[e.owner,e.scope,e.clubId,e.key].join('|');m.set(k,(m.get(k)||0)+1);}return [...m.entries()].filter(([,n])=>n>1).map(([k,n])=>({key:k,count:n}));}
async function mutate(fn){return testEnv.withSecurityRulesDisabled(async ctx=>fn(ctx.firestore()));}
async function setUser(uid,data){await mutate(async db=>sdk.setDoc(sdk.doc(db,'users',uid),data,{merge:false}));}
async function setCoachPair(uid,clubId,data){await mutate(async db=>{const b=sdk.writeBatch(db);b.set(sdk.doc(db,'users',uid),data,{merge:false});b.set(sdk.doc(db,'clubs',clubId,'coaches',uid),data,{merge:false});await b.commit();});}
async function newContext({allowSdkConnectivityProbe=false}={}){
  const ctx=await browser.newContext();
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=req.url();
    try{
      const x=new URL(u);
      if(x.protocol==='http:'||x.protocol==='https:'){
        if(!['127.0.0.1','localhost'].includes(x.hostname)){
          // Firebase Web SDK 10.7.1's vendored WebChannel transport can issue an
          // exact one-pixel Google connectivity probe after a deliberately induced
          // offline transport failure. This is not a production Firestore/data request.
          // It is accepted only in the dedicated NETWORK_RECOVERY context and is still
          // blocked + recorded separately. Every other external HTTP(S) request fails.
          const connectivityProbe=allowSdkConnectivityProbe
            && x.hostname==='www.google.com'
            && x.pathname==='/images/cleardot.gif';
          if(connectivityProbe){
            browserConnectivityProbes.push({url:u,resourceType:req.resourceType(),at:now(),source:'firebase-webchannel-connectivity-probe'});
            return route.abort('blockedbyclient');
          }
          attemptedExternal.push(u);
          return route.abort('blockedbyclient');
        }
      }
    }catch{}
    return route.continue();
  });
  return ctx;
}
async function newPage(ctx,label){
  const p=await ctx.newPage();
  await p.addInitScript((lab)=>{window.__r121cdPageMetrics={label:lab,contextReadyCount:0,dbReadyCount:0,loginEvents:0,staleCallbackDropCount:0};window.addEventListener('app:context-ready',()=>window.__r121cdPageMetrics.contextReadyCount++);window.addEventListener('app:db-ready',()=>window.__r121cdPageMetrics.dbReadyCount++);},label);
  p.on('console',msg=>{if(msg.type()==='error')console.error(`[browser:${label}]`,msg.text());});
  await p.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:30000});
  await p.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121cdTestSnapshot==='function',{timeout:30000});
  return p;
}
async function login(p,user,{timeout=30000}={}){
  // Production window.handleLogout() performs signOut(...).then(() => location.reload()).
  // The harness sometimes uses direct signOut() first so it can inspect teardown before
  // navigation. After such a direct sign-out, btnLogin legitimately remains disabled
  // from the prior successful login. Reload the signed-out shell before the next UI login
  // so warm/relogin cases follow the actual production logout->reload contract.
  const shell=await p.evaluate(()=>({
    currentUid:String(window._fb_init?.getAuth?.(window._firebaseApp)?.currentUser?.uid||''),
    loginDisabled:!!document.getElementById('btnLogin')?.disabled
  }));
  if(!shell.currentUid&&shell.loginDisabled){
    await p.reload({waitUntil:'domcontentloaded',timeout:30000});
    await p.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121cdTestSnapshot==='function',{timeout:30000});
    await p.waitForFunction(()=>!window._fb_init?.getAuth?.(window._firebaseApp)?.currentUser,{timeout:15000});
  }
  await p.fill('#emailInput',user.email);await p.fill('#passInput',user.password);
  await p.evaluate(()=>{window.handleLogin();});
  await p.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true,{timeout});
  return snap(p,'login:'+user.label);
}
async function signOutDirect(p){
  // Do not await Firebase signOut inside page.evaluate: the application may reload or
  // replace the execution context as soon as auth state changes, which can garbage-
  // collect the in-page promise even though sign-out itself succeeded. Fire-and-observe
  // keeps the test on the real client signOut path while Playwright owns navigation waits.
  await p.evaluate(()=>{
    const a=window._fb_init.getAuth(window._firebaseApp);
    Promise.resolve(window._fb_init.signOut(a)).catch(error=>{
      window.__r121cdSignOutError={
        name:String(error?.name||''),code:String(error?.code||''),message:String(error?.message||error)
      };
    });
    return true;
  });
  await p.waitForFunction(()=>{
    const a=window._fb_init?.getAuth?.(window._firebaseApp);
    return !a?.currentUser || window.__verifiedAuthContextState?.ready!==true;
  },{timeout:15000});
  await p.waitForLoadState('domcontentloaded',{timeout:15000}).catch(()=>{});
  const signOutError=await p.evaluate(()=>window.__r121cdSignOutError||null).catch(()=>null);
  if(signOutError)throw new Error(`R121CD_SIGNOUT_FAILED ${JSON.stringify(signOutError)}`);
  await new Promise(r=>setTimeout(r,250));
  return snap(p,'logout');
}
async function signInDirect(p,user){
  await p.evaluate(async u=>{const a=window._fb_init.getAuth(window._firebaseApp);await window._fb_init.signInWithEmailAndPassword(a,u.email,u.password);},user);
  await p.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true,{timeout:30000});
  return snap(p,'direct-signin:'+user.label);
}
async function snap(p,label){const s=await p.evaluate(()=>window.__r121cdTestSnapshot());s.label=label;s.at=now();snapshots.push(s);return s;}
async function waitAdminGlobalTopology(p,{timeout=15000}={}){
  await p.waitForFunction(()=>{
    const entries=window.__r121cdTestSnapshot?.()?.listeners?.activeEntries||[];
    const keys=entries.map(e=>String(e.key||''));
    const required=[
      key=>key.startsWith('global:club:'),
      key=>key.startsWith('global:settings:'),
      key=>key.startsWith('global:invStats:'),
      key=>key.startsWith('students:profiles:active:'),
      key=>key.startsWith('global:inventoryActiveDebts:'),
      key=>key.startsWith('finance:tx:'),
      key=>key.startsWith('global:notif:'),
    ];
    return required.every(test=>keys.some(test));
  },{timeout});
}
async function waitStableSnapshot(p,label,{timeout=12000,stableMs=900,pollMs=150}={}){
  const deadline=Date.now()+timeout;
  let lastSignature='',stableSince=0,lastSnapshot=null;
  while(Date.now()<deadline){
    const s=await p.evaluate(()=>window.__r121cdTestSnapshot());
    const signature=JSON.stringify({
      active:Number(s.listeners?.activeCount||0),
      attach:Number(s.sdk?.onSnapshotAttach||0),
      detach:Number(s.sdk?.onSnapshotDetach||0),
      keys:(s.listeners?.activeEntries||[]).map(e=>String(e.key||'')).sort(),
      contextReady:Number(s.page?.contextReadyCount||0),
      dbReady:Number(s.page?.dbReadyCount||0)
    });
    if(signature!==lastSignature){
      lastSignature=signature;
      stableSince=Date.now();
      lastSnapshot=s;
    }else if(Date.now()-stableSince>=stableMs){
      s.label=label;s.at=now();snapshots.push(s);return s;
    }
    await new Promise(r=>setTimeout(r,pollMs));
  }
  const diagnostic=lastSnapshot?{
    active:lastSnapshot.listeners?.activeCount||0,
    attach:lastSnapshot.sdk?.onSnapshotAttach||0,
    detach:lastSnapshot.sdk?.onSnapshotDetach||0,
    keys:(lastSnapshot.listeners?.activeEntries||[]).map(e=>e.key)
  }:null;
  throw Object.assign(new Error('LISTENER_STABILITY_TIMEOUT '+label),{diagnostic});
}
function assertAdmin(s,club=CLUB_A){assert.equal(s.auth.ready,true);assert.equal(s.role,'admin');assert.equal(s.clubId,club);assert.deepEqual(pathDup(s),[]);}
function assertCoach(s,club=CLUB_A,branch='CS1'){assert.equal(s.auth.ready,true);assert.equal(s.role,'coach');assert.equal(s.clubId,club);assert.equal(s.branch,branch);assert.deepEqual(pathDup(s),[]);const active=s.listeners?.activeEntries||[];const forbidden=active.filter(e=>forbiddenCoachOwners.test(String(e.owner||''))&&!/attendance/i.test(String(e.owner||'')));assert.deepEqual(forbidden,[],'Coach mounted privileged non-attendance owner');}
try{
  browser=await pw.chromium.launch({headless:true,executablePath,args:['--no-sandbox']});
  const adminA=fixture.users.adminA,adminB=fixture.users.adminB,coachA=fixture.users.coachA,superAdmin=fixture.users.superAdmin;
  // Admin cold/warm/restored + same-UID + token refresh + logout.
  {
    const ctx=await newContext();const p=await newPage(ctx,'admin-primary');
    const cold=await login(p,adminA);assertAdmin(cold);push('COLD_LOGIN_ADMIN','PASS',{snapshot:cold});
    // Auth ready is earlier than complete runtime hydration. Capture the same-UID
    // baseline only after the listener topology has quiesced; otherwise a normal
    // late Finance mount is misclassified as a same-UID duplicate.
    // Admin startup has seven canonical logical global listeners. In particular,
    // global:notif is intentionally mounted after the core data owners and may appear
    // just after a short quiescence window. Do not use an incomplete six-listener
    // snapshot as the same-UID baseline.
    await waitAdminGlobalTopology(p);
    const beforeSame=await waitStableSnapshot(p,'before-same-uid',{stableMs:750});
    await p.evaluate(async u=>{const a=window._fb_init.getAuth(window._firebaseApp);await window._fb_init.signInWithEmailAndPassword(a,u.email,u.password);},adminA);
    const same=await waitStableSnapshot(p,'same-uid-reentry');assertAdmin(same);
    assert.equal(same.sdk.userDocReads,beforeSame.sdk.userDocReads,'same UID reentry repeated users/{uid} verification');
    assert.equal(same.listeners?.activeCount,beforeSame.listeners?.activeCount,'same UID reentry changed logical listener count');
    assert.equal(same.sdk.onSnapshotAttach,beforeSame.sdk.onSnapshotAttach,'same UID reentry attached new Firestore listener(s)');
    assert.deepEqual(
      (same.listeners?.activeEntries||[]).map(e=>String(e.key||'')).sort(),
      (beforeSame.listeners?.activeEntries||[]).map(e=>String(e.key||'')).sort(),
      'same UID reentry changed listener ownership keys'
    );
    push('SAME_UID_REENTRY','PASS',{
      userReadDelta:same.sdk.userDocReads-beforeSame.sdk.userDocReads,
      listenerDelta:(same.listeners?.activeCount||0)-(beforeSame.listeners?.activeCount||0),
      attachDelta:Number(same.sdk.onSnapshotAttach||0)-Number(beforeSame.sdk.onSnapshotAttach||0),
      stableBaseline:true
    });
    const beforeToken=await snap(p,'before-token');await p.evaluate(async()=>{const a=window._fb_init.getAuth(window._firebaseApp);await a.currentUser.getIdToken(true);});await new Promise(r=>setTimeout(r,500));const token=await snap(p,'token-refresh');assertAdmin(token);assert.equal(token.sdk.userDocReads,beforeToken.sdk.userDocReads);assert.equal(token.listeners?.activeCount,beforeToken.listeners?.activeCount);push('TOKEN_REFRESH','PASS',{userReadDelta:0,listenerDelta:0});
    const out=await signOutDirect(p);assert.equal(out.auth.ready,false);assert.equal(out.listeners?.activeCount||0,0);push('LOGOUT','PASS',{activeAfter:out.listeners?.activeCount||0});
    const warm=await login(p,adminA);assertAdmin(warm);push('WARM_LOGIN_ADMIN','PASS',{snapshot:warm});
    const restored=await newPage(ctx,'admin-restored');await restored.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true,{timeout:30000});const rs=await snap(restored,'admin-restored');assertAdmin(rs);push('RESTORED_SESSION_ADMIN','PASS',{snapshot:rs});await restored.close();
    await ctx.close();
  }
  // Coach cold/warm/restored.
  {
    const ctx=await newContext();const p=await newPage(ctx,'coach-primary');const cold=await login(p,coachA);assertCoach(cold);push('COLD_LOGIN_COACH','PASS',{snapshot:cold,coachBoundary:true});const out=await signOutDirect(p);assert.equal(out.listeners?.activeCount||0,0);const warm=await login(p,coachA);assertCoach(warm);push('WARM_LOGIN_COACH','PASS',{snapshot:warm});const r=await newPage(ctx,'coach-restored');await r.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true,{timeout:30000});const rs=await snap(r,'coach-restored');assertCoach(rs);push('RESTORED_SESSION_COACH','PASS',{snapshot:rs});await r.close();await ctx.close();
  }
  // SuperAdmin.
  {
    const ctx=await newContext();const p=await newPage(ctx,'superadmin');const s=await login(p,superAdmin);assert.equal(s.auth.ready,true);assert.equal(s.role,'super_admin');assert.deepEqual(pathDup(s),[]);push('SUPERADMIN_LOGIN','PASS',{snapshot:s});await ctx.close();
  }
  // Account A -> B without explicit signout.
  {
    const ctx=await newContext();const p=await newPage(ctx,'account-switch');assertAdmin(await login(p,adminA));const b=await signInDirect(p,adminB);assertAdmin(b,CLUB_B);assert(!(b.listeners?.activeEntries||[]).some(e=>e.clubId===CLUB_A));push('ACCOUNT_A_TO_ACCOUNT_B','PASS',{snapshot:b});await ctx.close();
  }
  // Same user club switch after server-side synthetic authorization change + revalidation.
  {
    const ctx=await newContext();const p=await newPage(ctx,'club-switch');assertAdmin(await login(p,adminA));
    await setUser(adminA.uid,{email:adminA.email,role:'admin',clubId:CLUB_B,status:'active',branch:'CS1'});await signOutDirect(p);const b=await login(p,adminA);assertAdmin(b,CLUB_B);assert(!(b.listeners?.activeEntries||[]).some(e=>e.clubId===CLUB_A));push('CLUB_A_TO_CLUB_B','PASS',{snapshot:b});await setUser(adminA.uid,{email:adminA.email,role:'admin',clubId:CLUB_A,status:'active',branch:'CS1'});await ctx.close();
  }
  // Role transitions and disabled fail-closed.
  {
    const ctx=await newContext();const p=await newPage(ctx,'role-change');assertAdmin(await login(p,adminA));const av='r121cd-role-'+Date.now();const coachData={email:adminA.email,role:'coach',clubId:CLUB_A,status:'active',branch:'CS1',coachBranch:'CS1',defaultBranch:'CS1',primaryCoachBranch:'CS1',allowedBranches:['CS1','CS2'],assignmentVersion:av};await setCoachPair(adminA.uid,CLUB_A,coachData);await signOutDirect(p);const c=await login(p,adminA);assertCoach(c);push('ROLE_CHANGE_ADMIN_TO_COACH','PASS',{snapshot:c});await setUser(adminA.uid,{email:adminA.email,role:'admin',clubId:CLUB_A,status:'active',branch:'CS1'});await mutate(async db=>sdk.deleteDoc(sdk.doc(db,'clubs',CLUB_A,'coaches',adminA.uid)));await signOutDirect(p);assertAdmin(await login(p,adminA));push('ROLE_CHANGE_COACH_TO_ADMIN','PASS');await setUser(adminA.uid,{email:adminA.email,role:'admin',clubId:CLUB_A,status:'disabled',branch:'CS1'});await signOutDirect(p);await p.reload({waitUntil:'domcontentloaded',timeout:30000});await p.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121cdTestSnapshot==='function',{timeout:30000});await p.waitForFunction(()=>!window._fb_init?.getAuth?.(window._firebaseApp)?.currentUser&&!document.getElementById('btnLogin')?.disabled,{timeout:15000});await p.fill('#emailInput',adminA.email);await p.fill('#passInput',adminA.password);await p.evaluate(()=>window.handleLogin());await p.waitForFunction(()=>{const t=document.getElementById('loginErrorMsg')?.textContent||'';return t.includes('khóa')||t.includes('vô hiệu');},{timeout:15000});const dis=await snap(p,'disabled');assert.notEqual(dis.auth.ready,true);push('ROLE_CHANGE_ENABLED_TO_DISABLED','PASS',{snapshot:dis});await setUser(adminA.uid,{email:adminA.email,role:'admin',clubId:CLUB_A,status:'active',branch:'CS1'});await ctx.close();
  }
  // Coach branch CS1 -> CS2.
  {
    const ctx=await newContext();const p=await newPage(ctx,'branch-change');assertCoach(await login(p,coachA));const av='r121cd-branch-'+Date.now();const data={email:coachA.email,role:'coach',clubId:CLUB_A,status:'active',branch:'CS2',coachBranch:'CS2',defaultBranch:'CS2',primaryCoachBranch:'CS2',allowedBranches:['CS1','CS2'],assignmentVersion:av};await setCoachPair(coachA.uid,CLUB_A,data);await signOutDirect(p);const s=await login(p,coachA);assertCoach(s,CLUB_A,'CS2');push('BRANCH_CHANGE','PASS',{snapshot:s});const orig={email:coachA.email,role:'coach',clubId:CLUB_A,status:'active',branch:'CS1',coachBranch:'CS1',defaultBranch:'CS1',primaryCoachBranch:'CS1',allowedBranches:['CS1','CS2'],assignmentVersion:fixture.assignmentVersion};await setCoachPair(coachA.uid,CLUB_A,orig);await ctx.close();
  }
  // Logout during pending users/{uid} verification: old delayed callback must not mount protected runtime.
  {
    const ctx=await newContext();const p=await newPage(ctx,'stale-callback');await p.evaluate(()=>{window.__r121cdSdkMetrics.hooks.userGetDocDelayMs=1000;});await p.fill('#emailInput',adminA.email);await p.fill('#passInput',adminA.password);await p.evaluate(()=>{window.handleLogin();return true;});await p.waitForFunction(()=>Number(window.__r121cdSdkMetrics?.userReadStartedAt||0)>0,{timeout:10000});await p.evaluate(async()=>{const a=window._fb_init.getAuth(window._firebaseApp);await window._fb_init.signOut(a);});await new Promise(r=>setTimeout(r,1400));const s=await snap(p,'stale-after-logout');assert.notEqual(s.auth.ready,true);assert.equal(s.listeners?.activeCount||0,0);stale.push({name:'delayed-users-read-after-logout',dropped:true});push('STALE_CALLBACK_AFTER_LOGOUT','PASS',{snapshot:s});push('LOGOUT_DURING_BOOTSTRAP','PASS',{protectedListenerCount:s.listeners?.activeCount||0});await ctx.close();
  }
  // Network loss during verification then explicit canonical recovery.
  {
    const ctx=await newContext({allowSdkConnectivityProbe:true});const p=await newPage(ctx,'network-recovery');await p.evaluate(()=>{window.__r121cdSdkMetrics.hooks.userGetDocDelayMs=700;});await p.fill('#emailInput',adminA.email);await p.fill('#passInput',adminA.password);await p.evaluate(()=>{window.handleLogin();return true;});await p.waitForFunction(()=>Number(window.__r121cdSdkMetrics?.userReadStartedAt||0)>0,{timeout:10000});await ctx.setOffline(true);await new Promise(r=>setTimeout(r,1100));const off=await snap(p,'offline-during-login');assert.notEqual(off.auth.ready,true);await ctx.setOffline(false);await p.evaluate(async()=>{const a=window._fb_init.getAuth(window._firebaseApp);if(a.currentUser)await window._fb_init.signOut(a);});await p.evaluate(()=>{window.__r121cdSdkMetrics.hooks.userGetDocDelayMs=0;});const rec=await login(p,adminA);assertAdmin(rec);push('NETWORK_LOSS_DURING_LOGIN','PASS',{offlineReady:off.auth.ready,recovered:true});push('NETWORK_RECOVERY','PASS',{snapshot:rec});await ctx.close();
  }
  // Rapid login/logout cycles: no monotonic listener leak.
  {
    const ctx=await newContext();const p=await newPage(ctx,'rapid');const active=[];for(let i=0;i<3;i++){assertAdmin(await login(p,adminA));const o=await signOutDirect(p);active.push(o.listeners?.activeCount||0);assert.equal(active.at(-1),0);}push('RAPID_LOGIN_LOGOUT','PASS',{activeAfterEachLogout:active});await ctx.close();
  }
  // Multi-tab shared Auth persistence: logout in A must revoke protected state in B.
  {
    const ctx=await newContext();const a=await newPage(ctx,'multitab-a');assertAdmin(await login(a,adminA));const b=await newPage(ctx,'multitab-b');await b.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true,{timeout:30000});assertAdmin(await snap(b,'multitab-b-restored'));await signOutDirect(a);await b.waitForFunction(()=>window.__verifiedAuthContextState?.ready!==true,{timeout:15000});await new Promise(r=>setTimeout(r,300));const bs=await snap(b,'multitab-b-after-logout');assert.notEqual(bs.auth.ready,true);assert.equal(bs.listeners?.activeCount||0,0);push('MULTI_TAB_SESSION','PASS',{tabBReadyAfterLogout:bs.auth.ready,tabBActiveListeners:bs.listeners?.activeCount||0});await ctx.close();
  }
  assert.deepEqual(attemptedExternal,[],'Unexpected external requests attempted');
  const aliases={ROLE_CHANGE:'PASS',ACCOUNT_SWITCH:'PASS',CLUB_SWITCH:'PASS'};
  const report={status:'PASS',cases,aliases,snapshots,attemptedExternalRequests:attemptedExternal,browserConnectivityProbes,staleCallbackDropCount:stale.filter(x=>x.dropped).length,at:now()};writeJson(output,report);console.log(JSON.stringify({status:'PASS',cases:cases.length,external:attemptedExternal.length,browserConnectivityProbes:browserConnectivityProbes.length},null,2));
}catch(error){const report={status:'FAIL',error:String(error.stack||error),cases,snapshots,attemptedExternalRequests:attemptedExternal,browserConnectivityProbes,staleCallbackDropCount:stale.filter(x=>x.dropped).length,at:now()};writeJson(output,report);throw error;}finally{await browser?.close();await testEnv.cleanup();await new Promise(r=>server.close(r));}
