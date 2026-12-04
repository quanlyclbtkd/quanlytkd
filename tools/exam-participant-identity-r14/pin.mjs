import { examUsability } from '../exam-usability-r13/pin.mjs';

const previousToken = 'a9r18-exam-usability-r13-20261202';
const currentToken = 'a9r18-exam-financial-authority-r14-r1-20261203';
const participant = 'js/core/examParticipantIdentity.js';
const scopes = examUsability.cacheLineageScopes.map(scope => scope.token !== previousToken ? scope : {
    token: currentToken,
    edges: [...scope.edges,
        ['js/core/examHistoryInventory.js', participant],
        ['js/core/examQuarterLedger.js', participant],
        ['js/core/examLegacyScope.js', participant],
        ['js/core/examLegacyScope.js', 'js/core/examHistoryInventory.js'],
        ['js/services/examQuarterAutoPrepare.js', 'js/core/examHistoryInventory.js'],
        ['js/services/finance.service.js', participant],
    ],
});

export const examParticipantIdentityPin = Object.freeze({
    ...examUsability,
    ...{
    "id": "V11R6_A9R18_EXAM_PARTICIPANT_IDENTITY_R14_R1",
    "parentSourceIdentity": "V11R6_A9R18_EXAM_USABILITY_R13",
    "parentRuntimeSHA256": "6dbd00a1ee6ec7e8fbfbb4a7f012999947adb10a404c072d9ee9aff3187d17e8",
    "parentManifestSHA256": "cb3d0cb9ceed63d129a44e9bfe6bc82d7b9e4d9ece4337a5942b79b2ef209bf1",
    "inputZIP_SHA256": "02774306cbc60c2f24497aeb7d4f6bf13210372fc594257394b623744153d2ac",
    "runtimeSHA256": "ca2d0a1d9701376cec239958f9c8f629217d2741282ae3953157315bce48a13f",
    "rulesSHA256": "185a1332971bdaef2c1b5f5a20bb367ffbfbaf736c2da2d1b5a1af5c400c22ac",
    "indexesSHA256": "72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2",
    "coachAssignmentContract": "server-verified-multi-branch-v1",
    "testOnly": true,
    "examParticipantIdentityContract": "canonical-profile-document-and-verified-alias-v1",
    "examWriteContract": "quarter-guarded-receipt-v1",
    "examCoverageContract": "verified-quarter-history-and-claim-v1",
    "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_PARTICIPANT_IDENTITY_R14_R1.json",
    "manifestSHA256": "5781d4e4f8f5348c2cd8dbf81f0234fe9911b0bc920b32121cf15158a8a5d19d",
    "appSHA256": "6fe325893ce524954ed290be8443ea8a4a563531705c7db2594eb61156191123",
    "canonicalFileCount": 136
},
    cacheLineageScopes: scopes,
});
export const runtimeDeltaSHA256 = '2bb2fc10b492ef77e13a8428d19e492e18dcde76fddca79d7e5338aed75c8f15';
