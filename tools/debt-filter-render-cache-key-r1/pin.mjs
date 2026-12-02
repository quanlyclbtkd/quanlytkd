import {readFileSync} from 'node:fs';

export const cacheDeltaSHA256 = '2d957d703c27d9a7b49e968f44f0d1eea08542cc137ac82b474fa5b6e5ebe786';
export const checkpointId = 'V11R6_A9R18_DEBT_FILTER_RENDER_CACHE_KEY_R1';
export const checkpointRuntimeSHA256 = '59611772b5c95a645cbee27a0a960b0654f9930804ec44cc85a40d131bb5d7fe';
export const checkpointManifest = 'tools/v11r2/manifests/V11R6_A9R18_DEBT_FILTER_RENDER_CACHE_KEY_R1.json';
export const checkpointManifestSHA256 = 'fb39c0d5a2d60c62be9a3acc40d5343630751db5a1fab9cc8fb91ed6d22e686a';
const data=JSON.parse(readFileSync(new URL('../v11r2/manifests/V11R6_A9R18_DEBT_FILTER_RENDER_CACHE_KEY_R1.json',import.meta.url),'utf8'));

export const debtRenderCheckpoint = Object.freeze({
    id:checkpointId, manifest:checkpointManifest, runtimeSHA256:checkpointRuntimeSHA256,
    manifestSHA256:checkpointManifestSHA256,
    inputZIP_SHA256:'9a256c12dd0c188a464677508866bcb3cc729215c1745eb59a7026edfb0e59c6',
    appSHA256:'a9c92d0246b028df0aacdf1e2bc72ab684fb7f7b4df9744dd76fc2351deaa3a5',
    rulesSHA256:'1aa7fd38544142dcb82dbd8809f9ea65d6c77dc6427f60934e3333005062e6b3',
    indexesSHA256:'72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2',
    buildTag:'qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029',
    coachAssignmentContract:'server-verified-multi-branch-v1',
    canonicalFileCount:129,cacheLineageScopes:data.cacheLineageScopes,testOnly:true,
});
