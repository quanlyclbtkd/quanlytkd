import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {root,STATIC_HOST,STATIC_PORT,PROJECT_ID} from './common.mjs';

const vendor=path.join(root,'tools/a9r13/vendor/firebase-10.7.1');
const xlsxVendor=path.join(root,'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js');
const html2canvasVendor=path.join(root,'tools/qr-v7/vendor/html2canvas.min.js');
const chartStub=`(function(){class Chart{constructor(ctx,config){this.ctx=ctx;this.config=config||{};this.data=this.config.data||{labels:[],datasets:[]};this.options=this.config.options||{};this.destroyed=false;}update(){return this;}destroy(){this.destroyed=true;}resize(){}stop(){}clear(){return this;}toBase64Image(){return 'data:image/png;base64,';}}Chart.register=function(){};Chart.defaults={};window.Chart=Chart;})();`;

const assetMap={
  'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js':'/test-assets/xlsx.bundle.js',
  'https://cdn.jsdelivr.net/npm/chart.js':'/test-assets/chart-stub.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js':'/test-assets/html2canvas.min.js'
};
function rewriteExternalAssets(text){for(const [from,to] of Object.entries(assetMap))text=text.replaceAll(from,to);return text;}

const appCdn='https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js';
const authCdn='https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
const fsCdn='https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};

