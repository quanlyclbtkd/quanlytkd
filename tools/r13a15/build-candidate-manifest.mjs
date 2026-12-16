import fs from 'node:fs'; import path from 'node:path'; import {createHash} from 'node:crypto';
import {runtimeHash} from '../v11r2/cutover.mjs'; import {buildImportGraph,buildTag,cacheToken} from '../v11r2/import-graph.mjs';
const root=path.resolve(process.argv[2]||'.');
const parentPath='tools/r13a-current-test/R13A14R3_ADMISSION_HISTORY_COMPLETION_CANDIDATE_MANIFEST.json';
const parent=JSON.parse(fs.readFileSync(path.join(root,parentPath),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const token='a9r18-r13a15-tuition-recorded-accounting-month-20261216';
const semanticFiles=['app.js','js/main.js','js/store.js','js/ui/render.js','js/ui/render/listComputationRefresh.js','js/ui/render/computation/financeRenderer.js','js/services/finance.service.js','js/modules/searchRuntime.js','js/modules/finance.js','js/modules/finance/finance.pagination.js','js/core/tuitionCommandBoundary.js','js/core/transactionCanonicalBoundary.js'];
function dependencyClosure(graph,seeds){const S=new Set(seeds);let changed=true;while(changed){changed=false;for(const e of graph.edges)if(e.to&&S.has(e.to)&&!S.has(e.from)){S.add(e.from);changed=true}}return [...S].sort();}
function immutableFiles(entries){const actual={},seen=new Set();function visit(rel){const f=path.join(root,rel),st=fs.lstatSync(f),key=rel.toLowerCase();if(seen.has(key)||st.isSymbolicLink())throw Error('UNSAFE '+rel);seen.add(key);if(st.isDirectory())for(const n of fs.readdirSync(f).sort())visit(rel+'/'+n);else actual[rel]=sha(fs.readFileSync(f));}for(const rel of entries)visit(rel);return actual;}
const graph=buildImportGraph(root), publicGraph=buildImportGraph(path.join(root,'public')); if(JSON.stringify(graph)!==JSON.stringify(publicGraph)) throw Error('ROOT_PUBLIC_GRAPH_MISMATCH');
const affected=dependencyClosure(graph,semanticFiles), S=new Set(affected);const cacheLineage=graph.edges.filter(e=>e.to&&S.has(e.to)); if(cacheLineage.some(e=>cacheToken(e.url)!==token)) throw Error('STALE_CACHE_LINEAGE');
const files=immutableFiles(parent.roots);
const base='/mnt/data/r13a15_base/SOURCE'; const changedRuntimeFiles=[]; for(const rel of Object.keys(files)){if(rel.startsWith('public/'))continue;const b=path.join(base,rel),c=path.join(root,rel);if(fs.existsSync(b)&&fs.lstatSync(b).isFile()&&fs.lstatSync(c).isFile()&&sha(fs.readFileSync(b))!==sha(fs.readFileSync(c)))changedRuntimeFiles.push(rel);} changedRuntimeFiles.sort();
const allowed=[...new Set([...parent.allowedCallers,'tools/r13a15/tuition-recorded-accounting-month.mjs'])].sort();
const m={
 schema:'r13a15-tuition-recorded-accounting-month-candidate-manifest-v1',id:'R13A15_TUITION_RECORDED_ACCOUNTING_MONTH_STATIC_TEST_ONLY',parentId:parent.id,parentRuntimeSHA256:parent.runtimeSHA256,
 testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false,
 runtimeSHA256:runtimeHash(root),publicRuntimeSHA256:runtimeHash(path.join(root,'public')),rulesSHA256:files['firestore.rules'],indexesSHA256:files['firestore.indexes.json'],packageLockSHA256:files['package-lock.json'],buildTag:buildTag(fs.readFileSync(path.join(root,'js/main.js'),'utf8')).tag,cacheToken:token,
 fileCount:Object.keys(files).length,roots:parent.roots,files,graph,affected,cacheScope:affected,cacheLineage,allowedCallers:allowed,changedRuntimeFiles,protectedParentFiles:parent.protectedParentFiles,coachAssignmentContract:parent.coachAssignmentContract,testOwnerBudget:'22/38/16',parentStatus:'R13A14R3_ADMISSION_HISTORY_COMPLETION_CANDIDATE_PENDING_REAL_DATA',parentManifestSHA256:sha(fs.readFileSync(path.join(root,parentPath))),semanticFiles
};
const out=path.join(root,'tools/r13a-current-test/R13A15_TUITION_RECORDED_ACCOUNTING_MONTH_CANDIDATE_MANIFEST.json');fs.writeFileSync(out,JSON.stringify(m,null,2)+'\n');console.log(JSON.stringify({out,runtime:m.runtimeSHA256,fileCount:m.fileCount,affected:m.affected.length,lineage:m.cacheLineage.length,changedRuntimeFiles:m.changedRuntimeFiles},null,2));
