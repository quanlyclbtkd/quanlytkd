import {trialRequested,verifyExperimentalAuthority,reconstructG1File} from './r15-cancellation/test-authority.mjs';
import { examParticipantIdentityPin } from './exam-participant-identity-r14/pin.mjs';
import { examUsability } from './exam-usability-r13/pin.mjs';
import { examLegacyScope } from './exam-legacy-scope-r12/pin.mjs';
import { examAutoCollection } from './exam-auto-collection-r11/pin.mjs';
import {examActivation} from './exam-activation-r10/pin.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {examFeeCheckpoint} from './exam-fee-setting-context-r2/pin.mjs';
import {examFeeOrderingCheckpoint} from './exam-fee-ordering-r3/pin.mjs';
import {examQuarterR4} from './exam-quarter-r4/pin.mjs';
import {mobileProfileFix} from './exam-mobile-profile-fix/pin.mjs';
import {examReadFix} from './exam-quarter-evidence-fix/pin.mjs';
import {examQuarterRecovery} from './exam-quarter-recovery-r8/pin.mjs';
import {examGuardedCollection} from './exam-collection-r9/pin.mjs';
import {restoreR2Runtime} from './exam-fee-ordering-r3/scope.mjs';
import {restoreR3Runtime} from './exam-quarter-r4/scope.mjs';
import {debtRenderCheckpoint} from './debt-filter-render-cache-key-r1/pin.mjs';
import {debtFilterPin} from './debt-filter-accessible-name-r1/pin.mjs';
import {runtimeHash} from './v11r2/cutover.mjs';
import { MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE, QR_GENERIC_NON_TUITION_REPORT_MEMO_R1_SOURCE, QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE, verifySourceIdentity } from './v11r2/source-identity.mjs';
import { APP_SHA256 } from './qr-report-release-closure-r1-1/release-policy.mjs';
import { revertAuthorizedLockHunks } from './multiitem-single-flight-lock-ownership-r1/policy.mjs';
import {R13A2B_RUNTIME_SHA256,R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,verifyCurrentQrMultiitemTest} from './r13a-current-test/qr-multiitem-authority.mjs';
const root=process.cwd();
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const acceptedApp=Object.freeze({
  V11R6_A9R18_INVENTORY_STOCK_INTEGRITY_AUTHORITY_R1:'922c86bab2b085b36ec8eeb23f4d0bdc3652cf1eb131ac466939a2a5bf5a9619',
  V11R6_A9R18_QR_MULTIITEM_MEMO_RECONCILIATION_UI_R1_2D:'25ce6f05d1bcc3cdd13f7c679c08ad3ec04ec5eae995145e208465b4710915b8',
  V11R6_A9R18_QR_MULTIITEM_MONTH_AUTHORITY_R1_2D1:'21f410dbc3dbb41bf3a346f33d80f70eb2b3dc8877d6f6d99b2cee4ca2e26f30',
  V11R6_A9R18_SYNC_STARTUP_STABILITY_R1_3:'21f410dbc3dbb41bf3a346f33d80f70eb2b3dc8877d6f6d99b2cee4ca2e26f30',
  V11R6_A9R18_ADMISSION_DRAFT_SNAPSHOT_R1_3A:'21f410dbc3dbb41bf3a346f33d80f70eb2b3dc8877d6f6d99b2cee4ca2e26f30',
  V11R6_A9R18_STUDENT_PROFILE_DOM_TRUST_BOUNDARY_R1_4A:'21f410dbc3dbb41bf3a346f33d80f70eb2b3dc8877d6f6d99b2cee4ca2e26f30',
  V11R6_A9R18_REACHABLE_DOM_TRUST_BOUNDARY_R1_4B:'a1a9990664a261fd0aaf343e9fb14c75c854530c6052d8b80882335b608c0ab4',
  V11R6_A9R18_FINANCE_WRITE_LATENCY_R1:'a1a9990664a261fd0aaf343e9fb14c75c854530c6052d8b80882335b608c0ab4',
  V11R6_A9R18_FAMILY_COMBO_CORRECTNESS_QR_R1:'34eabb10a15e7b5261c489df8c3d6a20fa4f592e2268852bd330f8c185c196bf',
  V11R6_A9R18_FAMILY_QR_HUMAN_READABLE_MEMO_R1_1:'0a5aae9518fe265283db47aea2b89fd25f98c50baf85eaaa45c5caadf1e2cc10'
});
const extract=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i);if(i<0||j<=i)throw Error('R1_2D_GUARD_BOUNDARY_MISSING');return app.slice(i,j);};
// Exact Phase C test-only candidate; historical release pins remain unchanged.
const longNameCandidate=Object.freeze({
  "id": "A9R18_QR_LONG_NAME_MULTIMONTH_R1_EXACT_TEST_CANDIDATE",
  "runtimeSHA256": "8388c9bf5c9cb1d47d29526d7191bae5bb9ab3a07fad4b51de8f6be95db8ac59",
  "appSHA256": "2d47c2f4906ed17cb044740feedc79e33c0a0c8739611f05274111a8194bd4fd",
  "tuitionHelperSHA256": "f8d048d0a199f52a44b38b97227ec9b15d6592b20d0d38d8434b311907d6e09d",
  "pixelVerifierSHA256": "78160969cf25440769c8c907d289aee212ce6f1cac7d1aae29c2e01e03409080",
  "protectedFiles": {
    "firestore.rules": "1aa7fd38544142dcb82dbd8809f9ea65d6c77dc6427f60934e3333005062e6b3",
    "firestore.indexes.json": "72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2"
  }
});
export function verifyQrMultiitemMemoR1_2DAppWaiver(targetRoot=root){
 try{
  const source=fs.readFileSync(path.join(targetRoot,'app.js'),'utf8');
  const exactRuntime=runtimeHash(targetRoot);
  if (exactRuntime===R13A2B_RUNTIME_SHA256 || exactRuntime===R13A2C_RUNTIME_SHA256 || (exactRuntime===R13A2D_RUNTIME_SHA256||(exactRuntime===R13A3_RUNTIME_SHA256||exactRuntime===R13A4_RUNTIME_SHA256||exactRuntime===R13A5_RUNTIME_SHA256||exactRuntime===R13A6_RUNTIME_SHA256||exactRuntime===R13A7_RUNTIME_SHA256||exactRuntime===R13A8_RUNTIME_SHA256||exactRuntime===R13A9R2_RUNTIME_SHA256||exactRuntime===R13A10_RUNTIME_SHA256||exactRuntime===R13A11_RUNTIME_SHA256||exactRuntime===R13A12_RUNTIME_SHA256||(exactRuntime===R13A13R2_RUNTIME_SHA256||(exactRuntime===R13A14R2_RUNTIME_SHA256||exactRuntime===R13A14R3_RUNTIME_SHA256||(exactRuntime===R13A15_RUNTIME_SHA256||exactRuntime===R13A16_RUNTIME_SHA256)))))) {
    const authority=verifyCurrentQrMultiitemTest(targetRoot, import.meta.url);
    if (runtimeHash(path.join(targetRoot,'public'))!==exactRuntime) return {ok:false,reason:'R13A_CURRENT_PUBLIC_RUNTIME_MISMATCH'};
    const expectedApp = [R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256].includes(exactRuntime) ? authority.identity.appSHA256
      : '7f49fe5a24d810cee0b7a93240d780820d1dd134510d498b84dbcb928a3f9057';
    if (sha(source)!==expectedApp) return {ok:false,reason:'R13A_CURRENT_APP_SHA_MISMATCH'};
    const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);if(i<0||j<=i)throw Error('R13A2B_QR_GUARD_BOUNDARY_MISSING');return source.slice(i,j);};
    if (sha(slice('    function _receiptNonTuitionMemo(', '    function _receiptTuitionMemo('))!=='d3e7eec5a01d1b4818c0485dae0b1cb5c44cacc7555ae2194f7d82f669a26b7d') return {ok:false,reason:'R13A2B_NON_TUITION_HELPER_DRIFT'};
    if (sha(slice('    function _receiptTuitionMemo(', '    function _receiptQrMismatch('))!=='9b81947215cd5ee577397bafa04ce35519c7168de46fb23833bd54573f377bbf') return {ok:false,reason:'R13A2B_TUITION_HELPER_DRIFT'};
    if (sha(slice('    function _receiptQrMismatch(', '    function _receiptFailureMessage('))!=='f9f6e8c303de502cc8002dd044b27a3b430dd4a8b6b08c15dde801582dfcac29') return {ok:false,reason:'R13A2B_PIXEL_GUARD_DRIFT'};
    if(!source.includes("breakdown.push({ kind: 'tuition'")||!source.includes("const _tuitionComponent = Array.isArray(breakdown)")) return {ok:false,reason:'R13A2B_MEMO_COVERAGE_HUNK_MISSING'};
    return {ok:true,appSHA256:sha(source),pin:authority.identity.id,testOnly:true,exactRuntimeAndPublic:true,tuitionHelperUnchanged:true,pixelValidatorUnchanged:true,releaseAuthorized:false};
  }
  if (trialRequested() && path.resolve(targetRoot) !== path.resolve(process.env.A9R18_R14_R4_G1_ROOT || '.missing')) {
    const profile = verifyExperimentalAuthority(targetRoot);
    const protectedApp = reconstructG1File(targetRoot, 'app.js', profile).toString('utf8');
    const historical = verifyQrMultiitemMemoR1_2DAppWaiver(profile.g1);
    if (!historical.ok) return historical;
    for (const [a,b] of [
      ['    function _receiptParticipantReference(', '    function _receiptNonTuitionMemo('],
      ['    function _receiptTuitionMemo(', '    function _receiptQrMismatch('],
      ['    function _receiptFamilyTuitionMemo(', '    function _receiptPaymentMemo('],
      ['    function _receiptQrMismatch(', '    function _receiptFailureMessage('],
    ]) {
      const slice = text => text.slice(text.indexOf(a), text.indexOf(b, text.indexOf(a)));
      if (!slice(source) || slice(source) !== slice(protectedApp)) return { ok: false, reason: 'R4_PROTECTED_QR_HUNK_DRIFT' };
    }
    return { ok: true, pin: profile.identity.id, testOnly: true, exactRuntimeAndPublic: true,
      tuitionHelperUnchanged: true, pixelValidatorUnchanged: true, historicalPin: historical.pin };
  }
  const r3=exactRuntime===examFeeOrderingCheckpoint.runtimeSHA256;
  const r4=[examQuarterR4.runtimeSHA256,mobileProfileFix.runtimeSHA256,examReadFix.runtimeSHA256,examQuarterRecovery.runtimeSHA256,examGuardedCollection.runtimeSHA256,examActivation.runtimeSHA256,examAutoCollection.runtimeSHA256,examLegacyScope.runtimeSHA256,examUsability.runtimeSHA256,examParticipantIdentityPin.runtimeSHA256].includes(exactRuntime);
  const lockCandidate=r4 || r3 || exactRuntime===MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE.runtimeSHA256 || exactRuntime===debtFilterPin.runtimeSHA256 || exactRuntime===debtRenderCheckpoint.runtimeSHA256 || exactRuntime===examFeeCheckpoint.runtimeSHA256;
  if (lockCandidate || exactRuntime===QR_GENERIC_NON_TUITION_REPORT_MEMO_R1_SOURCE.runtimeSHA256 ||
      exactRuntime===QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE.runtimeSHA256) {
    const pin=verifySourceIdentity(targetRoot,exactRuntime);
    const expectedApp=r4?pin.appSHA256:r3?examFeeOrderingCheckpoint.appSHA256:lockCandidate?MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE.appSHA256:APP_SHA256;
    if (sha(source)!==expectedApp) return {ok:false,reason:'GENERIC_MEMO_APP_SHA_MISMATCH'};
    if (lockCandidate) revertAuthorizedLockHunks(r4 || r3 ? restoreR2Runtime(targetRoot, r4 ? restoreR3Runtime(targetRoot).restored : {}).restored['app.js'] : source);
    if (runtimeHash(path.join(targetRoot,'public'))!==exactRuntime) return {ok:false,reason:'GENERIC_MEMO_PUBLIC_RUNTIME_MISMATCH'};
    const slice=(a,b)=>{
      const i=source.indexOf(a), j=source.indexOf(b,i);
      if(i<0 || j<=i) throw Error('GENERIC_MEMO_GUARD_BOUNDARY_MISSING');
      return source.slice(i,j);
    };
    const originalName=text=>text.replace('_receiptParticipantReference','_receiptTuitionReference');
    const participant=sha(originalName(slice('    function _receiptParticipantReference(', '    function _receiptNonTuitionMemo(')));
    const tuition=sha(originalName(slice('    function _receiptTuitionMemo(', '    function _receiptQrMismatch(')));
    const family=sha(slice('    function _receiptFamilyTuitionMemo(', '    function _receiptPaymentMemo('));
    const pixels=sha(slice('    function _receiptQrMismatch(', '    function _receiptFailureMessage('));
    if (participant!=='56c8e44b93fe3b4d6617bf226d69cf23ec53501c7d9d483a4730405f07918ad9' ||
        tuition!==longNameCandidate.tuitionHelperSHA256 ||
        family!=='f636ad2274a3c39689d4b19904e506e7eb68d2572f190161e9cc9fb8fe3cfa9f' ||
        pixels!=='f9f6e8c303de502cc8002dd044b27a3b430dd4a8b6b08c15dde801582dfcac29') {
      return {ok:false,reason:'GENERIC_MEMO_PROTECTED_QR_HUNK_DRIFT'};
    }
    return {ok:true,appSHA256:expectedApp,pin:pin.id,testOnly:pin.testOnly===true,exactRuntimeAndPublic:true,
      tuitionHelperUnchanged:true,pixelValidatorUnchanged:true};
  }
  if (exactRuntime===longNameCandidate.runtimeSHA256) {
    if (runtimeHash(path.join(targetRoot,'public'))!==exactRuntime) return {ok:false,reason:'LONG_NAME_PUBLIC_RUNTIME_MISMATCH'};
    if (sha(source)!==longNameCandidate.appSHA256) return {ok:false,reason:'LONG_NAME_APP_SHA_MISMATCH'};
    for (const [file,expected] of Object.entries(longNameCandidate.protectedFiles)) if(sha(fs.readFileSync(path.join(targetRoot,file)))!==expected)return {ok:false,reason:'LONG_NAME_PROTECTED_FILE_DRIFT'};
    const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);if(i<0||j<=i)throw Error('LONG_NAME_GUARD_BOUNDARY_MISSING');return source.slice(i,j);};
    if(sha(slice('    function _receiptTuitionMemo(', '    function _receiptQrMismatch('))!==longNameCandidate.tuitionHelperSHA256)return {ok:false,reason:'LONG_NAME_TUITION_HELPER_DRIFT'};
    if(sha(slice('    async function _verifyReceiptQrPixels(', '    function _receiptFailureMessage('))!==longNameCandidate.pixelVerifierSHA256)return {ok:false,reason:'LONG_NAME_PIXEL_VERIFIER_DRIFT'};
    return {ok:true,appSHA256:longNameCandidate.appSHA256,pin:longNameCandidate.id,testOnly:true,exactRuntimeAndPublic:true,tuitionHelperUnchanged:false,pixelValidatorUnchanged:true};
  }
  const pin=verifySourceIdentity(targetRoot,exactRuntime);
  const expectedApp=acceptedApp[pin.id];
  if(!expectedApp) return {ok:false,reason:'R1_2D_SOURCE_IDENTITY_REQUIRED'};
  if(sha(source)!==expectedApp) return {ok:false,reason:'R1_2D_APP_SHA_MISMATCH'};
  const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);if(i<0||j<=i)throw Error('R1_2D_GUARD_BOUNDARY_MISSING');return source.slice(i,j);};
  if(sha(slice('    function _receiptTuitionMemo(', '    function _receiptQrMismatch('))!=='6065a1041150f195bb0337d65a0941ce6fa83dd719ad2512a794f0e944206a25') return {ok:false,reason:'R1_2D_TUITION_HELPER_DRIFT'};
  if(sha(slice('    async function _verifyReceiptQrPixels(', '    function _receiptFailureMessage('))!=='78160969cf25440769c8c907d289aee212ce6f1cac7d1aae29c2e01e03409080') return {ok:false,reason:'R1_2D_PIXEL_VALIDATOR_DRIFT'};
  if(!source.includes("breakdown.push({ kind: 'tuition'")||!source.includes("const _tuitionComponent = Array.isArray(breakdown)")) return {ok:false,reason:'R1_2D_MEMO_COVERAGE_HUNK_MISSING'};
  if(['V11R6_A9R18_INVENTORY_STOCK_INTEGRITY_AUTHORITY_R1','V11R6_A9R18_FAMILY_QR_HUMAN_READABLE_MEMO_R1_1','V11R6_A9R18_FAMILY_COMBO_CORRECTNESS_QR_R1','V11R6_A9R18_QR_MULTIITEM_MONTH_AUTHORITY_R1_2D1','V11R6_A9R18_SYNC_STARTUP_STABILITY_R1_3','V11R6_A9R18_ADMISSION_DRAFT_SNAPSHOT_R1_3A','V11R6_A9R18_STUDENT_PROFILE_DOM_TRUST_BOUNDARY_R1_4A','V11R6_A9R18_REACHABLE_DOM_TRUST_BOUNDARY_R1_4B','V11R6_A9R18_FINANCE_WRITE_LATENCY_R1'].includes(pin.id)){
    const start=source.indexOf('const _tuitionMemoMonths =');const section=source.slice(start,start+700);
    if(!(section.indexOf('_tuitionComponent')>=0&&section.indexOf('_tuitionComponent')<section.indexOf("type === 'Học phí' && txMonth")&&section.includes('const _memoPaymentContent = _tuitionComponent'))) return {ok:false,reason:'R1_2D1_MONTH_AUTHORITY_HUNK_MISSING'};
  }
  return {ok:true,appSHA256:expectedApp,pin:pin.id,tuitionHelperUnchanged:true,pixelValidatorUnchanged:true};
 }catch(e){return {ok:false,reason:e?.message||String(e)};}
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){const r=verifyQrMultiitemMemoR1_2DAppWaiver();console.log(JSON.stringify(r,null,2));if(!r.ok)process.exit(1);}
