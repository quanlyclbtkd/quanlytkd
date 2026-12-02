import { examActivation } from '../exam-activation-r10/pin.mjs';

const newToken = 'a9r18-exam-auto-collection-r11-20261202';
const oldToken = 'a9r18-exam-activation-r10-20261202';
const retired = new Set(['js/modules/examActivationPanel.js', 'js/services/examQuarterActivation.js']);
const cacheLineageScopes = examActivation.cacheLineageScopes.map(scope => scope.token === oldToken
    ? { token: newToken, edges: [...scope.edges.filter(([from, to]) => !retired.has(from) && !retired.has(to)),
        ['js/services/finance.service.js','js/services/examQuarterAutoPrepare.js'],
    ] }
    : scope);

export const examAutoCollection = Object.freeze({
  ...examActivation,
  "id": "V11R6_A9R18_EXAM_AUTO_COLLECTION_R11",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_ACTIVATION_R10",
  "parentRuntimeSHA256": "b9802e8ef9fdfc250d550ab3794f0308db2561b4ef2ee0f8914bb9912a1cd0f6",
  "parentManifestSHA256": "e81fa49144ba2a7a9ad5e886ae966936fb6d42970d17c06994cf7bd6a8ca3c0f",
  "inputZIP_SHA256": "6f942419f4ea373f01417b74c8b1a2a7725a9af3cbf60eafb9ef58aeaf76de43",
  "runtimeSHA256": "cbb6842cdd390a7b42f995ce82df3bbc6681f1c842099ab0e3bdd11db159a972",
  "rulesSHA256": "63c3fac7e37b1e46e06bd6dada2cfc401df10f8d45c3d8083c5ee187e34d2c53",
  "examActivationContract": "tenant-quarter-first-collection-v1",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_AUTO_COLLECTION_R11.json",
  "manifestSHA256": "f4de0dc51aa30c0a7de0c5fc2dbedee055e2c4dfb354d8fb5295cb2646311a0b",
  "appSHA256": "b77874c52b6cbe057a7c094ecd8b819cfc46dc618c9aff828bce20ed70549527",
  "canonicalFileCount": 134,
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = '151854b4c4b16a2d733b8270047d52e8b6dd195100dc65f69d3079b953b7e294';
export const addedRuntime = Object.freeze(["js/services/examQuarterAutoPrepare.js"]);
export const removedRuntime = Object.freeze(["js/modules/examActivationPanel.js", "js/services/examQuarterActivation.js"]);
