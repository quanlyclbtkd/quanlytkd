import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {verifySourceIdentity} from '../v11r2/source-identity.mjs';
import {verifyRuntimeProfile} from '../v11r2/runtime-profile.mjs';
import {verifyModuleUrls} from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import {debtRenderCheckpoint} from '../debt-filter-render-cache-key-r1/pin.mjs';
import {verifyAdjudicationCoverage} from '../current-release-contract-adjudication-r1/coverage.mjs';
import {resolveCheckerAuthority} from '../current-lineage-governance-r1-1/checker-authority.mjs';
import {verifyQrMultiitemMemoR1_2DAppWaiver} from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import {history} from '../multiitem-single-flight-lock-ownership-r1/history.mjs';
import {examFeeCheckpoint as pin,exactAncestorSHA256} from './pin.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const read=(root,n)=>fs.readFileSync(path.join(root,n),'utf8');
const parse=(root,n)=>JSON.parse(read(root,n));
function restoreBlock(current,from,until,previous,expectedSHA) {
    const left=current.indexOf(from),right=current.indexOf(until,left+from.length);
    assert(left>=0&&right>left);
    assert.equal(sha(current.slice(left,right)),expectedSHA,'FEE_SCOPE_BYTE_DRIFT');
    return current.slice(0,left)+previous+current.slice(right);
}
export function verifyExamFeeCheckpoint(root) {
    const actualRuntime=runtimeHash(root);
    const identity=verifySourceIdentity(root,actualRuntime);
    assert.equal(identity.id,pin.id);
    assert.equal(identity.runtimeSHA256,pin.runtimeSHA256);
    assert.equal(identity.testOnly,true);
    assert.equal(runtimeHash(path.join(root,'public')),actualRuntime);
    const parent=debtRenderCheckpoint;
    const {currentManifest}=resolveCheckerAuthority(root);
    assert.equal(currentManifest.parentRuntimeSHA256,parent.runtimeSHA256);
    assert.equal(currentManifest.parentManifestSHA256,parent.manifestSHA256);
    assert.equal(currentManifest.inputZIP_SHA256,pin.inputZIP_SHA256);
    const oldManifestText=read(root,parent.manifest);
    assert.equal(sha(oldManifestText),parent.manifestSHA256);
    const old=JSON.parse(oldManifestText);
    const ancestorText=read(root,'tools/exam-fee-setting-context-r2/runtime-ancestor.json');
    assert.equal(sha(ancestorText),exactAncestorSHA256);
    const ancestor=JSON.parse(ancestorText);
    assert.equal(ancestor.parentRuntimeSHA256,parent.runtimeSHA256);
    const {graph,counts}=verifyModuleUrls(root);
    const edge=ancestor.edge;
    assert.deepEqual(graph.edges.filter(e=>e.from===edge.from&&e.to===edge.to&&e.kind===edge.kind).map(e=>e.url),[edge.after]);
    const main=read(root,'js/main.js');
    assert(edge.after.endsWith(sha(main).slice(0,12)));
    const restoredFee=restoreBlock(main,'function _installExamFeeSettingBridges() {',
        '// Phase 4K-5D — Dashboard Historical Authority Bridges',ancestor.beforeFeeBlock,ancestor.newFeeBlockSHA256);
    const restoredMain=restoreBlock(restoredFee,'        // Phase 4K-4: Load exam fee on context-ready',
        '        // PHẦN 6 FIX: Các block setTimeout',ancestor.beforeBootFeeBlock,ancestor.newFeeBootBlockSHA256);
    const index=read(root,'index.html');
    assert.equal(index.split(edge.after).length,2);
    const reverse={'js/main.js':restoredMain,'index.html':index.replace(edge.after,edge.before)};
    const canonical=Object.entries(old.canonicalRuntimeFiles);
    for(const [n,h] of canonical){
        assert.equal(sha(reverse[n]??read(root,n)),h,'OUT_OF_SCOPE_RUNTIME_CHANGE:'+n);
        assert.equal(sha(read(root,n)),sha(read(root,'public/'+n)),'ROOT_PUBLIC_DRIFT:'+n);
    }
    assert.equal(runtimeHash(root,reverse),parent.runtimeSHA256);
    assert.equal(sha(read(root,'tools/v11r2/release-gate.mjs')),'09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(sha(read(root,'tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json')),
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    assert.equal(verifyRuntimeProfile(root).identity.id,pin.id);
    verifyAdjudicationCoverage(root);
    const scripts=parse(root,'package.json').scripts;
    assert.equal(scripts['check:exam-fee-setting-context-r2'],'node tools/exam-fee-setting-context-r2/fixture.mjs');
    assert.equal(scripts['check:debt-filter-render-cache-key-r1'],'node tools/debt-filter-render-cache-key-r1/fixture.mjs');
    assert.equal(scripts['check:qr-report-release-governance-r1-1'],'node tools/debt-filter-accessible-name-r1/dispatch-governance.mjs');
    const qr=verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok&&qr.pin===pin.id&&qr.testOnly&&qr.pixelValidatorUnchanged);
    const h=history(root);
    assert.equal(h.pinCount,67);
    assert.equal(h.pinDigest,'50a19e36bbd92694c1fe0b9eb03a963bf8067dc36707866bc6d22043fa8aee1f');
    const inherited=Object.entries(h.manifests).filter(([n])=>![
        pin.manifest,parent.manifest,'tools/v11r2/manifests/V11R6_A9R18_DEBT_FILTER_ACCESSIBLE_NAME_R1.json',
    ].includes(n));
    assert.equal(inherited.length,73);
    assert.equal(sha(JSON.stringify(inherited)),'19e392a09fd0e143e5105a5e109f0e967d092bd4794bb8cc71d02f7fd70fb23a');
    return {status:'PASS',identity,canonicalPairs:canonical.length,rootPublicMismatch:0,
        reverseRuntimeSHA256:parent.runtimeSHA256,scope:'Exam fee settings verified-context only',
        activeModuleUrls:counts,edge,qr,protectedSubGatesPreserved:true};
}
if(path.resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
    console.log(JSON.stringify(verifyExamFeeCheckpoint(path.resolve(process.argv[2]??process.cwd())),null,2));
}
