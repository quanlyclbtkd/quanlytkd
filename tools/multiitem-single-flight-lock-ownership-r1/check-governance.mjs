import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {resolveCheckerAuthority} from '../current-lineage-governance-r1-1/checker-authority.mjs';
import {sha} from '../current-lineage-governance-r1/build-manifest.mjs';
import {verifyQrMultiitemMemoR1_2DAppWaiver} from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import {verifyRelease} from '../qr-report-release-closure-r1-1/check-governance.mjs';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {verifyRuntimeProfile} from '../v11r2/runtime-profile.mjs';
import {
    MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE as exact,
    QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE as parent,verifySourceIdentity,
} from '../v11r2/source-identity.mjs';
import {demoFirebaseConfig,prepareStagingSource} from '../v11r3/staging-source.mjs';
import {manifestBytes} from './build-manifest.mjs';
import {history} from './history.mjs';
import {APP_SHA,APP_TOKEN,ID,INPUT_SHA,MANIFEST,requireLock,revertAuthorizedLockHunks,verifyActiveAppCache} from './policy.mjs';

const CHECKER='tools/multiitem-single-flight-lock-ownership-r1/check-governance.mjs';
const SOURCE_IDENTITY='tools/v11r2/source-identity.mjs';
const HISTORICAL_QR='tools/qr-report-release-closure-r1-1/check-governance.mjs';
const HISTORICAL_QR_SHA='9f3bf3279b3b38b520ac4231063d8b775ca02fb980762c4835d5dd95eabd7adb';
const HISTORICAL_PINS_SHA='50a19e36bbd92694c1fe0b9eb03a963bf8067dc36707866bc6d22043fa8aee1f';
const HISTORICAL_MANIFESTS_SHA='19e392a09fd0e143e5105a5e109f0e967d092bd4794bb8cc71d02f7fd70fb23a';

export function verifyCandidate(root) {
    const read=file=>fs.readFileSync(path.join(root,file));
    const runtime=runtimeHash(root);
    const identity=verifySourceIdentity(root,runtime);
    requireLock(identity.id===ID && runtime===exact.runtimeSHA256 && !identity.derivedFrom,'LOCK_EXACT_SUCCESSOR_REQUIRED');
    requireLock(identity.testOnly===true,'LOCK_SUCCESSOR_TEST_ONLY_REQUIRED');
    const authority=resolveCheckerAuthority(root);
    assert.deepEqual(authority.identity,identity);
    const manifest=authority.currentManifest;
    requireLock(manifest?.pinId===ID && manifest.inputZIP_SHA256===INPUT_SHA &&
        manifest.parentSourceIdentity===parent.id && manifest.parentRuntimeSHA256===parent.runtimeSHA256,
        'LOCK_PARENT_AUTHORITY_INVALID');
    requireLock(runtimeHash(path.join(root,'public'))===runtime,'LOCK_ROOT_PUBLIC_RUNTIME_MISMATCH');
    requireLock(sha(read('app.js'))===APP_SHA && sha(read('public/app.js'))===APP_SHA,'LOCK_APP_SHA_MISMATCH');
    requireLock(read(MANIFEST).equals(manifestBytes(root)),'LOCK_MANIFEST_NOT_REPRODUCIBLE');
    const profile=verifyRuntimeProfile(root);
    assert.deepEqual(profile.identity,identity);
    const guard=verifyQrMultiitemMemoR1_2DAppWaiver(root);
    requireLock(guard.ok && guard.pin===ID && guard.testOnly===true && guard.appSHA256===APP_SHA,'LOCK_PROTECTED_QR_GUARD_FAILURE');
    const fingers=history(root);
    requireLock(fingers.pinCount===67 && fingers.manifestCount===73 && fingers.successorCount===1 &&
        fingers.pinDigest===HISTORICAL_PINS_SHA && fingers.manifestDigest===HISTORICAL_MANIFESTS_SHA,
        'LOCK_HISTORICAL_IDENTITY_DRIFT');
    requireLock(sha(read(HISTORICAL_QR))===HISTORICAL_QR_SHA,'LOCK_HISTORICAL_QR_CHECKER_DRIFT');
    return {status:'PASS',identity,parent:{id:parent.id,runtimeSHA256:parent.runtimeSHA256,manifestSHA256:parent.manifestSHA256},
        fingerprint:{pinCount:fingers.pinCount,manifestCount:fingers.manifestCount,successorCount:fingers.successorCount,
            pinDigest:fingers.pinDigest,manifestDigest:fingers.manifestDigest},
        rootPublicPairs:Object.keys(manifest.canonicalRuntimeFiles).length,rootPublicMismatches:0,
        scope:{authorizedOwnershipHunks:3,activeLoaderEdgesChanged:1,financeFrozen:true,auditFrozen:true,qrProtected:true},
        coachAssignmentContract:identity.coachAssignmentContract,cache:verifyActiveAppCache(root),guard};
}

function once(text,before,after) {
    assert.equal(text.split(before).length,2,before);
    return text.replace(before,after);
}
function replace(root,file,before,after) {
    const target=path.join(root,file);
    fs.writeFileSync(target,once(fs.readFileSync(target,'utf8'),before,after));
}
const append=(root,file,addition)=>fs.appendFileSync(path.join(root,file),addition);

