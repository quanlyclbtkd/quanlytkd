import {readFileSync} from 'node:fs';

export const id = 'V11R6_A9R18_DEBT_FILTER_ACCESSIBLE_NAME_R1';
export const manifest = `tools/v11r2/manifests/${id}.json`;
export const manifestSHA256 = 'f940da4c7bdca5224ae85d4eb7366019961360704f0f72a736f64e724ff546b8';
export const runtimeSHA256 = '74305ca8bb7d4fc08b93699f657ed52742d75e3be676cf95448460d7cb2a6743';
export const mainToken = 'a9r18-debt-filter-main-r1-f773f670fd5d';
export const studentsToken = 'a9r18-debt-filter-accessible-name-r1';
export const appToken = 'a9r18-mi-lock-r1-a9c92d0246b0';

const doc = JSON.parse(readFileSync(new URL(`../v11r2/manifests/${id}.json`, import.meta.url), 'utf8'));
export const debtFilterPin = Object.freeze({
    id, manifest, manifestSHA256, runtimeSHA256,
    inputZIP_SHA256: '4b0ba6fdde49b4a8c75d7e8698693cbb8463c1cb2bec1020067877cf5e075ab8',
    appSHA256: 'a9c92d0246b028df0aacdf1e2bc72ab684fb7f7b4df9744dd76fc2351deaa3a5',
    rulesSHA256: '1aa7fd38544142dcb82dbd8809f9ea65d6c77dc6427f60934e3333005062e6b3',
    indexesSHA256: '72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2',
    buildTag: 'qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029',
    coachAssignmentContract: 'server-verified-multi-branch-v1',
    cacheLineageScopes: doc.cacheLineageScopes,
    canonicalFileCount: 129,
    testOnly: true,
});
