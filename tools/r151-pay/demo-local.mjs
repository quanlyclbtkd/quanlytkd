import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { encodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import { certifyExamQuarter } from '../../js/services/examQuarterCertification.js';
import { digest, fileDigest, runtimeHash } from '../v11r2/cutover.mjs';
import { expectedManifestSHA256 } from '../r15-cancellation/test-pin.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const projectId = 'demo-a9r18-r151-check';
const firestoreHost = '127.0.0.1:8180';
const authHost = '127.0.0.1:9099';
const origin = 'http://127.0.0.1:4173';
const email = 'admin-r151@example.test';
const password = 'R151-Demo-Thu-2026!';
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
assert(process.env.R15_LOOPBACK_GUARD && process.env.LD_PRELOAD === process.env.R15_LOOPBACK_GUARD);
const manifestFile = fs.readFileSync(path.join(root,'tools/r15-cancellation/TEST_AUTHORITY.json'),'utf8');
assert.equal(digest(manifestFile),expectedManifestSHA256);
const manifest = JSON.parse(manifestFile);
assert.equal(manifest.productionRelease,'HOLD');
assert.equal(manifest.releaseAuthorized,false);
const runtime = runtimeHash(root);
assert.equal(runtime,manifest.runtimeSHA256);
assert.equal(runtimeHash(path.join(root,'public')),runtime);
assert.equal(fileDigest(path.join(root,'firestore.rules')),manifest.rulesSHA256);
assert.equal(fileDigest(path.join(root,'firestore.indexes.json')),manifest.indexesSHA256);
const clubId = 'demo-r151-clb';
const operatorUid = 'demo-r151-operator';
const period = '2026-Q4';
const belt = 'Đai vàng - Cấp 7';
const fee = 300000;

const env = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8180,
    rules:fs.readFileSync(path.join(root,'firestore.rules'),'utf8')}});
const signUp = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),
});
assert(signUp.ok,'Demo Auth sign-up failed');
const uid = (await signUp.json()).localId;
await env.withSecurityRulesDisabled(async context => {
    const db=context.firestore(), batch=sdk.writeBatch(db), club=sdk.doc(db,'clubs',clubId);
    batch.set(sdk.doc(db,'users',uid),{clubId,role:'admin',status:'active',branch:'CS1'});
    batch.set(club,{clubName:'CLB Kiểm thử R15.1',accountStatus:'active',expiryDate:'2099-12-31',
        examEnabled:true,examCancellationR15:'test-only'});
    batch.set(sdk.doc(club,'settings','main_config'),{branchCount:2});
    batch.set(sdk.doc(club,'settings','general'),{examFee:fee});
    batch.set(sdk.doc(club,'settings','inventory_stats'),{'Võ phục|||Size 1m_balance':5,'Võ phục|||Size 1m_out':0});
    for (const [id,displayName] of [['demo-hoc','Demo Học phí'],['demo-thi','Demo Thi đai'],
        ['demo-gop','Demo Thu gộp'],['demo-huy','Demo Hủy ghi nhận']]) {
        batch.set(sdk.doc(club,'profiles',id),{profileId:id,displayName,branch:'CS1',status:'active',belt,
            joinDate:'2026-10-01',tuitionFee:100000,paidMonths:['2026-10','2026-11'],paidUntil:'2026-11'});
    }
    await batch.commit();
});
const certified = await certifyExamQuarter({db:env.authenticatedContext(operatorUid,{role:'super_admin'}).firestore(),
    sdk,clubId,period,operatorUid});
const checkpointDb = env.authenticatedContext(operatorUid,{role:'super_admin'}).firestore();
await sdk.setDoc(sdk.doc(checkpointDb,'clubs',clubId,'settings','exam_export_checkpoint_r15'),{
    schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp(),
});
assert.equal(certified.certificate.phase,'ACTIVE');
const revision = certified.certificate.revision;
const adminDb = env.authenticatedContext(uid).firestore(), club = sdk.doc(adminDb,'clubs',clubId);
const seedReceipt = 'demo-exam-original';
const seedBatch = sdk.writeBatch(adminDb);
seedBatch.set(sdk.doc(club,'transactions',seedReceipt),encodeFinancialDocument({
    profileId:'demo-huy',type:'Lệ phí thi',amount:fee,examAmount:fee,examTitle:'Thi Quý 4/2026',
    examPeriod:period,examWriteRevision:revision,branch:'CS1',date:'2026-10-06',txMonth:'2026-10',
    accountingMonths:['2026-10'],primaryAccountingMonth:'2026-10',timestamp:Date.UTC(2026,9,6),
    currentBeltAtPayment:belt,examTargetBelt:'Đai xanh lá - Cấp 6',description:'Phiếu demo tháng 10',
}));
seedBatch.set(sdk.doc(club,'examObligations',period,'participants','demo-huy'),
    {receiptId:seedReceipt,amount:fee,origin:'payment',authorityRevision:revision});
