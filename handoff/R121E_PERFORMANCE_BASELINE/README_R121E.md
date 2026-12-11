# R12.1-E — Performance Baseline

This package is **test-only measurement tooling** for the frozen R12.1-A/B/C/D PASS baseline.

It does not modify application runtime behavior or Firestore Rules.

## Scope

- Local Auth + Firestore Emulator only.
- Synthetic scale clubs: 100, 500, 1000, 1500 profiles.
- Mobile viewports: 320, 360, 390, 430 px.
- Cold startup measurements across scales.
- Warm/restored session measurements on the 1500-profile club.
- Coach startup measurements.
- First-open and revisit measurements for Học phí, Báo nợ, Danh sách, Thi đai, Kho, Dashboard.
- Observed SDK calls/document deliveries and listener lifecycle.
- Static footprint and existing performance/static gates.
- Zero external/production requests.

## Important terminology

`observedSnapshotDocs`, `docsReturnedByGetDocs`, and app `readScale` metrics are local measurement signals. They are **not production billable Firestore read counts**.

R12.1-E is a baseline capture phase. It applies no performance optimization and no arbitrary timing threshold. Timing results are reported with median/P90/P95 so optimization decisions can be made from evidence.

## Expected final output

```text
R12.1-E PERFORMANCE BASELINE: PASS
MEASUREMENT_SCOPE=LOCAL_EMULATOR_SYNTHETIC
OPTIMIZATION_APPLIED=FALSE
NEXT_PHASE=R12.1-E REVIEW / OPTIMIZATION DECISION
```

Production deployment remains unauthorized.
