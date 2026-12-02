export const examQuarterR4 = Object.freeze({
  "id": "V11R6_A9R18_EXAM_QUARTER_AUTOLOAD_CROSS_BELT_R4",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_QUARTER_AUTOLOAD_CROSS_BELT_R4.json",
  "manifestSHA256": "e8e0bfe766d106eda09943a83ec8c4f04e7de87954050ec8ae5e9c360e17bc4e",
  "runtimeSHA256": "a4ad085e582dfebe22458d49b2ad66721ae2fddfde653754a21035bd48ea818c",
  "inputZIP_SHA256": "d436aa95eb6a9f2b51dc3e7bd346f0e180a8c29acc83d2b7b9234f926aaffcfd",
  "appSHA256": "5f22993d102e7511b30a0e656f2740dbcde7293c0f88db50b3559d809892ae32",
  "rulesSHA256": "f8c32c09839c827a88475548d46212e4d6c5f8ec4db9d370c193d22250c6503e",
  "indexesSHA256": "72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2",
  "buildTag": "qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029",
  "coachAssignmentContract": "server-verified-multi-branch-v1",
  "canonicalFileCount": 131,
  "examWriteContract": "quarter-read-only-v1",
  "examCoverageContract": "superadmin-sealed-fence-v1",
  "cacheLineageScopes": [
    {
      "token": "global-ownership-adoption-cleanup-20260615",
      "edges": [
        [
          "index.html",
          "js/legacy/legacyUiFallbacks.js"
        ]
      ]
    },
    {
      "token": "attendance-canonical-ownership-20260616",
      "edges": [
        [
          "index.html",
          "js/legacy/legacyAttendanceFallbacks.js"
        ]
      ]
    },
    {
      "token": "tailwind-static-build-20260608",
      "edges": [
        [
          "index.html",
          "js/core/lazyAssetsBootstrap.js"
        ]
      ]
    },
    {
      "token": "coach-branch-runtime-repair-20260627-v4b1",
      "edges": [
        [
          "index.html",
          "js/core/branchIdentity.js"
        ]
      ]
    },
    {
      "token": "fin-canon-r1-2-20261031",
      "edges": [
        [
          "index.html",
          "js/core/transactionCanonicalBoundary.js"
        ]
      ]
    },
    {
      "token": "quit-context-render-loop-guard-20260722-v5s",
      "edges": [
        [
          "index.html",
          "js/core/debtProfileReadBoundary.js"
        ]
      ]
    },
    {
      "token": "profile-display-name-safe-edit-20260916-v5u6h8r1",
      "edges": [
        [
          "index.html",
          "js/core/profileCanonicalStore.js"
        ],
        [
          "js/main.js",
          "js/core/studentSearchIndex.js"
        ],
        [
          "js/data/quitProfileBoundary.js",
          "js/core/studentSearchIndex.js"
        ],
        [
          "js/modules/searchRuntime.js",
          "js/core/studentSearchIndex.js"
        ],
        [
          "js/ui/render/computation/financeRenderer.js",
          "js/core/studentSearchIndex.js"
        ],
        [
          "js/ui/render/computation/studentsRenderer.js",
          "js/core/studentSearchIndex.js"
        ],
        [
          "js/ui/render/computation/inventoryRenderer.js",
          "js/core/studentSearchIndex.js"
        ]
      ]
    },
    {
      "token": "a9r18-exam-quarter-r4-2e873760f812",
      "edges": [
        [
          "index.html",
          "app.js"
        ],
        [
          "index.html",
          "js/main.js"
        ],
        [
          "js/main.js",
          "js/modules/reports/reportExportFacade.js"
        ],
        [
          "js/main.js",
          "js/ui/tabs.js"
        ],
        [
          "js/main.js",
          "js/ui/render.js"
        ],
        [
          "js/main.js",
          "js/ui/render/renderFinance.js"
        ],
        [
          "js/main.js",
          "js/core/tuitionCommandBoundary.js"
        ],
        [
          "js/main.js",
          "js/listeners/profiles.listeners.js"
        ],
        [
          "js/main.js",
          "js/modules/students.js"
        ],
        [
          "js/main.js",
          "js/modules/finance.js"
        ],
        [
          "js/main.js",
          "js/modules/dashboard.js"
        ],
        [
          "js/main.js",
          "app.js"
        ],
        [
          "js/modules/reports/reportExportFacade.js",
          "js/modules/reports.js"
        ],
        [
          "js/ui/tabs.js",
          "js/listeners/exam.listeners.js"
        ],
        [
          "js/ui/render.js",
          "js/modules/dashboard.js"
        ],
        [
          "js/core/tuitionCommandBoundary.js",
          "js/services/finance.service.js"
        ],
        [
          "js/listeners/profiles.listeners.js",
          "js/listeners/exam.listeners.js"
        ],
        [
          "js/modules/students.js",
          "js/services/finance.service.js"
        ],
        [
          "js/modules/students.js",
          "js/modules/students.js"
        ],
        [
          "js/modules/finance.js",
          "js/services/finance.service.js"
        ],
        [
          "js/modules/finance.js",
          "js/ui/render/renderFinance.js"
        ],
        [
          "js/listeners/exam.listeners.js",
          "js/services/finance.service.js"
        ],
        [
          "js/services/finance.service.js",
          "js/core/examPeriod.js"
        ],
        [
          "js/services/finance.service.js",
          "js/core/examQuarterLedger.js"
        ],
        [
          "js/core/examQuarterLedger.js",
          "js/core/examPeriod.js"
        ]
      ]
    },
    {
      "token": "production-authority-closure-20260814-v5u6e",
      "edges": [
        [
          "js/main.js",
          "js/core/productionAuthorityPolicy.js"
        ],
        [
          "js/main.js",
          "js/core/productionStabilityGate.js"
        ]
      ]
    },
    {
      "token": "qr-v11r6-a9r18-usability-perf-r2r4-finance5-20261029",
      "edges": [
        [
          "js/main.js",
          "js/core/clubStatsAutoCache.js"
        ]
      ]
    },
    {
      "token": "a9r18-reachable-dom-trust-r1-4b-20261105",
      "edges": [
        [
          "js/main.js",
          "js/core/superAdminServerRefresh.js"
        ],
        [
          "js/main.js",
          "js/core/multiItemInventorySafety.js"
        ],
        [
          "js/ui/render.js",
          "js/ui/render/computation/inventoryRenderer.js"
        ]
      ]
    },
    {
      "token": "a9r18-fin-delete-context-tail-r1-2a1-20261102",
      "edges": [
        [
          "js/main.js",
          "js/core/financialActionAuditGuard.js"
        ]
      ]
    },
    {
      "token": "a9r18-debt-render-cache-key-r1",
      "edges": [
        [
          "js/main.js",
          "js/ui/render/renderStudents.js"
        ],
        [
          "js/main.js",
          "js/ui/render/renderInvalidation.js"
        ],
        [
          "js/ui/render.js",
          "js/ui/render/computation/studentsRenderer.js"
        ],
        [
          "js/ui/render/renderStudents.js",
          "js/ui/render/computation/studentsRenderer.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/computation/studentsRenderer.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/listComputationRefresh.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/ui/render/computation/studentsRenderer.js"
        ]
      ]
    },
    {
      "token": "qr-v11r6-a9r16a-r2-sequential-closure-20261025",
      "edges": [
        [
          "js/main.js",
          "js/ui/render/renderInventory.js"
        ],
        [
          "js/main.js",
          "js/utils/formatters.js"
        ],
        [
          "js/main.js",
          "js/modules/qrBankingHelpers.js"
        ],
        [
          "js/ui/render.js",
          "js/ui/render/computation/financeRenderer.js"
        ],
        [
          "js/ui/render/renderFinance.js",
          "js/ui/render/computation/financeRenderer.js"
        ],
        [
          "js/ui/render/renderInventory.js",
          "js/ui/render/computation/inventoryRenderer.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/computation/financeRenderer.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/computation/inventoryRenderer.js"
        ],
        [
          "js/modules/receiptHelpers.js",
          "js/utils/formatters.js"
        ],
        [
          "js/modules/qrBankingHelpers.js",
          "js/utils/formatters.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/ui/render/computation/financeRenderer.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/ui/render/computation/inventoryRenderer.js"
        ]
      ]
    },
    {
      "token": "attendance-daily-single-refresh-authority-20260813-v5u6d",
      "edges": [
        [
          "js/main.js",
          "js/ui/render/renderAttendance.js"
        ]
      ]
    },
    {
      "token": "a9r18-bstats-r1-1-20261031",
      "edges": [
        [
          "js/main.js",
          "js/ui/render/renderDashboard.js"
        ],
        [
          "js/ui/render.js",
          "js/ui/render/computation/dashboardRenderer.js"
        ],
        [
          "js/ui/render/renderDashboard.js",
          "js/ui/render/computation/dashboardRenderer.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/computation/dashboardRenderer.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/ui/render/computation/dashboardRenderer.js"
        ]
      ]
    },
    {
      "token": "production-security-trust-boundary-release-assurance-20260816-v5u6h",
      "edges": [
        [
          "js/main.js",
          "js/utils/format.js"
        ],
        [
          "js/main.js",
          "js/modules/superadmin.js"
        ],
        [
          "js/ui/tabs.js",
          "js/utils/format.js"
        ],
        [
          "js/ui/render.js",
          "js/utils/format.js"
        ],
        [
          "js/utils/formatters.js",
          "js/utils/format.js"
        ],
        [
          "js/core/tuitionCommandBoundary.js",
          "js/utils/format.js"
        ],
        [
          "js/modules/students.js",
          "js/utils/format.js"
        ],
        [
          "js/modules/finance.js",
          "js/utils/format.js"
        ],
        [
          "js/modules/inventory.js",
          "js/utils/format.js"
        ],
        [
          "js/modules/reports.js",
          "js/utils/format.js"
        ],
        [
          "js/ui/render/computation/financeRenderer.js",
          "js/utils/format.js"
        ],
        [
          "js/ui/render/computation/studentsRenderer.js",
          "js/utils/format.js"
        ],
        [
          "js/ui/render/computation/inventoryRenderer.js",
          "js/utils/format.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/utils/format.js"
        ]
      ]
    },
    {
      "token": "qr-v11r6-a9r18-stability-r2-redo-s4-20261027",
      "edges": [
        [
          "js/main.js",
          "js/modules/receiptHelpers.js"
        ]
      ]
    },
    {
      "token": "tuition-command-cutover-20260730-v5u2",
      "edges": [
        [
          "js/main.js",
          "js/core/canonicalDomainCommandBoundary.js"
        ]
      ]
    },
    {
      "token": "inventory-ledger-reconciliation-20260616-v2c",
      "edges": [
        [
          "js/main.js",
          "js/core/inventoryMultiItemReadOnlyUI.js"
        ]
      ]
    },
    {
      "token": "student-given-name-priority-20260811-v5u3",
      "edges": [
        [
          "js/main.js",
          "js/data/quitProfileBoundary.js"
        ],
        [
          "js/main.js",
          "js/modules/searchRuntime.js"
        ]
      ]
    },
    {
      "token": "a9r18-inventory-stock-authority-r1-20261108",
      "edges": [
        [
          "js/main.js",
          "js/modules/inventory.js"
        ],
        [
          "js/modules/students.js",
          "js/services/inventory.service.js"
        ],
        [
          "js/modules/inventory.js",
          "js/services/inventory.service.js"
        ],
        [
          "js/services/finance.service.js",
          "js/services/inventory.service.js"
        ]
      ]
    },
    {
      "token": "att-history-r1-1-20261031",
      "edges": [
        [
          "js/main.js",
          "js/modules/attendance.js"
        ],
        [
          "js/modules/reports/reportExportFacade.js",
          "js/modules/reports/attendanceExcelReport.js"
        ],
        [
          "js/modules/attendance.js",
          "js/services/attendance.service.js"
        ]
      ]
    },
    {
      "token": "qr-v11r6-a9r16a-r3r1-reviewed-history-20261026",
      "edges": [
        [
          "js/ui/tabs.js",
          "js/listeners/attendance.listeners.js"
        ]
      ]
    },
    {
      "token": "a9r18-qr-memo-r1-2d-20261103",
      "edges": [
        [
          "js/modules/finance.js",
          "js/modules/finance/finance.pagination.js"
        ]
      ]
    }
  ],
  "testOnly": true
});
export const runtimeDeltaSHA256 = "2560822a4d71db2decef16fbf994cf2ce5f07b81eb0c9ff9214f54fb246225f5";
