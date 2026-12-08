# FINANCE INTEGRITY R9 — TEST REPORT

Build: `a9r18-r15-1-finance-integrity-r9-20261208`
Baseline: R8 Finance Reversal.

## Proven defects

### FI-R9-01 — normalized-vs-raw CAS mismatch
R8 sent canonical `expectedPaidUntil/expectedPaidMonths` to Rules, while Rules compared them to raw profile fields. Legacy formats could therefore fail authorization on one athlete and succeed on another.

**Fix:** `tuition-delete-audit-v3` carries raw-before fields plus canonical-after fields. Rules compare raw-to-raw, then enforce canonical post-state.

### FI-R9-02 — tuition delete gate depended on exact label
R8 required CAS reversal only when `type == "Học phí"`. A tuition-only historical receipt with a legacy/bundle label could use generic delete and leave profile debt state unchanged.

**Fix:** `pureTuitionReceiptR18()` classifies tuition-only by financial shape and month evidence. Typed receipts containing Inventory/Other are excluded.

### FI-R9-03 — stale future paidMonths hid debt
`tuitionDebtCanonical.js` declared `trustFuturePaidMonths` but ignored it. A profile with `paidUntil=2026-11` and stale `paidMonths=[2026-12]` remained hidden from December debt.

**Fix:** future paidMonths beyond paidUntil are ignored by default. Explicit trust remains opt-in only.

### FI-R9-04 — orphan tuition claim risk
A claimed receipt could be deleted while a deterministic month claim survived, preventing recollection.

**Fix:** Rules require all claims represented by the deleted claimed receipt to be gone after the same atomic commit.

## Test matrix

- `tools/r151-r9/finance-integrity-r9.mjs`: 12/12 PASS.
- `tools/r151-r9/delete-raw-cas.mjs`: PASS.
- `tools/r151-reversal/tuition-delete-reversal.mjs`: 4/4 PASS.
- `tools/r151-reversal/exam-cancel-reopen.mjs`: 4/4 PASS.
- `tools/r151-r8/cancellation-batch.mjs`: 3/3 PASS.
- `tools/check-debt-actions-sync.mjs`: 17/17 PASS.
- `tools/check-tuition-debt-source-of-truth-v4c.mjs`: PASS.
- `tools/check-syntax.mjs`: 322/322 PASS.
- `tools/check-root-public-parity.mjs`: 147/147 PASS.
- Current import graph: PASS, 118 JS, 270 edges, zero conflicting cache-token targets.
- Rules static: braces balanced, no adjacent duplicate return, delete/cancellation contract PASS.

## Known obsolete tests
Some older R6/R7/R8 gates pin prior audit schemas, build tags or transaction-based contracts and fail on both the old baseline/current architecture. They are not used as R9 acceptance gates.

## Unverified gates
- Firestore Rules Emulator: BLOCKED (pinned Firebase tooling unavailable offline; network install did not complete).
- Hosted real-write smoke: NOT RUN.

Therefore this package remains `TEST_ONLY` and `PRODUCTION_RELEASE=HOLD`.
