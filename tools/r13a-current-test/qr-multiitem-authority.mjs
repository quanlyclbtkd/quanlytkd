// R13-A2B read-only authority for the exact frozen R121G QR/MultiItem static-test surface.
// This module is intentionally NOT imported by release/cutover/staging authorities.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph,affectedModules,buildTag} from '../v11r2/import-graph.mjs';
import {trialRequested} from '../r15-cancellation/test-authority.mjs';
import {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,isR13ACurrentCandidateRuntime,verifyR13ACurrentCandidateTest} from './r13a2c-candidate-authority.mjs';

export const R13A2B_RUNTIME_SHA256='0d4f4ae3e6ec49b010cc0f3b3520b49ec98133693601b8c748c7796f53c57bf0';
const MANIFEST='tools/r13a-current-test/R13A2B_QR_MULTIITEM_AUTHORITY_MANIFEST.json';
const MANIFEST_SHA256='e155b539c7528bf0b2347daf9293af6b516385582db019dd7d7c043dcd2f8fc1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const allowed=[
  'tools/debt-filter-accessible-name-r1/dispatch-governance.mjs',
  'tools/check-qr-multiitem-memo-r1-2d-app-guard.mjs',
  'tools/r13a-current-test/check-negative.mjs',
];
function rel(root,url){return path.relative(root,fileURLToPath(url)).split(path.sep).join('/');}
function exactSlice(source,a,b,code){const i=source.indexOf(a),j=source.indexOf(b,i);need(i>=0&&j>i,code);return source.slice(i,j);}