const controls=[
    ['RUNTIME_DRIFT','source','SOURCE_RUNTIME_NOT_ACCEPTED',root=>append(root,'app.js','\n// Disposable runtime drift\n')],
    ['MANIFEST_DRIFT','source','SOURCE_MANIFEST_NOT_ACCEPTED',root=>append(root,MANIFEST,'\n')],
    ['RULES_DRIFT','source','SOURCE_RULES_NOT_ACCEPTED',root=>append(root,'firestore.rules','\n')],
    ['INDEXES_DRIFT','source','SOURCE_INDEXES_NOT_ACCEPTED',root=>append(root,'firestore.indexes.json','\n')],
    ['CANONICAL_FILE_DIGEST_DRIFT','source','SOURCE_MANIFEST_FILE_MISMATCH',root=>{
        const file=path.join(root,MANIFEST),doc=JSON.parse(fs.readFileSync(file,'utf8'));
        doc.canonicalRuntimeFiles['style.css']='0'.repeat(64);
        const bytes=JSON.stringify(doc,null,2)+'\n';
        fs.writeFileSync(file,bytes);
        replace(root,SOURCE_IDENTITY,exact.manifestSHA256,sha(bytes));
    }],
    ['PUBLIC_MIRROR_DRIFT','source','LOCK_ROOT_PUBLIC_RUNTIME_MISMATCH',root=>append(root,'public/index.html','\n')],
    ['COACH_CONTRACT_MISSING','source','CURRENT_LINEAGE_COACH_CONTRACT_INVALID',root=>
        replace(root,SOURCE_IDENTITY," coachAssignmentContract:'server-verified-multi-branch-v1',\n cacheLineageScopes:lockCacheLineage",
            " cacheLineageScopes:lockCacheLineage")],
    ['WRONG_ACTIVE_APP_TOKEN','cache','LOCK_ACTIVE_APP_CACHE_TOKEN_INVALID',root=>
        replace(root,'index.html','app.js?v='+APP_TOKEN,'app.js?v=invalid-lock-token')],
    ['UNAUTHORIZED_HANDLER_HUNK','scope','LOCK_HANDLER_SCOPE_DRIFT',root=>
        replace(root,'app.js',"            window.showToast('✅ Đã ghi sổ thành công!');",
            "            window.showToast('✅ Đã ghi sổ thành công!'); // disposable drift")],
    ['TEST_ONLY_FLAG_REMOVED','source','LOCK_SUCCESSOR_TEST_ONLY_REQUIRED',root=>
        replace(root,SOURCE_IDENTITY,'cacheLineageScopes:lockCacheLineage(QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE.cacheLineageScopes),\n testOnly:true',
            'cacheLineageScopes:lockCacheLineage(QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE.cacheLineageScopes),\n testOnly:false')],
    ['CANDIDATE_AS_OLD_RELEASE','historical','QR_RELEASE_TEST_ONLY_CANDIDATE'],
    ['CANDIDATE_AS_DERIVED_STAGING','source','STAGING_BASE_NOT_ACCEPTED',null],
];

function probe(root,kind) {
    try {
        if(kind==='cache') verifyActiveAppCache(root);
        else if(kind==='scope') revertAuthorizedLockHunks(fs.readFileSync(path.join(root,'app.js'),'utf8'));
        else if(kind==='historical') verifyRelease(root);
        else verifyCandidate(root);
    } catch(error) {
        console.log(JSON.stringify({outcome:'REJECTED',actual:error.code??error.message}));
        return 1;
    }
    console.log(JSON.stringify({outcome:'ACCEPTED',actual:null}));
    return 0;
}

function runNegativeControls(root) {
    return controls.map(([id,kind,expected,amend])=>{
        const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'a9r18-lock-governance-'));
        const target=path.join(scratch,'source');
        try {
            if(amend) {
                fs.cpSync(root,target,{recursive:true,errorOnExist:true,force:false,
                    filter:entry=>!path.relative(root,entry).split(path.sep).some(
                        part=>['node_modules','.git','__pycache__'].includes(part))});
                amend(target);
            } else if(id==='CANDIDATE_AS_DERIVED_STAGING') {
                prepareStagingSource(root,demoFirebaseConfig('demo-mi-lock-governance'),target);
            }
            const run=spawnSync(process.execPath,[CHECKER,'--probe',kind],{
                cwd:!amend&&id==='CANDIDATE_AS_OLD_RELEASE'?root:target,encoding:'utf8',maxBuffer:8*1024*1024,
            });
            if(run.error) throw run.error;
            let observed;
            try {observed=JSON.parse(run.stdout);}
            catch {observed={actual:run.stderr||run.stdout};}
            return {id,expected,actual:observed.actual,exitCode:run.status,
                status:observed.outcome==='REJECTED'&&run.status===1&&observed.actual===expected?'PASS':'FAIL'};
        } finally {
            fs.rmSync(scratch,{recursive:true,force:true});
        }
    });
}

function historical(root) {
    const checker=path.join(root,HISTORICAL_QR);
    requireLock(sha(fs.readFileSync(checker))===HISTORICAL_QR_SHA,'LOCK_HISTORICAL_QR_CHECKER_DRIFT');
    const run=spawnSync(process.execPath,[checker,root],{cwd:root,stdio:'inherit'});
    if(run.error) throw run.error;
    return run.status??1;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
    const root=path.resolve(process.argv[2]==='--probe'?process.cwd():process.argv[2]??process.cwd());
    if(process.argv[2]==='--probe') process.exitCode=probe(root,process.argv[3]);
    else if(runtimeHash(root)===parent.runtimeSHA256) process.exitCode=historical(root);
    else {
        const positive=verifyCandidate(root);
        const cases=runNegativeControls(root),pass=cases.filter(row=>row.status==='PASS').length;
        const negative={status:pass===cases.length?'PASS':'FAIL',pass,fail:cases.length-pass,cases};
        console.log(JSON.stringify({positive,negative},null,2));
        if(negative.status!=='PASS') process.exitCode=1;
    }
}
