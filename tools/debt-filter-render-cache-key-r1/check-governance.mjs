import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph, cacheToken} from '../v11r2/import-graph.mjs';
import {verifyRuntimeProfile} from '../v11r2/runtime-profile.mjs';
import {verifySourceIdentity} from '../v11r2/source-identity.mjs';
import {verifyAdjudicationCoverage} from '../current-release-contract-adjudication-r1/coverage.mjs';
import {resolveCheckerAuthority} from '../current-lineage-governance-r1-1/checker-authority.mjs';
import {verifyQrMultiitemMemoR1_2DAppWaiver} from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import {history} from '../multiitem-single-flight-lock-ownership-r1/history.mjs';
import {debtFilterPin} from '../debt-filter-accessible-name-r1/pin.mjs';
import {cacheDeltaSHA256, debtRenderCheckpoint as pin} from './pin.mjs';

const read = (root,name) => fs.readFileSync(path.join(root,name),'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const renderer = 'js/ui/render/computation/studentsRenderer.js';
const students = 'js/modules/students.js';
const finance = 'js/services/finance.service.js';
const reference = 'tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json';
const signed = 'tools/v11r2/release-gate.mjs';
const pass = (test,code) => {if(!test) throw Object.assign(Error(code),{code});};
const once=(data,old,next)=>{
    assert.equal(data.split(old).length,2,'Exact reverse scope: '+old);
    return data.replace(old,next);
};

export function verifyModuleUrls(root, overrides={}) {
    const graph=buildImportGraph(root,overrides);
    const counts={};
    for(const file of [students,renderer,finance]){
        const resolved=graph.edges.filter(edge=>edge.to===file).map(edge=>
            new URL(edge.url,new URL(edge.from,'https://fixture.invalid/')).href);
        counts[file]=new Set(resolved).size;
        pass(counts[file]===1,'DUPLICATE_OR_MISSING_RUNTIME_MODULE_URL:'+file);
    }
    pass(!graph.files.includes('js/modules/students/index.js'),'PREDECESSOR_COMPATIBILITY_BARREL_ACTIVATED');
    return {graph,counts};
}

function reverseRenderer(text) {
    const withoutCapture=once(text,"    const debtOverdueMin = typeof window.getDebtOverdueFilterValue === 'function'\n"+
        "        ? window.getDebtOverdueFilterValue() : 0;\n",'');
    const priorKey=once(withoutCapture,'|overdue:${debtOverdueMin}','');
    return once(priorKey,'                const passDebtOverdueFilter = !debtOverdueMin || unpaidMonthsCount >= debtOverdueMin;',
        "                const _debtOverdueMin = typeof window.getDebtOverdueFilterValue === 'function'\n"+
        "                    ? window.getDebtOverdueFilterValue() : 0;\n"+
        "                const passDebtOverdueFilter = !_debtOverdueMin || unpaidMonthsCount >= _debtOverdueMin;");
}

export function verifyDebtCheckpoint(root) {
    const runtime=runtimeHash(root);
    const identity=verifySourceIdentity(root,runtime);
    pass(identity.id===pin.id&&identity.runtimeSHA256===pin.runtimeSHA256&&identity.testOnly===true&&!identity.derivedFrom,
        'DEBT_CHECKPOINT_EXACT_TEST_IDENTITY_REQUIRED');
    const {currentManifest}=resolveCheckerAuthority(root);
    assert.equal(currentManifest.kind,'DEBT_FILTER_RENDER_CACHE_KEY_EXACT_TEST_SOURCE_IDENTITY');
    assert.equal(currentManifest.pinId,pin.id);
    assert.equal(currentManifest.testOnly,true);
    assert.equal(currentManifest.inputZIP_SHA256,pin.inputZIP_SHA256);
    assert.equal(currentManifest.diagnosticAccessibilityAncestorSHA256,debtFilterPin.runtimeSHA256);
    assert.equal(currentManifest.diagnosticAccessibilityAncestor,debtFilterPin.id);
    assert.equal(currentManifest.parentRuntimeSHA256,'9367fe9a148d8963b311471b3e4fa42cf9257593bbd660a281cb3c328b6e02ec');
    assert.equal(currentManifest.coachAssignmentContract,pin.coachAssignmentContract);
    assert.equal(runtimeHash(path.join(root,'public')),runtime,'ROOT_PUBLIC_RUNTIME_DRIFT');
    const predecessorText=read(root,debtFilterPin.manifest);
    assert.equal(sha(predecessorText),debtFilterPin.manifestSHA256,'AUTHENTICATED_OVERLAY_MANIFEST_DRIFT');
    const predecessor=JSON.parse(predecessorText);
    const report=history(root);
    assert.equal(report.pinCount,67);
    assert.equal(report.pinDigest,'50a19e36bbd92694c1fe0b9eb03a963bf8067dc36707866bc6d22043fa8aee1f');
    const inherited = Object.entries(report.manifests).filter(([name])=>![pin.manifest,debtFilterPin.manifest].includes(name));
    assert.equal(inherited.length,73);
    assert.equal(sha(JSON.stringify(inherited)),'19e392a09fd0e143e5105a5e109f0e967d092bd4794bb8cc71d02f7fd70fb23a');
    const deltaText=read(root,'tools/debt-filter-render-cache-key-r1/cache-delta.json');
    assert.equal(sha(deltaText),cacheDeltaSHA256,'DEBT_CHECKPOINT_CACHE_DELTA_DRIFT');
    const {movedEdges,changedModules}=JSON.parse(deltaText);
    const {graph,counts}=verifyModuleUrls(root);
    const cacheOld={};
    for(const {from,to,kind,before,after,token} of movedEdges){
        const hit=graph.edges.filter(edge=>edge.from===from&&edge.to===to&&edge.kind===kind);
        assert.equal(hit.length,1);
        assert.equal(hit[0].url,after);
        assert.equal(cacheToken(after),token);
        cacheOld[from]=once(cacheOld[from]??read(root,from),after,before);
    }
    assert.equal(movedEdges.length,9);
    const mainEdge=movedEdges.find(edge=>edge.to==='js/main.js');
    assert(mainEdge.token.endsWith(sha(read(root,'js/main.js')).slice(0,12)));
    cacheOld[renderer]=reverseRenderer(read(root,renderer));
    assert.deepEqual(Object.keys(cacheOld).sort(),changedModules.toSorted());
    for(const [name,hash] of Object.entries(predecessor.canonicalRuntimeFiles)){
        assert.equal(sha(cacheOld[name]??read(root,name)),hash,'REVERSE_OVERLAY_BYTE_DRIFT:'+name);
        assert.equal(sha(read(root,name)),sha(read(root,'public/'+name)),'ROOT_PUBLIC_BYTE_DRIFT:'+name);
    }
    assert.equal(runtimeHash(root,cacheOld),debtFilterPin.runtimeSHA256);
    assert(read(root,'index.html').includes('<label for="debtOverdueFilter"'));
    assert(read(root,students).includes("'<label for=\"debtOverdueFilter\""));
    assert.equal(sha(read(root,reference)),'793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    assert.equal(sha(read(root,signed)),'09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(verifyRuntimeProfile(root).identity.id,pin.id);
    verifyAdjudicationCoverage(root);
    const scripts=JSON.parse(read(root,'package.json')).scripts;
    assert.equal(scripts['check:debt-filter-render-cache-key-r1'],'node tools/debt-filter-render-cache-key-r1/fixture.mjs');
    assert.equal(scripts['check:qr-report-release-governance-r1-1'],'node tools/debt-filter-accessible-name-r1/dispatch-governance.mjs');
    assert.equal(scripts['check:h8r2-1c1e-ui'],'node tools/check-h8r2-1c1e-ui-precision.mjs');
    const qr=verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok&&qr.pin===pin.id&&qr.testOnly&&qr.pixelValidatorUnchanged);
    return {status:'PASS',identity,predecessor:debtFilterPin.id,reverseDiffRuntimeSHA256:debtFilterPin.runtimeSHA256,
        rootPublicPairs:129,rootPublicMismatch:0,exactCacheEdges:movedEdges,moduleUrlCounts:counts,unchangedHistoricalManifests:inherited.length+2,qr};
}

if(path.resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
    console.log(JSON.stringify(verifyDebtCheckpoint(path.resolve(process.argv[2]??process.cwd())),null,2));
}
