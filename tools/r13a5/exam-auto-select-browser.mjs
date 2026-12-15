// Full application with Firebase Auth, Firestore Rules and Web SDK on loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { encodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';
import { R13A5_RUNTIME_SHA256, R13A5_CACHE_TOKEN, R13A6_RUNTIME_SHA256, R13A6_CACHE_TOKEN, R13A7_RUNTIME_SHA256, R13A7_CACHE_TOKEN,
    verifyR13ACurrentCandidateTest } from '../r13a-current-test/r13a2c-candidate-authority.mjs';
import { R13A4_RUNTIME_SHA256 } from '../r13a-current-test/r13a4-candidate-authority.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [output, parentRoot] = process.argv.slice(2);
assert(output && parentRoot, 'Provide output JSON and the exact immediate parent SOURCE paths');
const sourceRuntime=runtimeHash(process.cwd());
assert([R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256].includes(sourceRuntime));
const isR13A7=sourceRuntime===R13A7_RUNTIME_SHA256;
const isR13A6=sourceRuntime===R13A6_RUNTIME_SHA256;
const parentRuntime=isR13A7?R13A6_RUNTIME_SHA256:isR13A6?R13A5_RUNTIME_SHA256:R13A4_RUNTIME_SHA256;
const moduleToken=isR13A7?R13A7_CACHE_TOKEN:isR13A6?R13A6_CACHE_TOKEN:R13A5_CACHE_TOKEN;
assert.equal(runtimeHash(path.resolve(parentRoot)),parentRuntime);
assert.equal(runtimeHash(path.resolve(parentRoot,'public')),parentRuntime);
const projectId = 'demo-a9r18-r13a5-exam';
assert.equal(process.env.GCLOUD_PROJECT, projectId);
for (const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) {
    assert.match(process.env[key] || '', /^127\.0\.0\.1:\d+$/u);
}
const verified = verifyR13ACurrentCandidateTest(process.cwd(), import.meta.url);
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const dbPort = Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]);
const source = path.join(process.cwd(),'public');
const parentSource = path.resolve(parentRoot,'public');
const checkpointReferenceError = '_checkExamCancellationCheckpoint is not defined';
const cdn = 'https://www.gstatic.com/firebasejs/10.7.1/';
const vendor = path.resolve('tools/a9r13/vendor/firebase-10.7.1');
const belt = 'Đai vàng - Cấp 7', target = 'Đai xanh lá - Cấp 6', previous = 'Đai trắng 2 vạch - Cấp 8';
const month = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit'}).format(new Date());
const quarter = month.slice(0,4)+'-Q'+Math.ceil(Number(month.slice(5))/3);
const club = 'exam-a5-demo', revision = 'exam-a5-local-proof';
const password = 'Loopback-Exam-A5-Only!';
const proof = {runtimeSHA256:verified.identity.runtimeSHA256, sdk:'10.7.1', viewport:'390x844',
    projectId, period:quarter, results:{}, actionDeltas:[], expectedErrors:[], unexpectedErrors:[],
    checkpointListenerErrors:[]};
const profiles = new Map();
function add(id, options={}) {
    profiles.set(id, { name:id, belt, branch:'CS1', ...options });
}
add('manual-unpaid');
add('paid-a');
add('paid-z-cs2',{branch:'CS2'});
for (let index=1;index<=43;index++) add('paid-page-'+String(index).padStart(2,'0'));
add('wrong-source');
add('wrong-target');
add('cancelled');
add('newly-upgraded',{upgradedFrom:previous,upgradedAt:month});
add('other-belt',{belt:'Đai đỏ - Cấp 4',name:'Nguyễn Ánh Dương'});
add('collect-once');
const counted = ['getDoc','getDocFromServer','getDocs','getDocsFromServer','getCountFromServer','onSnapshot',
    'loadExamQuarterEvidence','requestExamQuarterRefresh','writeBatch','runTransaction','setDoc','addDoc','updateDoc','deleteDoc'];
