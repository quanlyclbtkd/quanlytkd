import { examLegacyScope } from '../exam-legacy-scope-r12/pin.mjs';

const currentToken = 'a9r18-exam-usability-r13-20261202';
const priorToken = 'a9r18-exam-legacy-scope-r12-20261202';
const reports = new Set(['js/modules/reports/reportExportFacade.js', 'js/modules/reports.js']);
const cacheLineageScopes = examLegacyScope.cacheLineageScopes.map(scope => scope.token === priorToken
    ? { token: currentToken, edges: [...scope.edges,
        ['js/main.js','js/modules/reports/reportExportFacade.js'],
        ['js/modules/reports/reportExportFacade.js','js/modules/reports.js'],
    ] }
    : { ...scope, edges: scope.edges.filter(([, to]) => !reports.has(to)) });

export const examUsability = Object.freeze({
  ...examLegacyScope,
  "id": "V11R6_A9R18_EXAM_USABILITY_R13",
  "parentSourceIdentity": "V11R6_A9R18_EXAM_LEGACY_SCOPE_R12",
  "parentRuntimeSHA256": "23cd4ad8a3a0c5062c0fb6f2a4738ab708fb6f3c9565005671f0f9c43131329f",
  "parentManifestSHA256": "10943d03e0b3b9ce69122f9009e59408203fbb6b818453ab5b409f9c1662d224",
  "inputZIP_SHA256": "ed5be33af4842b13916b7dfdcf4ee2d5d81b5561e194195da6a32f894e863c19",
  "runtimeSHA256": "6dbd00a1ee6ec7e8fbfbb4a7f012999947adb10a404c072d9ee9aff3187d17e8",
  "rulesSHA256": "185a1332971bdaef2c1b5f5a20bb367ffbfbaf736c2da2d1b5a1af5c400c22ac",
  "examActivationContract": "profile-scoped-review-and-verified-roster-v3",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_USABILITY_R13.json",
  "manifestSHA256": "cb3d0cb9ceed63d129a44e9bfe6bc82d7b9e4d9ece4337a5942b79b2ef209bf1",
  "appSHA256": "6fe325893ce524954ed290be8443ea8a4a563531705c7db2594eb61156191123",
  "canonicalFileCount": 135,
  cacheLineageScopes,
});
export const runtimeDeltaSHA256 = '241272978657e63b36bf744cd74dccbede5ea048e0dfc2a80babf0f692087c29';
