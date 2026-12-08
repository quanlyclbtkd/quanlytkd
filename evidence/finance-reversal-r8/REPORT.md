# Finance Reversal R8 — Technical Report

## Scope
Fix hosted failures after R7 for tuition deletion and exam-fee cancellation without weakening duplicate-payment protection or deleting financial history.

## Proven source defects fixed
- Legacy exam receipt identity/revision was not projected consistently into cancellation UI/service.
- Legacy receipt claim state could be `history`, `payment`, or absent; R7 selected `absent` too early for legacy receipts.
- Active legacy exam receipts identified by exact profile document name were not always assigned a canonical `profileId` in the quarter ledger.
- Paginated Finance renderer did not hide a receipt after cancellation ACK/marker.
- Direct finance-tab cancellation re-enabled/mutated button state through an undeclared completion variable; R8 uses an explicit completion state.
- Rules compatibility for legacy Q4/2026 receipts without `examPeriod` was incomplete. R8 adds a narrowly scoped compatibility bridge; new receipts remain structured.
- Direct-payment-v1 cancellation still requires an existing active claim. Legacy/historical receipts may cancel with a matching claim deletion or with Rules-proven claim absence.
- Tuition delete audit v2 is the CAS companion for both new pure tuition receipts and legacy pure tuition receipts.

## Results
See `r8-core.json`, `cancellation-batch.json`, `tuition-delete-reversal.json`, `exam-cancel-reopen.json`, `rules-static.json`, `root-public-parity.json`, `module-graph.json`, and `syntax.log`.

## Limitations
Firestore Rules Emulator was not executed. The pinned dependency tree could not be restored offline and a network install did not complete in the execution window. No hosted production writes were performed. `PRODUCTION_RELEASE=HOLD`.
