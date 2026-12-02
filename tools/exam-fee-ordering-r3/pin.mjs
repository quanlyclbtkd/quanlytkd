export const examFeeOrderingCheckpoint = Object.freeze({
  "id": "V11R6_A9R18_EXAM_FEE_ORDERING_R3",
  "manifest": "tools/v11r2/manifests/V11R6_A9R18_EXAM_FEE_ORDERING_R3.json",
  "manifestSHA256": "c642a41fb1af8ae9abf08e6c2b1ca774b7fde9fb6cadbae605a676ec59adb946",
  "runtimeSHA256": "57d8acf80a95dc0a7fa2c0976c9aa7ec4be7a0926d983e46d608973df8712589",
  "inputZIP_SHA256": "299a67b4f1a7e9c1c62b65ae25f50a9697551a6182d69f402752ffee9e9ef1fb",
  "appSHA256": "478bdc721c0fc929a5d99d5f2f78c25bbac323babaf54c8d40df5404faf55cc1",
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
          "js/modules/inventory.js"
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
      "token": "a9r18-exam-fee-ordering-r3-app-478bdc721c0f",
      "edges": [
        [
          "index.html",
          "app.js"
        ],
        [
          "js/main.js",
          "app.js"
        ]
      ]
    },
    {
      "token": "a9r18-exam-fee-ordering-r3-main-81503797d528",
      "edges": [
        [
          "index.html",
          "js/main.js"
        ]
      ]
    },
    {
      "token": "a9r18-exam-fee-ordering-r3-finance-f61accbc6d33",
      "edges": [
        [
          "js/main.js",
          "js/modules/finance.js"
        ]
      ]
    }
  ],
  "testOnly": true
});
export const runtimeDeltaSHA256 = "5b5ca71f8cba9ec683c31e9288e582cf4fefb516eb9358062116d31c09cfc3ea";
export const cacheDeltaSHA256 = "a05ff6bacfc4f08df9ce3acb834afcd71227ec12b31e67e4bbd6981dd1eb1a9d";