const expectAll = [...profiles.keys()].filter(id=>id.startsWith('paid-')).sort();
const expectCS1 = expectAll.filter(id=>profiles.get(id).branch==='CS1');
let server, browser, env, auth;

function fixtureHtml(root, fallback) {
    let html=fs.readFileSync(path.join(root,'index.html'),'utf8');
    if(fallback){
        const legacyScript = /<script defer src="app\.js\?v=[^"]+"><\/script>/u;
        assert.match(html,legacyScript);
        html=html.replace(legacyScript,'<script type="module" src="./js/main.js?v='+moduleToken+'"></script>');
    }
    const mark='    window._fb_init = { initializeApp, getFirestore,';
    const start=html.indexOf(mark);
    assert(start>0);
    const end=html.indexOf('};',start)+2;
    const init=[
        'import { initializeFirestore, connectFirestoreEmulator } from "'+cdn+'firebase-firestore.js";',
        'import { connectAuthEmulator } from "'+cdn+'firebase-auth.js";',
        'import { SDK_VERSION } from "'+cdn+'firebase-app.js";',
        'const test = window.__a5Test = { sdk:SDK_VERSION, traces:[], calls:Object.fromEntries('+JSON.stringify(counted)+'.map(k=>[k,0])) };',
        'const dbs=new WeakMap(), auths=new WeakMap();',
        'const localApp=(_,name)=>initializeApp({projectId:'+JSON.stringify(projectId)+',apiKey:"demo-key",authDomain:"localhost"},name);',
        'const localDb=app=>{ if(!dbs.has(app)){const db=initializeFirestore(app,{experimentalForceLongPolling:true});connectFirestoreEmulator(db,"127.0.0.1",'+dbPort+');dbs.set(app,db);}return dbs.get(app); };',
        'const localAuth=app=>{if(!auths.has(app)){const value=getAuth(app);connectAuthEmulator(value,"http://'+authHost+'",{disableWarnings:true});auths.set(app,value);}return auths.get(app);};',
    ].join('\n');
    const override=html.slice(start,end)
        .replace('initializeApp, getFirestore,','initializeApp:localApp, getFirestore:localDb,')
        .replace('getAuth, signInWithEmailAndPassword,','getAuth:localAuth, signInWithEmailAndPassword,');
    const observe=[
        'for(const name of Object.keys(test.calls)){',
        ' const original=window._fb_init[name];if(typeof original!=="function")continue;',
        ' window._fb_init[name]=(...args)=>{',
        '  test.calls[name]++;',
        '  test.traces.push({name,path:args[0]?.path || args[0]?._query?.path?.canonicalString?.() || null});',
        '  if(name==="getDocFromServer" && test.holdPoint?.(args[0])) return test.pointRelease.then(()=>original(...args));',
        '  const result=original(...args);',
        '  if(name==="writeBatch" && test.batchGate){const commit=result.commit.bind(result);result.commit=async()=>{test.batchStarted=true;await test.batchGate;return commit();};}',
        '  return result;',
        ' };',
        '}',
    ].join('\n');
    return html.slice(0,start)+init+'\n'+override+'\n'+observe+html.slice(end);
}

async function boot() {
    const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
        '.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon'};
    server=http.createServer((req,res)=>{
        const url=new URL(req.url,'http://127.0.0.1');
        const match=/^\/(main|fallback|parent)\/(.*)$/u.exec(decodeURIComponent(url.pathname));
        if(!match){res.writeHead(404).end();return;}
        const rel=match[2] || 'index.html';
        const root=match[1]==='parent' ? parentSource : source;
        const actual=path.resolve(root,rel);
        if(!actual.startsWith(root+path.sep)||!fs.existsSync(actual)||!fs.statSync(actual).isFile()){
            res.writeHead(404).end();return;
        }
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Content-Type',mime[path.extname(actual)]||'application/octet-stream');
        res.end(rel==='index.html'?fixtureHtml(root,match[1]==='fallback'):fs.readFileSync(actual));
    });
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
    return 'http://127.0.0.1:'+server.address().port;
}

