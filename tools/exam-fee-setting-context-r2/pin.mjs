export const examFeeCheckpoint = Object.freeze({
  "id": "V11R6_A9R18_EXAM_FEE_SETTING_CONTEXT_R2",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_FEE_SETTING_CONTEXT_R2.json",
  "manifestSHA256": "9b47038cfe0a1257875e655d4b53ffb34116b86272196ef5d95e2c99e4880a7c",
  "runtimeSHA256": "fbcdf162fb3b8c05be0940ad81c5e70e8b3d190d5929f0de05d45a7a0e7b3651",
  "inputZIP_SHA256": "ee19f61fdb8133b936f895ef33ef95ad06e55a208785d26cd6b875e291f31276",
  "appSHA256": "a9c92d0246b028df0aacdf1e2bc72ab684fb7f7b4df9744dd76fc2351deaa3a5",
  "rulesSHA256": "1aa7fd38544142dcb82dbd8809f9ea65d6c77dc6427f60934e3333005062e6b3",
  "indexesSHA256": "72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2",
  "buildTag": "qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029",
  "coachAssignmentContract": "server-verified-multi-branch-v1",
  "canonicalFileCount": 129,
  "cacheLineageScopes": [
    {
      "token": "a9r18-inventory-stock-authority-r1-20261108",
      "edges": [
        [
          "js/main.js",
          "js/core/tuitionCommandBoundary.js"
        ],
        [
          "js/main.js",
          "js/modules/finance.js"
        ],
        [
          "js/main.js",
          "js/modules/inventory.js"
        ],
        [
          "js/main.js",
          "app.js"
        ],
        [
          "js/core/tuitionCommandBoundary.js",
          "js/services/finance.service.js"
        ],
        [
          "js/modules/students.js",
          "js/services/inventory.service.js"
        ],
        [
          "js/modules/students.js",
          "js/services/finance.service.js"
        ],
        [
          "js/modules/finance.js",
          "js/services/finance.service.js"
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
          "js/main.js",
          "js/modules/dashboard.js"
        ],
        [
          "js/ui/render.js",
          "js/modules/dashboard.js"
        ],
        [
          "js/ui/render.js",
          "js/ui/render/computation/inventoryRenderer.js"
        ]
      ]
    },
    {
      "token": "a9r18-qr-memo-r1-2d-20261103",
      "edges": [
        [
          "js/main.js",
          "js/ui/render/renderFinance.js"
        ],
        [
          "js/modules/finance.js",
          "js/modules/finance/finance.pagination.js"
        ],
        [
          "js/modules/finance.js",
          "js/ui/render/renderFinance.js"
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
          "js/main.js",
          "js/modules/reports/reportExportFacade.js"
        ],
        [
          "js/modules/attendance.js",
          "js/services/attendance.service.js"
        ],
        [
          "js/modules/reports/reportExportFacade.js",
          "js/modules/reports/attendanceExcelReport.js"
        ]
      ]
    },
    {
      "token": "a9r18-mi-lock-r1-a9c92d0246b0",
      "edges": [
        [
          "index.html",
          "app.js"
        ]
      ]
    },
    {
      "token": "a9r18-debt-filter-accessible-name-r1",
      "edges": [
        [
          "js/main.js",
          "js/modules/students.js"
        ],
        [
          "js/modules/students.js",
          "js/modules/students.js"
        ]
      ]
    },
    {
      "token": "a9r18-debt-render-cache-key-r1",
      "edges": [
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
          "js/ui/render/listComputationRefresh.js"
        ],
        [
          "js/ui/render/renderInvalidation.js",
          "js/ui/render/computation/studentsRenderer.js"
        ],
        [
          "js/ui/render/listComputationRefresh.js",
          "js/ui/render/computation/studentsRenderer.js"
        ],
        [
          "js/main.js",
          "js/ui/render/renderInvalidation.js"
        ],
        [
          "js/main.js",
          "js/ui/render/renderStudents.js"
        ],
        [
          "js/main.js",
          "js/ui/render.js"
        ]
      ]
    },
    {
      "token": "a9r18-exam-fee-context-r2-main-6a784338253b",
      "edges": [
        [
          "index.html",
          "js/main.js"
        ]
      ]
    }
  ],
  "testOnly": true
});
export const exactAncestorSHA256 = "b6361daf69e6c0bb89c62c36dbefb048f38bdcdafe12d17e429b997f74601812";
