# FINANCE INTEGRITY R10 — REPORT

## Root cause

R9 `validTuitionDeleteAuditR18()` performed receipt/profile CAS and per-month claim lookups. The same heavy validator was then invoked again from the receipt-delete rule, while every claim-delete rule also read audit/receipt state. For multi-month receipts this consumes the Firestore Rules document-access budget and can surface as `permission-denied`, even for a valid Admin.

R9 also coerced legacy raw CAS values (`paidUntil`, `paidMonths`) before writing the audit. A profile whose stored representation did not match the coerced type could be rejected while another student succeeded.

## Fix

- Audit schema: `tuition-delete-audit-v4`.
- Exact raw values and field-presence booleans are retained.
- Heavy CAS validator is evaluated only by the audit create write.
- Receipt delete and tuitionClaim deletes reference the validated audit instead of re-running the validator.
- Runtime continues to delete receipt, month claims, rollback profile, and create audit in one write batch.

## Static access-call budget

Source-level document-access calls in the R9/R10 delete helpers:

| Receipt months | R9 | R10 |
|---:|---:|---:|
| 2 | 17 | 7 |
| 12 | 57 | 17 |

These counts exclude auth-helper calls and do not assume Firestore caching. They explain why R9 was fragile near the platform's per-batch access limits.

## Tests

- R10 raw CAS v4: PASS
- R10 integrity contract: PASS
- Tuition delete reversal: PASS
- Exam cancel/reopen: PASS
- Cancellation batch regression: PASS
- Transaction recovery: PASS
- Debt actions sync: PASS
- Debt source of truth: PASS
- Scale/write safety: PASS
- Syntax: 322/322 PASS
- Root/public parity: 147/147 PASS

Two historical tests expecting the pre-R6 client transaction guard remain RED on both R9 baseline and R10; they are not R10 regressions.

## Limits

Rules Emulator: not run because the pinned Firebase tooling/dependencies are unavailable in this environment. Hosted production write: not run.