async function seed() {
    const email='admin@exam-a5-demo.example.test';
    const response=await fetch('http://'+authHost+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert(response.ok,'Auth Emulator seed');
    const uid=(await response.json()).localId;
    auth={email,uid};
    await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore();
        const batch=sdk.writeBatch(db);
        const ref=(...parts)=>sdk.doc(db,'clubs',club,...parts);
        batch.set(sdk.doc(db,'users',uid),{role:'admin',clubId:club,status:'active',branch:'CS1'});
        batch.set(ref(),{clubName:'Exam local QA',expiryDate:'2030-12-31',accountStatus:'active',examEnabled:true,examCancellationR15:'test-only'});
        batch.set(ref('settings','main_config'),{branchCount:2});
        batch.set(ref('settings','general'),{examFee:250000});
        batch.set(ref('examObligations',quarter),{
            schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',phase:'ACTIVE',
            period:quarter,revision,historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{},
        });
        batch.set(ref('settings','exam_export_checkpoint_r15'),{
            schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp(),
        });
        for(const [id,profile] of profiles) {
            batch.set(ref('profiles',id),{
                profileId:id,status:'active',displayName:profile.name,joinDate:month+'-01',
                tuitionFee:100000,paidUntil:month,paidMonths:[month],...profile,
            });
            if(!id.startsWith('paid-') && !['cancelled','newly-upgraded','wrong-source','wrong-target'].includes(id)) continue;
            const receiptId='fee-'+id, amount=250000, date=month+'-01';
            const receipt=encodeFinancialDocument({
                type:'Lệ phí thi',amount,examAmount:amount,profileId:id,examPeriod:quarter,examWriteRevision:revision,
                examTitle:'Kỳ thi demo', date,txMonth:month,branch:profile.branch,timestamp:Date.parse(date),
                currentBeltAtPayment:id==='wrong-source'?previous:belt,
                examTargetBelt:id==='wrong-target'?'Đai xanh dương - Cấp 5':target,
                accountingMonths:[month],primaryAccountingMonth:month,
            });
            const claim={receiptId,amount,origin:'payment',authorityRevision:revision};
            if(id==='cancelled'){
                const marker={receiptId,profileId:id,period:quarter,revision,amount,actorUid:uid,reason:'Fixture',at:sdk.Timestamp.now()};
                receipt.examCancellationR15=marker;
                claim.examCancellationR15=marker;
                batch.set(ref('examObligations',quarter,'cancellations',receiptId),marker);
            }
            batch.set(ref('transactions',receiptId),receipt);
            batch.set(ref('examObligations',quarter,'participants',id),claim);
        }
        await batch.commit();
    });
}

