import { examQuarterRecovery } from '../exam-quarter-recovery-r8/pin.mjs';

const cacheLineageScopes = examQuarterRecovery.cacheLineageScopes.map(scope =>
    scope.token === 'a9r18-exam-quarter-recovery-r8-20261202'
        ? { ...scope, token: 'a9r18-exam-guarded-collection-r9-20261202' }
        : scope);

export const examGuardedCollection = Object.freeze({
  ...examQuarterRecovery,
  "id": "V11R6_A9R18_EXAM_GUARDED_COLLECTION_R9",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_QUARTER_RECOVERY_R8",
  "parentRuntimeSHA256": "7724c3af8019d6549346eababb0e119c013a8f62eab61a00fbe86de8074cbe6c",
  "parentManifestSHA256": "77112028dfa7175b020adcd66b62623b7be15bd04ddb1eb0fc8e8129de75d8e5",
  "inputZIP_SHA256": "749411de1a776270b50ddbd7d4ea8792e02cd7989510a2ddb35bb0426c2e69e6",
  "runtimeSHA256": "6435a62558cdb0777ff9605cf922a72bc26d10341f469041ee33bbe8a097f600",
  "rulesSHA256": "2b308ca69dbebb983b3efebc1a2a4dc6f79830dc4ac8a132fc4f579e58693be9",
  "examWriteContract": "quarter-guarded-receipt-v1",
  "examCoverageContract": "verified-quarter-history-and-claim-v1",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_GUARDED_COLLECTION_R9.json",
  "manifestSHA256": "daa1d9b5063c18de76404de3255c8f8184b80a7ea4114c0d92cdbe7ac3046f41",
  "appSHA256": "266632856be5707f6afa8ca84d3674e06ccb33f36efcc466436523ffb288ac9a",
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = '4cc45b871404d1e8d0b88de85e6d1c3f10009d3562f7a18f28068c754719ab18';
