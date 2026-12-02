import { examGuardedCollection } from '../exam-collection-r9/pin.mjs';

const newToken = 'a9r18-exam-activation-r10-20261202';
const oldToken = 'a9r18-exam-guarded-collection-r9-20261202';
const changed = ({ to }) => to === 'js/modules/superadmin.js';
const cacheLineageScopes = examGuardedCollection.cacheLineageScopes.map(scope => scope.token === oldToken
    ? { token: newToken, edges: [...scope.edges,
        ['js/main.js','js/modules/superadmin.js'],
        ['js/modules/superadmin.js','js/modules/examActivationPanel.js'],
        ['js/modules/examActivationPanel.js','js/services/examQuarterActivation.js'],
        ['js/services/examQuarterActivation.js','js/core/examHistoryInventory.js'],
        ['js/services/finance.service.js','js/core/examCollectionAuthority.js'],
    ] }
    : { ...scope, edges: scope.edges.filter(([, to]) => !changed({ to })) });

export const examActivation = Object.freeze({
  ...examGuardedCollection,
  "id": "V11R6_A9R18_EXAM_ACTIVATION_R10",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_GUARDED_COLLECTION_R9",
  "parentRuntimeSHA256": "6435a62558cdb0777ff9605cf922a72bc26d10341f469041ee33bbe8a097f600",
  "parentManifestSHA256": "daa1d9b5063c18de76404de3255c8f8184b80a7ea4114c0d92cdbe7ac3046f41",
  "inputZIP_SHA256": "82412ed61668bd8a9e156b0550e9fcce5beddee2666b4cd6cd1e34be1ddf567c",
  "runtimeSHA256": "b9802e8ef9fdfc250d550ab3794f0308db2561b4ef2ee0f8914bb9912a1cd0f6",
  "rulesSHA256": "2b308ca69dbebb983b3efebc1a2a4dc6f79830dc4ac8a132fc4f579e58693be9",
  "examActivationContract": "server-reviewed-superadmin-panel-v1",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_ACTIVATION_R10.json",
  "manifestSHA256": "e81fa49144ba2a7a9ad5e886ae966936fb6d42970d17c06994cf7bd6a8ca3c0f",
  "appSHA256": "b77874c52b6cbe057a7c094ecd8b819cfc46dc618c9aff828bce20ed70549527",
  "canonicalFileCount": 135,
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = 'c2aeeca02a94ad550d2376d3ef949d0025aa05b949b6bf5dfcbf40a890c78ac6';
export const addedRuntime = Object.freeze(["js/core/examCollectionAuthority.js", "js/core/examHistoryInventory.js", "js/modules/examActivationPanel.js", "js/services/examQuarterActivation.js"]);