export {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256};
export function verifyCurrentQrMultiitemTest(root,callerURL){
  root=path.resolve(root);
  if(isR13ACurrentCandidateRuntime(runtimeHash(root))){
    const candidate=verifyR13ACurrentCandidateTest(root,callerURL);
    const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
    const slices=[
      ['QR_PAYMENT_MEMO','    function _receiptPaymentMemo(', '    function _receiptParticipantReference('],
      ['QR_PARTICIPANT_REFERENCE','    function _receiptParticipantReference(', '    function _receiptNonTuitionMemo('],
      ['QR_NON_TUITION_MEMO','    function _receiptNonTuitionMemo(', '    function _receiptTuitionMemo('],
      ['QR_TUITION_MEMO','    function _receiptTuitionMemo(', '    function _receiptQrMismatch('],
      ['QR_PIXEL_GUARD','    function _receiptQrMismatch(', '    function _receiptFailureMessage('],
    ];
    for(const [,a,b] of slices)exactSlice(app,a,b,'R13A2C_QR_BOUNDARY_MISSING');
    return Object.freeze({...candidate,scope:'qr-multiitem-static-test-only'});
  }
  const caller=rel(root,callerURL);
  need(allowed.includes(caller)&&path.resolve(process.argv[1]||'')===path.resolve(fileURLToPath(callerURL)),'R13A2B_CALLER_DENIED');
  need(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A2B_TRIAL_OR_STAGING_DENIED');
  for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID']) need(!process.env[k]||/^demo-[a-z0-9-]+$/.test(process.env[k]),'R13A2B_DEMO_REQUIRED');
  for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) need(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env[k]),'R13A2B_LOOPBACK_REQUIRED');
  need(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A2B_CREDENTIAL_ENV_DENIED');

  const p=path.join(root,MANIFEST);
  need(fs.existsSync(p)&&fs.lstatSync(p).isFile()&&sha(fs.readFileSync(p))===MANIFEST_SHA256,'R13A2B_MANIFEST_PIN_MISMATCH');
  const m=JSON.parse(fs.readFileSync(p,'utf8'));
  need(m.schema===1&&m.id==='R121G_R13A2B_QR_MULTIITEM_STATIC_TEST_ONLY'&&m.testOnly===true&&m.releaseAuthorized===false&&m.productionDeployAuthorized===false,'R13A2B_SCOPE_DENIED');
  need(m.baselineZipSHA256==='e9b6f38355f56fbf09915f8bc703c6c3527cdec891e3e966bf0180df3bf98137'&&m.parentRcSHA256==='99a66150f74b29bd39d98ffee92b0bbe459e65264c547d4e0d9b00ee512450d7','R13A2B_PROVENANCE_MISMATCH');
  assert.deepEqual(m.allowedCallers,allowed);

  const seen=new Set(),actual={};
  function walk(relPath){
    need(!relPath.split('/').some(x=>!x||x==='.'||x==='..'||x.includes('\\')||x.includes(':')),'R13A2B_UNSAFE_PATH');
    const f=path.join(root,relPath),st=fs.lstatSync(f);need(!st.isSymbolicLink(),'R13A2B_SYMLINK_DENIED');
    need(!seen.has(relPath.toLowerCase()),'R13A2B_DUPLICATE_PATH');seen.add(relPath.toLowerCase());
    if(st.isDirectory())for(const n of fs.readdirSync(f))walk(relPath+'/'+n);else{need(st.isFile(),'R13A2B_SPECIAL_FILE');actual[relPath]=sha(fs.readFileSync(f));}
  }
  for(const relPath of m.roots)if(fs.existsSync(path.join(root,relPath)))walk(relPath);
  for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/.test(n))need(m.roots.includes(n),'R13A2B_ROOT_CONFIG_ADDED');
  need(Object.keys(actual).length===m.fileCount&&Object.keys(m.files).length===m.fileCount,'R13A2B_IMMUTABLE_FILE_COUNT');
  for(const [name,digest] of Object.entries(m.files))need(actual[name]===digest,'R13A2B_IMMUTABLE_BYTE_MISMATCH:'+name);
  need(runtimeHash(root)===m.runtimeSHA256&&runtimeHash(path.join(root,'public'))===m.publicRuntimeSHA256,'R13A2B_RUNTIME_MISMATCH');
  need(actual['firestore.rules']===m.rulesSHA256&&actual['firestore.indexes.json']===m.indexesSHA256,'R13A2B_RULES_INDEXES_MISMATCH');
  for(const tree of [root,path.join(root,'public')]){
    need(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag===m.buildTag,'R13A2B_BUILD_TAG_MISMATCH');
    const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A2B_GRAPH_MISMATCH');assert.deepEqual(affectedModules(g),m.affected,'R13A2B_GRAPH_SCOPE_MISMATCH');
    need(!g.files.some(f=>f.startsWith('tools/')),'R13A2B_TEST_REACHABLE');
  }

  // Exact frozen semantic slices. These are redundant with full app.js pinning, but make
  // the intended QR/MultiItem protections explicit in this current-test authority.
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const slices=[
    ['QR_PAYMENT_MEMO','    function _receiptPaymentMemo(', '    function _receiptParticipantReference(', '4806c6668496b79fcda22364f97e137480c99e0cbd58d26f1cd760fe0e668a99'],
    ['QR_NON_TUITION_MEMO','    function _receiptNonTuitionMemo(', '    function _receiptTuitionMemo(', 'd3e7eec5a01d1b4818c0485dae0b1cb5c44cacc7555ae2194f7d82f669a26b7d'],
    ['QR_TUITION_MEMO','    function _receiptTuitionMemo(', '    function _receiptQrMismatch(', '9b81947215cd5ee577397bafa04ce35519c7168de46fb23833bd54573f377bbf'],
    ['QR_PIXEL_GUARD','    function _receiptQrMismatch(', '    function _receiptFailureMessage(', 'f9f6e8c303de502cc8002dd044b27a3b430dd4a8b6b08c15dde801582dfcac29'],
    ['MULTIITEM_HANDLER','window.processMultiItem = async (action) => {','// ─── Setup currency inputs for multi-item modal','327cd1b26616a065ebd442ec0f0ad677537f273ebf81108a7b9a4826fd940d89'],
  ];
  for(const [id,a,b,digest] of slices)need(sha(exactSlice(app,a,b,'R13A2B_'+id+'_BOUNDARY'))===digest,'R13A2B_'+id+'_DRIFT');
  for(const required of ['__atomicInFlight','Giao dịch đang được xử lý','window.exportReceipt'])
    need(app.includes(required),'R13A2B_MULTIITEM_PROTECTION_MISSING:'+required);
  const tuitionBoundary=fs.readFileSync(path.join(root,'js/core/tuitionCommandBoundary.js'),'utf8');
  need(tuitionBoundary.includes('FINANCE_EVIDENCE_CONTEXT_STALE'),'R13A2B_FINANCIAL_EVIDENCE_GUARD_MISSING');
  const auditGuard=fs.readFileSync(path.join(root,'js/core/financialActionAuditGuard.js'),'utf8');
  need(auditGuard.includes("recordFinancialActionAudit(action, 'before'")&&auditGuard.includes("recordFinancialActionAudit(action, 'after'")&&auditGuard.includes("recordFinancialActionAudit(action, 'error'"),'R13A2B_AUDIT_SEQUENCE_GUARD_MISSING');
  const qr=fs.readFileSync(path.join(root,'js/modules/qrBankingHelpers.js'),'utf8');
  for(const required of ['createLocalReceiptQrImage','decodeReceiptQrImage','buildLocalReceiptQrPayload','QR_LOCAL_INTENT_INVALID'])
    need(qr.includes(required),'R13A2B_QR_PROTECTION_MISSING:'+required);

  return Object.freeze({
    status:'PASS', identity:Object.freeze({id:m.id,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false}),
    authorityScope:'qr-multiitem-static-test-only', releaseAuthorized:false, productionDeployAuthorized:false,
    stagingPromotionAuthorized:false, cutoverAuthorized:false, writeAuthorized:false,
    rootPublicRuntimeMatch:true, immutableFileCount:m.fileCount, qrProtected:true, multiitemProtected:true,
  });
}