function transformIndex(s){
  s=s.replace(/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">/g,'')
     .replace(/<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>/g,'')
     .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]+>/g,'');
  s=s.replaceAll(appCdn,'/vendor/firebase-app.js').replaceAll(authCdn,'/vendor/firebase-auth.js').replaceAll(fsCdn,'/vendor/firebase-firestore.js');
  s=s.replace('import { getFirestore, collection, doc, getDoc, getDocFromServer, onSnapshot,','import { getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocFromServer, onSnapshot,');
  s=s.replace('import { getAuth, signInWithEmailAndPassword,','import { getAuth, connectAuthEmulator, signInWithEmailAndPassword,');
  s=s.replace('window._fb_init = { initializeApp, getFirestore, accountingComponents,','window._fb_init = { initializeApp, getFirestore, connectFirestoreEmulator, accountingComponents,');
  s=s.replace('DocumentReference, getAuth, signInWithEmailAndPassword,','DocumentReference, getAuth, connectAuthEmulator, signInWithEmailAndPassword,');

  const marker='window._fb_init = { initializeApp, getFirestore, connectFirestoreEmulator';
  const idx=s.indexOf(marker);
  if(idx<0)throw new Error('R121E index transform marker missing');
  const end=s.indexOf(';',idx)+1;

  const instrument=`
    window.__r121eSdkMetrics={
      getDocCalls:0,getDocsCalls:0,onSnapshotAttach:0,onSnapshotDetach:0,
      activeSnapshotListeners:0,activeListenerPeak:0,authObserverAttach:0,
      userDocReads:0,queryPaths:{},snapshotPaths:{},
      docsReturnedByGetDoc:0,docsReturnedByGetDocs:0,snapshotDocsObserved:0,
      getDocsSizes:[],snapshotSizes:[],hooks:{userGetDocDelayMs:0}
    };
    const __r121ePath=(ref)=>String(ref?.path||ref?._key?.path?.canonicalString?.()||ref?._query?.path?.canonicalString?.()||'');
    const __r121eSnapSize=(snap)=>{
      try{
        if(typeof snap?.size==='number')return Number(snap.size)||0;
        if(typeof snap?.exists==='function')return snap.exists()?1:0;
        return 0;
      }catch{return 0;}
    };
    for(const __n of ['getDoc','getDocFromServer']){
      const __o=window._fb_init[__n];
      if(typeof __o==='function')window._fb_init[__n]=async function(ref,...a){
        const m=window.__r121eSdkMetrics;m.getDocCalls++;
        const p=__r121ePath(ref);m.queryPaths[p]=(m.queryPaths[p]||0)+1;
        if(/^users\\//.test(p)){m.userDocReads++;m.userReadStartedAt=Date.now();const d=Number(m.hooks?.userGetDocDelayMs||0);if(d>0)await new Promise(r=>setTimeout(r,d));}
        const out=await __o(ref,...a);m.docsReturnedByGetDoc+=__r121eSnapSize(out);return out;
      };
    }
    for(const __n of ['getDocs','getDocsFromServer']){
      const __o=window._fb_init[__n];
      if(typeof __o==='function')window._fb_init[__n]=async function(ref,...a){
        const m=window.__r121eSdkMetrics;m.getDocsCalls++;
        const p=__r121ePath(ref);m.queryPaths[p]=(m.queryPaths[p]||0)+1;
        const out=await __o(ref,...a);const n=__r121eSnapSize(out);
        m.docsReturnedByGetDocs+=n;m.getDocsSizes.push({path:p,size:n,at:Date.now()});return out;
      };
    }
    {
      const __o=window._fb_init.onSnapshot;
      window._fb_init.onSnapshot=function(ref,...a){
        const m=window.__r121eSdkMetrics;m.onSnapshotAttach++;m.activeSnapshotListeners++;
        m.activeListenerPeak=Math.max(m.activeListenerPeak,m.activeSnapshotListeners);
        const p=__r121ePath(ref);m.snapshotPaths[p]=(m.snapshotPaths[p]||0)+1;
        const args=[...a];
        const fnIndex=args.findIndex(x=>typeof x==='function');
        if(fnIndex>=0){
          const original=args[fnIndex];
          args[fnIndex]=function(snap,...rest){const n=__r121eSnapSize(snap);m.snapshotDocsObserved+=n;m.snapshotSizes.push({path:p,size:n,at:Date.now()});return original(snap,...rest);};
        }else{
          const obsIndex=args.findIndex(x=>x&&typeof x==='object'&&typeof x.next==='function');
          if(obsIndex>=0){
            const obs=args[obsIndex],next=obs.next;
            args[obsIndex]={...obs,next:function(snap,...rest){const n=__r121eSnapSize(snap);m.snapshotDocsObserved+=n;m.snapshotSizes.push({path:p,size:n,at:Date.now()});return next.call(obs,snap,...rest);}};
          }
        }
        const u=__o(ref,...args);let done=false;
        return function(){if(!done){done=true;m.onSnapshotDetach++;m.activeSnapshotListeners=Math.max(0,m.activeSnapshotListeners-1);}return u?.();};
      };
    }
    {
      const __o=window._fb_init.onAuthStateChanged;
      window._fb_init.onAuthStateChanged=function(...a){window.__r121eSdkMetrics.authObserverAttach++;return __o(...a);};
    }
    window.__r121eTestSnapshot=()=>({
      sdk:JSON.parse(JSON.stringify(window.__r121eSdkMetrics||{})),
      auth:{...(window.__verifiedAuthContextState||{})},
      role:window.userRole||'',branch:window.coachBranch||'',
      clubId:window.currentClubId||window.__store?.clubId||'',
      listeners:window.getListenerMetrics?.()||null,
      listenerDebug:window.debugListeners?.()||null,
      loginPerf:JSON.parse(JSON.stringify(window.__loginPerfMetrics||{})),
      readScale:JSON.parse(JSON.stringify(window.__readScaleMetrics||{})),
      perfStats:JSON.parse(JSON.stringify(window.__perfStats||{})),
      mobileStartup:JSON.parse(JSON.stringify(window.__mobileStartupPerf||{})),
      hydration:JSON.parse(JSON.stringify(window.__dataHydrationMetrics||{})),
      txMetrics:JSON.parse(JSON.stringify(window.__txListenerMetrics||{})),
      heap:(performance?.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize,totalJSHeapSize:performance.memory.totalJSHeapSize,jsHeapSizeLimit:performance.memory.jsHeapSizeLimit}:null)
    });
  `;
  s=s.slice(0,end)+instrument+s.slice(end);
  return rewriteExternalAssets(s);
}
function transformApp(s){
  s=s.replace(/authDomain:\s*"quanly-tst\.firebaseapp\.com"/g,`authDomain: "${PROJECT_ID}.firebaseapp.com"`)
     .replace(/projectId:\s*"quanly-tst"/g,`projectId: "${PROJECT_ID}"`)
     .replace(/storageBucket:\s*"quanly-tst\.firebasestorage\.app"/g,`storageBucket: "${PROJECT_ID}.firebasestorage.app"`);
  s=s.replace('const db = getFirestore(app);','const db = getFirestore(app); window._fb_init.connectFirestoreEmulator(db, "127.0.0.1", 8180);');
  s=s.replace('const auth = getAuth(app);','const auth = getAuth(app); window._fb_init.connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings:true});');
  s=s.replace('const secondaryAuth = getAuth(secondaryApp);','const secondaryAuth = getAuth(secondaryApp); window._fb_init.connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", {disableWarnings:true});');
  return rewriteExternalAssets(s);
}
function transformConfig(s){
  s=s.replace(/authDomain:\s*'quanly-tst\.firebaseapp\.com'/g,`authDomain: '${PROJECT_ID}.firebaseapp.com'`)
     .replace(/projectId:\s*'quanly-tst'/g,`projectId: '${PROJECT_ID}'`)
     .replace(/storageBucket:\s*'quanly-tst\.firebasestorage\.app'/g,`storageBucket: '${PROJECT_ID}.firebasestorage.app'`);
  s=s.replace('getFirestore,','getFirestore, connectFirestoreEmulator,').replace('getAuth,','getAuth, connectAuthEmulator,');
  s=s.replace('store.db           = getFirestore(app);','store.db           = getFirestore(app); connectFirestoreEmulator(store.db, "127.0.0.1", 8180);');
  s=s.replace('store.auth         = getAuth(app);','store.auth         = getAuth(app); connectAuthEmulator(store.auth, "http://127.0.0.1:9099", {disableWarnings:true});');
  s=s.replace('store.secondaryAuth = getAuth(secondaryApp);','store.secondaryAuth = getAuth(secondaryApp); connectAuthEmulator(store.secondaryAuth, "http://127.0.0.1:9099", {disableWarnings:true});');
  return rewriteExternalAssets(s);
}
function safeFile(urlPath){
  const raw=decodeURIComponent(urlPath.split('?')[0]);const rel=raw.replace(/^\/+/, '');
  const p=path.resolve(root,rel||'index.html');if(!p.startsWith(root+path.sep)&&p!==root)return null;return p;
}
export function createRuntimeServer(){
  return http.createServer((req,res)=>{try{
    const u=new URL(req.url,`http://${STATIC_HOST}:${STATIC_PORT}`);let pathname=u.pathname;
    let body,ext;
    if(pathname==='/vendor/firebase-app.js'||pathname==='/vendor/firebase-auth.js'||pathname==='/vendor/firebase-firestore.js'){
      const f=path.join(vendor,path.basename(pathname));body=fs.readFileSync(f,'utf8').replaceAll(appCdn,'/vendor/firebase-app.js');ext='.js';
    }else if(pathname==='/test-assets/xlsx.bundle.js'){body=fs.readFileSync(xlsxVendor);ext='.js';
    }else if(pathname==='/test-assets/html2canvas.min.js'){body=fs.readFileSync(html2canvasVendor);ext='.js';
    }else if(pathname==='/test-assets/chart-stub.js'){body=Buffer.from(chartStub);ext='.js';
    }else{
      const f=safeFile(pathname==='/'?'/index.html':pathname);
      if(!f||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('not found');}
      ext=path.extname(f).toLowerCase();body=fs.readFileSync(f);
      if(pathname==='/'||pathname==='/index.html')body=Buffer.from(transformIndex(body.toString('utf8')));
      else if(pathname==='/app.js')body=Buffer.from(transformApp(body.toString('utf8')));
      else if(pathname==='/js/firebase/config.js')body=Buffer.from(transformConfig(body.toString('utf8')));
      else if(ext==='.js'||ext==='.mjs')body=Buffer.from(rewriteExternalAssets(body.toString('utf8')));
    }
    res.writeHead(200,{'content-type':mime[ext]||'application/octet-stream','cache-control':'no-store','access-control-allow-origin':'*'});
    res.end(body);
  }catch(e){res.writeHead(500,{'content-type':'text/plain'});res.end(String(e.stack||e));}});
}
export async function startRuntimeServer(){
  const server=createRuntimeServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(STATIC_PORT,STATIC_HOST,resolve)});
  return server;
}