await seedBatch.commit();
await env.cleanup();

const publicRoot = path.join(root,'public');
const vendor = path.join(root,'tools/a9r13/vendor/firebase-10.7.1');
const cdn = 'https://www.gstatic.com/firebasejs/10.7.1/';
const xlsx = fs.readFileSync(path.join(root,'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'));
const loader = {
    'firebase-app': `export * from './firebase-app-raw.js'; import {initializeApp as init} from './firebase-app-raw.js';
        export function initializeApp(_options,name) { return init({projectId:${JSON.stringify(projectId)},apiKey:'demo-key',authDomain:'localhost'},name); }`,
    'firebase-auth': `export * from './firebase-auth-raw.js'; import * as sdk from './firebase-auth-raw.js'; const connected=new WeakSet();
        export function getAuth(app){const auth=sdk.getAuth(app);if(!connected.has(auth)){sdk.connectAuthEmulator(auth,'http://${authHost}',{disableWarnings:true});connected.add(auth);}return auth;}`,
    'firebase-firestore': `export * from './firebase-firestore-raw.js'; import * as sdk from './firebase-firestore-raw.js'; const stores=new WeakMap();
        export function getFirestore(app){if(stores.has(app))return stores.get(app);const db=sdk.initializeFirestore(app,{experimentalForceLongPolling:true});
            sdk.connectFirestoreEmulator(db,'127.0.0.1',8180);stores.set(app,db);return db;}`,
};
const wrapped = new Map([['/demo-sdk/xlsx.js',xlsx]]);
for (const [name, module] of Object.entries(loader)) {
    wrapped.set('/demo-sdk/' + name + '.js', module);
    wrapped.set('/demo-sdk/' + name + '-raw.js',
        fs.readFileSync(path.join(vendor,name+'.js'),'utf8').replaceAll(cdn + 'firebase-app.js','./firebase-app-raw.js'));
}
const html = fs.readFileSync(path.join(publicRoot,'index.html'),'utf8')
    .replaceAll(cdn,'/demo-sdk/')
    .replace('</head>','<script defer src="/demo-sdk/xlsx.js"></script></head>');
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
    '.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
const health = {projectId,runtimeSHA256:runtime,origin,period};
const server = http.createServer((request,response) => {
    if (request.method !== 'GET' || !['127.0.0.1:4173','localhost:4173'].includes(request.headers.host)) {
        response.writeHead(403).end();
        return;
    }
    response.setHeader('Cache-Control','no-store');
    response.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
        "worker-src 'self' blob:; connect-src 'self' http://" + firestoreHost + ' http://' + authHost);
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url,origin).pathname); }
    catch (_) { response.writeHead(400).end(); return; }
    if (pathname === '/demo-status.json') {
        response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(health));
        return;
    }
    if (wrapped.has(pathname)) {
        response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(wrapped.get(pathname));
        return;
    }
    if (pathname === '/' || pathname === '/index.html') {
        response.writeHead(200,{'Content-Type':types['.html']}).end(html);
        return;
    }
    const local = path.resolve(publicRoot,'.'+pathname);
    if (!local.startsWith(publicRoot + path.sep)) { response.writeHead(403).end(); return; }
    try {
        const data = fs.readFileSync(local);
        response.writeHead(200,{'Content-Type':types[path.extname(local)] || 'application/octet-stream'}).end(data);
    } catch (_) { response.writeHead(404).end(); }
});
server.listen(4173,'127.0.0.1',() => console.log(JSON.stringify({...health,email,password})));
process.on('SIGTERM',()=>server.close());
