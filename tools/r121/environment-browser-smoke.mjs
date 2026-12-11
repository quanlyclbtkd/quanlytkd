import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {loadPlaywright,browserExecutable} from '../test-runtime.mjs';

const fixture=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const output=process.argv[3];
assert(output,'output path required');
assert.match(fixture.projectId,/^demo-/);
assert.equal(fixture.firestoreHost,'127.0.0.1:8180');
assert.equal(fixture.authHost,'127.0.0.1:9099');
const root=path.resolve(import.meta.dirname,'../..');
const vendor=path.join(root,'tools/a9r13/vendor/firebase-10.7.1');
const cdn='https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js';
const files={
  '/vendor/firebase-app.js':fs.readFileSync(path.join(vendor,'firebase-app.js'),'utf8'),
  '/vendor/firebase-auth.js':fs.readFileSync(path.join(vendor,'firebase-auth.js'),'utf8').replaceAll(cdn,'/vendor/firebase-app.js'),
  '/vendor/firebase-firestore.js':fs.readFileSync(path.join(vendor,'firebase-firestore.js'),'utf8').replaceAll(cdn,'/vendor/firebase-app.js'),
};
const html=`<!doctype html><meta charset="utf-8"><title>R121 smoke</title><script type="module">
import {initializeApp} from '/vendor/firebase-app.js';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword,signOut} from '/vendor/firebase-auth.js';
import {initializeFirestore,connectFirestoreEmulator,doc,getDocFromServer,updateDoc} from '/vendor/firebase-firestore.js';
const cfg=${JSON.stringify({projectId:fixture.projectId,apiKey:'demo-key',authDomain:'localhost'})};
const app=initializeApp(cfg,'r121-browser-smoke');
const auth=getAuth(app);connectAuthEmulator(auth,'http://${fixture.authHost}',{disableWarnings:true});
const db=initializeFirestore(app,{experimentalForceLongPolling:true});connectFirestoreEmulator(db,'127.0.0.1',8180);
window.runSmoke=async fixture=>{
  const out={};
  await signInWithEmailAndPassword(auth,fixture.admin.email,fixture.admin.password);
  const club=await getDocFromServer(doc(db,'clubs',fixture.clubId)); out.adminReadClub=club.exists();
  const profile=doc(db,'clubs',fixture.clubId,'profiles',fixture.profileDocId);
  await updateDoc(profile,{paidUntil:'2026-11',paidMonths:['2026-10','2026-11'],tuitionMutationRevision:'r121-smoke-write'});
  out.adminWriteProfile=(await getDocFromServer(profile)).data().paidUntil==='2026-11';
  await signOut(auth);
  await signInWithEmailAndPassword(auth,fixture.coach.email,fixture.coach.password);
  try{await updateDoc(profile,{paidUntil:'2099-12',paidMonths:['2099-12'],tuitionMutationRevision:'forged'});out.coachDenied=false;}catch(e){out.coachDenied=e?.code==='permission-denied';out.coachCode=e?.code||String(e);}
  await signOut(auth);
  try{await getDocFromServer(profile);out.unauthDenied=false;}catch(e){out.unauthDenied=e?.code==='permission-denied';out.unauthCode=e?.code||String(e);}
  return out;
};
window.__ready=true;</script><body>R12.1 local smoke</body>`;
const server=http.createServer((req,res)=>{
  if(!['127.0.0.1:4173','localhost:4173'].includes(req.headers.host||'')){res.writeHead(403).end();return;}
  const pathname=new URL(req.url,'http://127.0.0.1:4173').pathname;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' http://127.0.0.1:8180 http://127.0.0.1:9099; img-src 'self' data: blob:");
  if(pathname==='/'||pathname==='/index.html'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);return;}
  if(files[pathname]){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'}).end(files[pathname]);return;}
  res.writeHead(404).end();
});
await new Promise((resolve,reject)=>server.listen(4173,'127.0.0.1',resolve).once('error',reject));
let browser;const attemptedExternal=[];const seen=[];
try{
  const pw=loadPlaywright(); browser=await pw.chromium.launch({executablePath:browserExecutable(pw),args:['--no-sandbox','--disable-background-networking']});
  const page=await browser.newPage();
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url()); seen.push(route.request().url());
    if(['http:','https:'].includes(u.protocol) && !['127.0.0.1','localhost'].includes(u.hostname)){attemptedExternal.push(route.request().url());await route.abort();return;}
    await route.continue();
  });
  await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__ready===true);
  const result=await page.evaluate(f=>window.runSmoke(f),fixture);
  assert.equal(result.adminReadClub,true);
  assert.equal(result.adminWriteProfile,true);
  assert.equal(result.coachDenied,true);
  assert.equal(result.unauthDenied,true);
  assert.deepEqual(attemptedExternal,[]);
  const report={status:'PASS',fixture:{projectId:fixture.projectId,clubId:fixture.clubId},result,attemptedExternalRequests:attemptedExternal,requestCount:seen.length,allHttpHosts:[...new Set(seen.filter(u=>/^https?:/i.test(u)).map(u=>new URL(u).host))],browserSDK:'firebase-web-10.7.1-vendored',at:new Date().toISOString()};
  fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
} catch(error){
  const report={status:'FAIL',error:String(error.stack||error),attemptedExternalRequests:attemptedExternal,requestCount:seen.length,at:new Date().toISOString()};
  fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');throw error;
} finally {await browser?.close();await new Promise(r=>server.close(r));}
