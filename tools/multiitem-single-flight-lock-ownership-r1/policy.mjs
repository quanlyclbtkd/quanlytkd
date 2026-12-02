import fs from 'node:fs';
import path from 'node:path';
import { sha } from '../current-lineage-governance-r1/build-manifest.mjs';
import { buildImportGraph, cacheToken } from '../v11r2/import-graph.mjs';
import { APP_SHA256 as PARENT_APP_SHA, OLD_APP_TOKEN as MAIN_TOKEN } from '../qr-report-release-closure-r1-1/release-policy.mjs';

import { APP_SHA, APP_TOKEN, PARENT_TOKEN, requireLock } from './lineage.mjs';
export { APP_SHA, APP_TOKEN, PARENT_TOKEN, requireLock, lockCacheLineage } from './lineage.mjs';

export const ID='V11R6_A9R18_MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1';
export const INPUT_SHA='307ea2c67d61c2b5f3cbaeec4ed2ef68a2158971cce993aeb0e5145bfdccb066';
export const MANIFEST='tools/v11r2/manifests/'+ID+'.json';
export const HANDLER_START='window.processMultiItem = async (action) => {';
export const HANDLER_END='// ─── Setup currency inputs for multi-item modal';
export const OLD_RELEASE="        if (action === 'pay') window.processMultiItem.__atomicInFlight = false;\n";
export const OWNER_RELEASE="        if (action === 'pay' && _miOwnsAtomicLock) {\n            window.processMultiItem.__atomicInFlight = false;\n        }\n";
export const PARENT_HANDLER_SHA='a336babb43e78bdae156a2e2e63fbb2304c076ecaaa3ea9de198922fae861feb';
const LOADER_PREFIX='<script defer src="app.js?v=';
const LOADER_SUFFIX='"></script>';
const edits=[
    ['    let _miAuditIntent = null;\n','    let _miAuditIntent = null;\n    let _miOwnsAtomicLock = false;\n'],
    ['            window.processMultiItem.__atomicInFlight = true;\n',
     '            window.processMultiItem.__atomicInFlight = true;\n            _miOwnsAtomicLock = true;\n'],
    [OLD_RELEASE,OWNER_RELEASE],
];

export function revertAuthorizedLockHunks(source) {
    const left=source.indexOf(HANDLER_START), right=source.indexOf(HANDLER_END,left);
    requireLock(left>=0 && right>left && source.lastIndexOf(HANDLER_START)===left,'LOCK_HANDLER_BOUNDARY_INVALID');
    let handler=source.slice(left,right);
    for(const [before,after] of edits) {
        requireLock(handler.split(after).length===2,'LOCK_OWNERSHIP_HUNKS_INVALID');
        handler=handler.replace(after,before);
    }
    requireLock(sha(handler)===PARENT_HANDLER_SHA,'LOCK_HANDLER_SCOPE_DRIFT');
    const parent=source.slice(0,left)+handler+source.slice(right);
    requireLock(sha(parent)===PARENT_APP_SHA,'LOCK_APP_SCOPE_DRIFT');
    return parent;
}

export function revertActiveLoader(html) {
    const newLoader=LOADER_PREFIX+APP_TOKEN+LOADER_SUFFIX;
    requireLock(html.split(newLoader).length===2,'LOCK_ACTIVE_APP_LOADER_INVALID');
    return html.replace(newLoader,LOADER_PREFIX+PARENT_TOKEN+LOADER_SUFFIX);
}

export function verifyActiveAppCache(root,graph=buildImportGraph(root)) {
    const refs=graph.edges.filter(e=>e.from==='index.html');
    const apps=refs.filter(e=>e.to==='app.js');
    requireLock(apps.length===1 && apps[0].kind==='html-script','LOCK_APP_SCRIPT_COUNT_INVALID');
    requireLock(apps[0].url==='app.js?v='+APP_TOKEN,'LOCK_ACTIVE_APP_CACHE_TOKEN_INVALID');
    const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
    requireLock(html.slice(apps[0].start-'<script defer src="'.length,
        apps[0].end+LOADER_SUFFIX.length)===LOADER_PREFIX+APP_TOKEN+LOADER_SUFFIX,'LOCK_APP_DEFER_CHANGED');
    const main=refs.filter(e=>e.to==='js/main.js');
    requireLock(main.length===1 && main[0].kind==='script-loader' && apps[0].start<main[0].start &&
        cacheToken(main[0].url)===MAIN_TOKEN,'LOCK_BOOTSTRAP_ORDER_OR_MAIN_TOKEN_CHANGED');
    return {appToken:APP_TOKEN,activeAppScripts:apps.length,defer:true,mainUrl:main[0].url,legacyBeforeMain:true};
}
