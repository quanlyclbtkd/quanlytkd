# A9R18 R15.1 — FINANCE CONTEXT + CANCEL UI R4

Build: `a9r18-r15-1-finance-context-cancel-ui-r4-20261208`
Status: TEST_ONLY / PRODUCTION_RELEASE=HOLD

## Root causes fixed

1. `FINANCE_EVIDENCE_CONTEXT_STALE` false positive when verified auth generation changes during same UID/club/role revalidation. Financial write context now follows the stable verified principal (UID + club + role).
2. Tuition profile alias mismatch: local cache may use `memberId`, while the server profile snapshot is read from `profiles/{studentName}` and gets document id=`studentName`. These aliases are now accepted as the same athlete instead of being reported as context stale.
3. Thi đai paid-receipt panel is hidden as requested.
4. Exam cancellation action is exposed in Finance/Học phí transaction rows for Admin/Owner and no longer hidden in Thi đai only because `paymentRevision` is absent from presentation data. The cancellation transaction still validates the exact receipt and active claim on the server.
5. Finance-tab cancellation targets the receipt's own exam period rather than the currently selected Thi đai quarter.

## Non-root-cause warning

The `html2canvas` Canvas2D `willReadFrequently` message is a browser performance warning during image export. It is not the cause of tuition write rejection and no third-party minified library was weakened to suppress it.

## Tests run

- finance context/UI R4 contracts: 9/9 PASS
- transaction recovery: 7/7 PASS
- exam direct UI: 5/5 PASS
- direct cancellation transaction mock: 21+ scenarios PASS
- exam cancellation reopen lifecycle: 4/4 PASS
- delete/read-storm closure: 6/6 PASS
- quarter coverage regression: PASS including interactive no-aggregation and strict-report count lane
- tuition delete reversal: 4/4 PASS
- cancellation Rules static contract: 6/6 PASS
- root/public parity: PASS 147/147 before final packaging; repeated after packaging.

## Known limits

Firestore Rules Emulator and a hosted write smoke test are not claimed as PASS in this environment. Production deployment is not authorized by this package.
