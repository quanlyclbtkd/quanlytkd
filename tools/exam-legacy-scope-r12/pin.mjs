import { examAutoCollection } from '../exam-auto-collection-r11/pin.mjs';

const cacheLineageScopes = examAutoCollection.cacheLineageScopes.map(scope =>
    scope.token === 'a9r18-exam-auto-collection-r11-20261202'
        ? { token: 'a9r18-exam-legacy-scope-r12-20261202', edges: [...scope.edges,
            ['js/services/examQuarterAutoPrepare.js','js/core/examLegacyScope.js'],
        ] }
        : scope);

export const examLegacyScope = Object.freeze({
  ...examAutoCollection,
  "id": "V11R6_A9R18_EXAM_LEGACY_SCOPE_R12",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_AUTO_COLLECTION_R11",
  "parentRuntimeSHA256": "cbb6842cdd390a7b42f995ce82df3bbc6681f1c842099ab0e3bdd11db159a972",
  "parentManifestSHA256": "f4de0dc51aa30c0a7de0c5fc2dbedee055e2c4dfb354d8fb5295cb2646311a0b",
  "inputZIP_SHA256": "e38b28e07d62dbff17486bf02b5c60564da772cfad903bf7ec8e88f93edd0276",
  "runtimeSHA256": "23cd4ad8a3a0c5062c0fb6f2a4738ab708fb6f3c9565005671f0f9c43131329f",
  "rulesSHA256": "35a6b05ec2a53d8025ee9d24c936775225ffc3d2bae8edfecf8ca9bb54cefede",
  "examActivationContract": "tenant-scoped-legacy-history-review-v2",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_LEGACY_SCOPE_R12.json",
  "manifestSHA256": "10943d03e0b3b9ce69122f9009e59408203fbb6b818453ab5b409f9c1662d224",
  "appSHA256": "843cf1a1739a9d0c20f10dff1442b4345e4ca4c3c14c92bb299a9eae676f1f26",
  "canonicalFileCount": 135,
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = '3ea881b64814f52fc56ada3df20884efac65005a4c9ec017165ff127e2f3e2cf';
export const addedRuntime = Object.freeze(["js/core/examLegacyScope.js"]);
