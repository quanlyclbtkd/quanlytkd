import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimeFiles,sha } from '../current-lineage-governance-r1/build-manifest.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { buildImportGraph, buildTag } from '../v11r2/import-graph.mjs';
import { QR_REPORT_RELEASE_CLOSURE_R1_1_SOURCE as parent } from '../v11r2/source-identity.mjs';
import { APP_SHA, ID, INPUT_SHA, MANIFEST, lockCacheLineage, revertActiveLoader,
    revertAuthorizedLockHunks, verifyActiveAppCache } from './policy.mjs';

export function buildLockManifest(root) {
    const read=file=>fs.readFileSync(path.join(root,file));
    const oldBytes=read(parent.manifest);
    assert.equal(sha(oldBytes),parent.manifestSHA256);
    const old=JSON.parse(oldBytes);
    assert.equal(old.runtimeSHA256,parent.runtimeSHA256);
    assert.equal(old.pinId,parent.id);
    const files=runtimeFiles(root);
    assert.equal(files.length,129);
    assert.deepEqual(files,runtimeFiles(path.join(root,'public')));
    assert.deepEqual(files,Object.keys(old.canonicalRuntimeFiles).sort());
    const canonicalRuntimeFiles=Object.fromEntries(files.map(name=>{
        const data=read(name);
        assert.ok(data.equals(read('public/'+name)),name);
        assert.ok(data.equals(Buffer.from(data.toString('utf8'))),name);
        return [name,sha(data)];
    }));
    const changed=files.filter(name=>old.canonicalRuntimeFiles[name]!==canonicalRuntimeFiles[name]);
    assert.deepEqual(changed,['app.js','index.html']);
    assert.equal(canonicalRuntimeFiles['app.js'],APP_SHA);
    const previousApp=revertAuthorizedLockHunks(read('app.js').toString('utf8'));
    const previousHtml=revertActiveLoader(read('index.html').toString('utf8'));
    assert.equal(sha(previousApp),old.canonicalRuntimeFiles['app.js']);
    assert.equal(sha(previousHtml),old.canonicalRuntimeFiles['index.html']);
    // Confirm the active graph differs by exactly one URL, using reconstructed
    // parent bytes rather than historical comments or substring counts.
    const graph=buildImportGraph(root);
    const oldGraph=buildImportGraph(root,{'app.js':previousApp,'index.html':previousHtml});
    const canonicalEdges=g=>g.edges.map(({from,to,kind,url})=>({from,to,kind,url}));
    const oldEdges=canonicalEdges(oldGraph), newEdges=canonicalEdges(graph);
    assert.deepEqual(oldGraph.files,graph.files);
    assert.equal(oldEdges.length,newEdges.length);
    const changes=newEdges.flatMap((edge,index)=>JSON.stringify(edge)===JSON.stringify(oldEdges[index])?[]:[index]);
    assert.equal(changes.length,1);
    const i=changes[0];
    for(const edge of [oldEdges[i],newEdges[i]]) {
        assert.equal(edge.from,'index.html');assert.equal(edge.to,'app.js');assert.equal(edge.kind,'html-script');
    }
    verifyActiveAppCache(root,graph);
    const runtimeSHA256=runtimeHash(root);
    assert.equal(runtimeSHA256,runtimeHash(path.join(root,'public')));
    assert.equal(runtimeSHA256,sha(JSON.stringify(Object.entries(canonicalRuntimeFiles))));
    const rulesSHA256=sha(read('firestore.rules')),indexesSHA256=sha(read('firestore.indexes.json'));
    assert.equal(rulesSHA256,parent.rulesSHA256);
    assert.equal(indexesSHA256,parent.indexesSHA256);
    const tag=buildTag(read('js/main.js').toString('utf8')).tag;
    assert.equal(tag,parent.buildTag);
    return {kind:'MULTIITEM_SINGLE_FLIGHT_LOCK_EXACT_TEST_SOURCE_IDENTITY',pinId:ID,inputZIP_SHA256:INPUT_SHA,
        parentSourceIdentity:parent.id,parentRuntimeSHA256:parent.runtimeSHA256,runtimeSHA256,
        appSHA256:APP_SHA,rulesSHA256,indexesSHA256,buildTag:tag,
        canonicalRuntimeFiles,coachAssignmentContract:parent.coachAssignmentContract,
        cacheLineageScopes:lockCacheLineage(parent.cacheLineageScopes),testOnly:true};
}

export function manifestBytes(root) {
    return Buffer.from(JSON.stringify(buildLockManifest(root),null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
    const root=path.resolve(process.argv[2]??process.cwd());
    const bytes=manifestBytes(root);
    fs.writeFileSync(path.join(root,MANIFEST),bytes,{flag:'wx'});
    console.log(JSON.stringify({path:MANIFEST,manifestSHA256:sha(bytes),manifest:JSON.parse(bytes)},null,2));
}