async function enter(origin, variant='main', width=390) {
    const context=await browser.newContext({
        viewport:{width,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block',
        timezoneId:'Asia/Ho_Chi_Minh',
    });
    const requests=[];
    await context.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.href.startsWith(cdn) && /^firebase-(app|auth|firestore)\.js$/u.test(path.basename(url.pathname))){
            await route.fulfill({contentType:'application/javascript',path:path.join(vendor,path.basename(url.pathname))});return;
        }
        if(url.hostname==='fonts.googleapis.com'){await route.fulfill({contentType:'text/css',body:''});return;}
        if([origin,'http://'+authHost,'http://127.0.0.1:'+dbPort].includes(url.origin)){
            requests.push(url.pathname+url.search);await route.continue();return;
        }
        await route.abort('blockedbyclient');
    });
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    const checkpointModule='/'+variant+'/js/listeners/exam.';
    page.on('pageerror',e=>{
        if(e.message===checkpointReferenceError && e.stack?.includes(checkpointModule+'listeners.js')){
            proof.checkpointListenerErrors.push({variant,channel:'pageerror',message:e.message});
        } else proof.unexpectedErrors.push(e.message);
    });
    page.on('console',e=>{
        if(e.type()!=='error')return;
        const line=e.text();
        if(line.includes('r13a5-fixture-batch-failure')) proof.expectedErrors.push('controlled-upgrade-rejection');
        else if(line.includes('Runtime error:') && line.includes(checkpointReferenceError) && line.includes(checkpointModule)){
            proof.checkpointListenerErrors.push({variant,channel:'console',message:checkpointReferenceError});
        } else if(!/ERR_BLOCKED_BY_CLIENT/u.test(line))proof.unexpectedErrors.push(line.slice(0,300));
    });
    page.on('dialog',d=>d.type()==='prompt'?d.accept('250000'):d.accept());
    await page.goto(origin+'/'+variant+'/index.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__a5Test?.sdk==='10.7.1' && window.__appLoaded && !!window.TuitionCommandBoundary,{}, {timeout:16000});
    await page.locator('#emailInput').fill(auth.email);
    await page.locator('#passInput').fill(password);
    await page.locator('#btnLogin').click();
    await page.waitForFunction(()=>window.__verifiedAuthContextState?.role==='admin'
        && window.__verifiedAuthContextState?.ready && !!window.__store?.profiles?.['manual-unpaid'],{}, {timeout:18000});
    await page.evaluate(()=>{
        const t=window.__a5Test;
        const service=window.FinanceService;
        const load=service.loadExamQuarterEvidence.bind(service);
        service.loadExamQuarterEvidence=(...args)=>{t.calls.loadExamQuarterEvidence++;return load(...args);};
        const refresh=window.requestExamQuarterRefresh;
        window.requestExamQuarterRefresh=(...args)=>{t.calls.requestExamQuarterRefresh++;return refresh(...args);};
    });
    return {page,context,requests};
}
async function openExam(page){
    await page.locator('#mobileNavMore').tap();
    await page.locator('#mobileMoreExam').tap();
}
const button=page=>page.locator('#selectPaidExamStudents');
const status=page=>page.locator('#examAutoSelectStatus');
const ids=page=>page.evaluate(()=>window.ExamRoster.getSelection().ids.sort());
const calls=page=>page.evaluate(()=>({...window.__a5Test.calls}));
async function noActionIO(page,label,act){
    const start=await page.evaluate(()=>window.__a5Test.traces.length);
    const before=await calls(page);
    const result=await act();
    const after=await calls(page);
    const delta=Object.fromEntries(counted.map(key=>[key,after[key]-before[key]]));
    const unexpected=Object.values(delta).some(Boolean);
    const trace=unexpected ? await page.evaluate(index=>window.__a5Test.traces.slice(index),start) : [];
    assert(!unexpected,label+' '+JSON.stringify({delta,trace}));
    proof.actionDeltas.push({label,...delta});
    return result;
}
async function ready(page) {
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete===true
        && !document.getElementById('selectPaidExamStudents').disabled,{}, {timeout:16000});
}
async function setBelt(page) {
    await page.locator('#exam_filter_belt').selectOption(belt);
}
async function waitStatus(page,re) {
    await page.waitForFunction(reg=>new RegExp(reg,'u').test(document.getElementById('examAutoSelectStatus')?.textContent),re.source);
}
const mark = (key, result=true) => {proof.results[key]=result;console.log('PASS',key);};

async function reproduceCheckpointListenerError(page, label) {
    const referenceError=page.waitForEvent('pageerror',{
        predicate:error=>error.message===checkpointReferenceError
            && error.stack?.includes('/js/listeners/exam.listeners.js'),
        timeout:12000,
    });
    const profileUpdate=env.withSecurityRulesDisabled(async ctx=>{
        const ref=sdk.doc(ctx.firestore(),'clubs',club,'profiles','paid-z-cs2');
        await sdk.updateDoc(ref,{displayName:'Synthetic listener probe '+label});
    });
    const [error]=await Promise.all([referenceError,profileUpdate]);
    return error.message;
}

