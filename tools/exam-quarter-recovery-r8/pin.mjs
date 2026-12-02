import { examReadFix } from '../exam-quarter-evidence-fix/pin.mjs';

const cacheLineageScopes = examReadFix.cacheLineageScopes.map(scope => {
    if (scope.token === 'a9r18-exam-quarter-read-fix-893868c01c0c') {
        return { ...scope, token: 'a9r18-exam-quarter-recovery-r8-20261202' };
    }
    if (scope.token === 'production-security-trust-boundary-release-assurance-20260816-v5u6h') {
        return { ...scope, edges: [...scope.edges, ['js/services/finance.service.js', 'js/utils/format.js']] };
    }
    return scope;
});

export const examQuarterRecovery = Object.freeze({
  ...examReadFix,
  "id": "V11R6_A9R18_EXAM_QUARTER_RECOVERY_R8",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_QUARTER_READ_EVIDENCE_FIX",
  "parentRuntimeSHA256": "421dd0e2313a400b4921b0e6385c6c4769a2133a1caf9aa97c4657785839cba4",
  "parentManifestSHA256": "e2da17b110ab10b4b33fd12e8690fdbf4d05524c4c6a59f155d62ff088d0a2c0",
  "inputZIP_SHA256": "3e52a17e24bf1cb02bfb543e231efa64f7bb96dfce04402eaaa8711f06ad10b3",
  "runtimeSHA256": "7724c3af8019d6549346eababb0e119c013a8f62eab61a00fbe86de8074cbe6c",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_QUARTER_RECOVERY_R8.json",
  "manifestSHA256": "77112028dfa7175b020adcd66b62623b7be15bd04ddb1eb0fc8e8129de75d8e5",
  "appSHA256": "e04614e59abc8dd0d7bd2259e8d9f1dbe3220d2575d76020cacc85735f0ebb3c",
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = '748b86606b4a069ce772e143ed80491c5725996c4d0df23df386a80c91b80193';
