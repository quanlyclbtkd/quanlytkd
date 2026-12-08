# A9R18 R15.1 — Transaction Retry + Cancel UI R5

Build: `a9r18-r15-1-transaction-retry-cancel-r5-20261208`

## Root causes

### Thu học phí / Thu gộp
R4 dùng Firestore transaction guard đúng về tính nguyên tử nhưng để SDK retry tự động: `commitAtomicWritePlan` đặt `maxAttempts: 3`; multi-item đi qua `InventoryService._runStockTransaction` dùng mặc định SDK (nhiều retry). Khi Firestore trả 429 ở `transaction.get(profile)`, cùng một thao tác tạo thêm nhiều `batchGet`, khuếch đại throttle.

R5 đặt `maxAttempts: 1` ở ba owner: Finance payment transaction, Inventory atomic envelope, Exam cancellation transaction. Single-flight ở TuitionCommandBoundary và `processMultiItem.__atomicInFlight` vẫn giữ nguyên; chống thu trùng vẫn nằm trong transaction guard.

### Nút Hủy trong Học phí
Renderer thực tế `js/ui/render/computation/financeRenderer.js` thay action của mọi `hasExamPayment(tx)` bằng nút `Thi đai`, nên thay đổi Hủy trong legacy `app.js` không xuất hiện. R5 sửa chính renderer: phiếu active có exam render `🗑 Hủy` gọi `cancelExamReceiptFromFinance(receiptId, profileId, period, button)`.

### Nút Hủy Thi đai
Eligibility presentation dùng `paymentRevision` trong khi receipt lưu `examWriteRevision`. R5 chấp nhận `examWriteRevision || paymentRevision`; transaction authority vẫn kiểm `examWriteRevision`, claim, amount, profile, period trên server.

### Paid receipts section
`examQuarterPaidSection` vẫn tồn tại để code nội bộ không gãy nhưng bị `hidden` + `display:none!important`.

## Verification
- R5 contract: 7/7 PASS.
- Context/UI R3: 9/9 PASS.
- Transaction recovery: 7/7 PASS.
- Cancellation reopen: 4/4 PASS.
- Delete/readstorm closure: 6/6 PASS.
- Direct cancellation mock: 21/21 PASS.
- Quarter coverage: PASS; maxInFlight=1.
- Root/public parity: 147/147 PASS.
- Runtime JS/MJS syntax set: 279/279 PASS.

Two legacy harnesses (`tuition-evidence` legacy-paid-full and old receipt-cancel eligibility expecting whole-quarter collection block) were already RED on R4 and remain outside the R5 delta; they encode contracts superseded by the direct per-profile authority introduced before R5.

## Limitations
No Firestore Rules Emulator or hosted write smoke was executed here. If the first server transaction request itself still returns HTTP 429, that is backend/project throttling after client retry amplification has been removed; R5 intentionally does not bypass server transaction authority.