try {
    env=await initializeTestEnvironment({
        projectId,firestore:{host:'127.0.0.1',port:dbPort,rules:fs.readFileSync('firestore.rules','utf8')},
    });
    await seed();
    const origin=await boot();
    const pw=loadPlaywright();
    browser=await pw.chromium.launch({headless:true,executablePath:browserExecutable(pw),args:['--no-sandbox','--disable-background-networking']});
    const main=await enter(origin);
    const {page}=main;
    await page.evaluate(period=>{
        const t=window.__a5Test;
        t.pointRelease=new Promise(resolve=>{t.releasePoint=resolve;});
        t.holdPoint=ref=>ref.path.endsWith('/examObligations/'+period);
    },quarter);
    await openExam(page);
    assert(await button(page).isDisabled());
    assert.equal(await button(page).getAttribute('aria-describedby'),'examAutoSelectStatus');
    assert.equal(await status(page).getAttribute('aria-live'),'polite');
    assert(await status(page).isVisible());
    assert.match(await status(page).textContent(),/Chọn một cấp đai/u);
    assert.equal(await button(page).evaluate(el=>getComputedStyle(el).cursor),'not-allowed');
    const nativeDisabled=await button(page).evaluate(el=>{
        let clicks=0;
        const capture=()=>clicks++;
        el.addEventListener('click',capture);el.click();el.removeEventListener('click',capture);
        return clicks;
    });
    assert.equal(nativeDisabled,0);
    mark('defaultDisabledWithExplanation');
    await setBelt(page);
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='LOADING');
    await waitStatus(page,isR13A7?/Đang tải và xác minh phiếu/u:/Đang tải và xác minh/u);
    assert(await button(page).isDisabled());
    await page.evaluate(()=>{window.__a5Test.holdPoint=null;window.__a5Test.releasePoint();});
    await ready(page);
    assert.equal(await page.locator('#exam_filter_belt').inputValue(),belt);
    mark('existingListenerReenablesWithoutChangingBelt');

    await noActionIO(page,'verified quarter, all branches',()=>button(page).tap());
    assert.deepEqual(await ids(page),expectAll);
    assert.match(await page.locator('#toastMessage').textContent(),new RegExp('Đã chọn '+expectAll.length+' võ sinh','u'));
    assert(await page.locator('#examList tr[data-exam-profile-id]').count()===40);
    await page.locator('#examProfilePages button[data-page-step="1"]').tap();
    assert(await page.locator('#examList input[value="paid-z-cs2"]').isChecked());
    mark('correctBeltTargetCancellationUpgradeAndAllPages',{selected:expectAll.length});
    await page.locator('#filterBranch').selectOption('CS1');
    await ready(page);
    await noActionIO(page,'CS1 filter',()=>button(page).tap());
    assert.deepEqual(await ids(page),expectCS1);
    mark('branchFilter',{selected:expectCS1.length});
    await page.locator('#filterBranch').selectOption('all');
    await ready(page);

    const search=page.locator('#searchInput');
    await search.fill('nguyen anh duong');
    await page.locator('#examList tr[data-exam-profile-id="other-belt"]').waitFor();
    await ready(page);
    await noActionIO(page,'normalized search across belts, 0 eligible',()=>button(page).tap());
    assert.deepEqual(await ids(page),[]);
    assert.match(await page.locator('#toastMessage').textContent(),/Chưa có chứng từ/u);
    mark('normalizedSearchAcrossBeltsAndZeroMatches');
    await search.fill('');
    await page.locator('#examList input[value="manual-unpaid"]').waitFor();
    await page.locator('#examList input[value="manual-unpaid"]').check();
    assert.deepEqual(await ids(page),['manual-unpaid']);

    const blocked = await noActionIO(page,'blocked actions and permission feedback',()=>page.evaluate(paymentOnly=>{
        const service=window.FinanceService, owner=window.ExamRoster;
        const getter=paymentOnly?'getExamAutoSelectReadiness':'getExamQuarterView';
        const read=service[getter];
        const exact=read.call(service);
        const results={};
        const apply=name=>{
            window.updateNextBeltPreview();
            results[name]={ result:window.selectPaidStudents(), disabled:document.getElementById('selectPaidExamStudents').disabled,
                message:document.getElementById('examAutoSelectStatus').textContent,
                checked:document.querySelector('#examList input[value="manual-unpaid"]').checked };
        };
        try {
            delete window.ExamRoster;apply('missingOwner');window.ExamRoster=owner;
            service[getter]=undefined;apply('missingGetter');
            const variants=paymentOnly?{
                denied:{reason:'quarter-access-denied',ready:false},
                retained:{reason:'quarter-stale',ready:false},
                timeout:{reason:'quarter-sdk-draining',ready:false},
                partial:{reason:'payment-source-incomplete',ready:false},
            }:{
                denied:{accessDenied:true}, retained:{retainedEvidence:true}, timeout:{state:'PARTIAL',readFailure:'read-timeout',sdkDraining:true},
                partial:{state:'PARTIAL',verifiedComplete:false,freshnessState:'INCOMPLETE'},
            };
            for(const [name,state] of Object.entries(variants)){
                service[getter]=()=>({...exact,...state});
                apply(name);
            }
            service[getter]=read;
            Object.defineProperty(navigator,'onLine',{configurable:true,value:false});apply('offline');
            delete navigator.onLine;
        } finally {service[getter]=read;window.ExamRoster=owner;delete navigator.onLine;window.updateNextBeltPreview();}
        return results;
    },isR13A7));
    const staleMessage=isR13A7?/hết hạn/u:/đã cũ/u;
    const messages={missingOwner:/khởi tạo/u,missingGetter:/khởi tạo/u,denied:/chưa có quyền/u,retained:staleMessage,
        timeout:isR13A7?/chờ máy chủ/u:/vẫn đang xử lý/u,partial:/Chưa xác minh đủ/u,offline:/ngoại tuyến/u};
    for(const [name,rr] of Object.entries(blocked)){
        assert(!rr.result && rr.disabled && rr.checked,name);assert.match(rr.message,messages[name],name);
    }
    mark('blockedActionsPreserveManualSelection',blocked);
    if (isR13A6 || isR13A7) {
        const connectivity=async()=>{
            await page.evaluate(()=>{
                Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
                window.dispatchEvent(new Event('offline'));
            });
            await waitStatus(page,/ngoại tuyến/u);
            assert(await button(page).isDisabled());
            await page.evaluate(()=>{
                delete navigator.onLine;
                window.dispatchEvent(new Event('online'));
            });
            await ready(page);
        };
        if (isR13A7) {
            const before=await page.evaluate(()=>({calls:{...window.__a5Test.calls},trace:window.__a5Test.traces.length}));
            await connectivity();
            const after=await calls(page);
            const traces=await page.evaluate(start=>window.__a5Test.traces.slice(start),before.trace);
            const delta=Object.fromEntries(counted.map(key=>[key,after[key]-before.calls[key]]));
            // The real online event also reaches Attendance's inherited shift
            // owner. Keep that point read in the connectivity metric, never in a click.
            assert(delta.getDoc<=1 && traces.every(event=>event.name==='getDoc' && event.path==='clubs/'+club+'/settings/shifts'),
                JSON.stringify({delta,traces}));
            assert(Object.entries(delta).every(([key,n])=>key==='getDoc'||n===0),JSON.stringify(delta));
            mark('connectivityChangesUpdateButtonWithoutExamSdk',{delta,traces});
        } else {
            await noActionIO(page,'offline and online presentation',connectivity);
            mark('connectivityChangesUpdateButtonWithoutSdk');
        }
        assert.deepEqual(await ids(page),['manual-unpaid']);
    }

    async function armExpiry(stage) {
        await page.evaluate(({phase,paymentOnly})=>{
            const service=window.FinanceService, now=Date.now;
            const get=paymentOnly?service.getExamAutoSelectReadiness:service.getExamQuarterView;
            const render=window.renderExamList, next=window.isNewlyUpgradedExamStudent;
            const sample=()=>{const state=get.call(service);return paymentOnly
                ? state.ready ? 'CURRENT' : state.reason==='quarter-stale' ? 'STALE' : state.reason
                : state.freshnessState;};
            const checkedAt=paymentOnly?get.call(service).verifiedAt:get.call(service).lastSuccessfulReadAt;
            const result=window.__a5Test.expiry={};
            let scans=0, advancing=false;
            const expired=()=>{Date.now=()=>checkedAt+60001;advancing=true;};
            const btn=document.getElementById('selectPaidExamStudents');
            btn.addEventListener('click',()=>{
                Date.now=()=>checkedAt+59999;
                result.before=sample();
            },{capture:true,once:true});
            window.renderExamList=(...args)=>{
                if(phase==='render') expired();
                const reply=render(...args);
                if(phase==='scan') window.isNewlyUpgradedExamStudent=(...values)=>{
                    scans++;
                    expired();
                    return next(...values);
                };
                return reply;
            };
            window.addEventListener('click',()=>{
                result.after=sample();
                result.advanced=advancing;
                result.scans=scans;
                result.checked=document.querySelector('#examList input[value="manual-unpaid"]').checked;
                result.disabled=btn.disabled;
                Date.now=now;
                window.renderExamList=render;
                window.isNewlyUpgradedExamStudent=next;
            },{once:true});
        },{phase:stage,paymentOnly:isR13A7});
    }
    for(const stage of ['render','scan']){
        await ready(page);
        await armExpiry(stage);
        await noActionIO(page,'clock boundary '+stage,()=>button(page).tap());
        const race=await page.evaluate(()=>window.__a5Test.expiry);
        assert(race.advanced && race.checked && race.disabled && race.before==='CURRENT' && race.after==='STALE',JSON.stringify(race));
        if(stage==='scan')assert(race.scans>0);
        assert.match(await status(page).textContent(),staleMessage);
        assert.deepEqual(await ids(page),['manual-unpaid']);
        await page.evaluate(()=>window.updateNextBeltPreview());
        mark('expiryDuring'+stage,race);
    }

    const results = [];
    for(const failure of [true,false]){
        await page.evaluate(()=>{
            const t=window.__a5Test;
            t.batchStarted=false;
            t.batchGate=new Promise((resolve,reject)=>{t.finishBatch=resolve;t.failBatch=()=>reject(new Error('r13a5-fixture-batch-failure'));});
        });
        await page.locator('#btnBatchUpgrade').tap();
        await page.waitForFunction(()=>window.__a5Test.batchStarted);
        assert(await button(page).isDisabled());
        assert.match(await status(page).textContent(),/đang xác nhận/u);
        await noActionIO(page,'while confirming upgrade',()=>page.evaluate(()=>window.selectPaidStudents()));
        await page.evaluate(reject=>{
            const t=window.__a5Test;
            if(reject)t.failBatch();else t.finishBatch();
            t.batchGate=null;
        },failure);
        await ready(page);
        results.push({failed:failure,restored:!await button(page).isDisabled()});
    }
    mark('upgradePendingSuccessAndFailure',results);
    await page.waitForFunction(()=>window.__store?.profiles?.['manual-unpaid']?.belt==='Đai xanh lá - Cấp 6');

    const collected=await page.evaluate(async()=>{
        const first=await window.quickCollectExam('collect-once','CS1');
        const second=await window.quickCollectExam('collect-once','CS1');
        return {first,second};
    });
    assert.deepEqual(collected,{first:true,second:false});
    await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore();
        const rows=await sdk.getDocs(sdk.query(sdk.collection(db,'clubs',club,'transactions'),sdk.where('profileId','==','collect-once')));
        const claim=await sdk.getDoc(sdk.doc(db,'clubs',club,'examObligations',quarter,'participants','collect-once'));
        assert.equal(rows.size,1);
        assert.equal(claim.data()?.receiptId,rows.docs[0].id);
    });
    mark('examCollectionIdentityCheckedAgainstRealLedger',collected);

    const fallback=await enter(origin,'fallback',390);
    await openExam(fallback.page);
    await setBelt(fallback.page);
    await ready(fallback.page);
    const relevant = new Set(['app.js','js/main.js','js/ui/tabs.js','js/ui/examRoster.js',
        'js/listeners/exam.listeners.js','js/listeners/profiles.listeners.js']);
    if (isR13A6 || isR13A7) relevant.add('js/services/finance.service.js');
    for (const state of [main,fallback]) {
        const paths=state.requests.map(raw=>{
            const url=new URL(raw,'http://test');
            return [url.pathname.replace(/^\/(?:main|fallback)\//u,''),url.searchParams.get('v')];
        }).filter(([file])=>relevant.has(file));
        assert.equal(new Set(paths.map(([file])=>file)).size,relevant.size);
        assert(paths.every(([file,token])=>token===(file==='app.js'&&!isR13A7?R13A5_CACHE_TOKEN:moduleToken)),JSON.stringify(paths));
    }
    mark('mainAndFallbackCacheTokens');
    await fallback.context.close();

    await ready(page);
    let candidateError=null;
    async function verifyProfileProjection(page, name) {
        const before=await page.evaluate(()=>({...window.__a5Test.calls}));
        await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(
            sdk.doc(ctx.firestore(),'clubs',club,'profiles','paid-z-cs2'),{displayName:name}));
        await page.waitForFunction(expected=>window.__store?.profiles?.['paid-z-cs2']?.displayName===expected
            && window.__store?._lastExamRenderReason==='full-profiles-authoritative-snapshot',name);
        const after=await page.evaluate(()=>({...window.__a5Test.calls}));
        if (isR13A7) for (const key of ['getDocFromServer','getDocsFromServer','getCountFromServer','onSnapshot','loadExamQuarterEvidence'])
            assert.equal(after[key],before[key],key);
        return Object.fromEntries(Object.keys(before).map(key=>[key,after[key]-before[key]]));
    }
    let profileDelta;
    if (isR13A6 || isR13A7) profileDelta=await verifyProfileProjection(page,'Synthetic listener probe candidate');
    else candidateError=await reproduceCheckpointListenerError(page,'candidate');
    const parent=await enter(origin,'parent',390);
    await openExam(parent.page);
    await setBelt(parent.page);
    await ready(parent.page);
    let parentError=null;
    if (isR13A7) await verifyProfileProjection(parent.page,'Synthetic listener probe parent');
    else parentError=await reproduceCheckpointListenerError(parent.page,'parent');
    if (isR13A7) assert.deepEqual(proof.checkpointListenerErrors,[]);
    else if (isR13A6) assert(!proof.checkpointListenerErrors.some(entry=>entry.variant!=='parent'));
    else assert.equal(candidateError,parentError);
    mark(isR13A7?'profileListenerUpdatesWithoutCheckpointRead':isR13A6?'profileListenerUpdatesWithoutParentError'
        :'profileListenerConsoleErrorReproducedOnPinnedParent',{
        parentRuntimeSHA256:parentRuntime, candidateError, parentError, profileDelta,
        trigger:'Server-confirmed profile update while Exam is active and the quarter has a ledger',
        excludedFromAutoSelectActionMeasurement:true,
    });
    await parent.context.close();
    await main.context.close();
    assert.deepEqual(proof.unexpectedErrors,[]);
    proof.status='PASS';
} catch(error){
    proof.status='FAIL';
    proof.error=String(error.stack||error);
    throw error;
} finally {
    await browser?.close();
    if(server) await new Promise(resolve=>server.close(resolve));
    await env?.cleanup();
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
}

