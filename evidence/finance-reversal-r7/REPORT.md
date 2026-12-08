# A9R18 R15.1 — Finance Reversal R7 Report

Build: `a9r18-r15-1-finance-reversal-r7-20261208`

## Root cause 1 — Mixed payment + exam fee

`stageExamReceipt()` gọi `encodeFinancialDocument(rawPayload)` và sau đó ghi payload đã encode qua DocumentReference vẫn gắn `examFinancialDocument` converter. Converter gọi encode lần hai. Payload typed-v2 đã có `paymentPartsR14/examDisplayR14` nên lần encode thứ hai bị từ chối với `Giao dịch có thành phần tài chính chưa xác định`.

Fix: ghi payload đã encode qua `ref.withConverter(null)`. Encoder chạy đúng một lần; claim Thi đai vẫn được ghi trong cùng batch.

## Root cause 2 — Tuition delete still used batchGet

R6 đã bỏ client transaction khỏi Thu, nhưng `deleteTuitionReceiptAtomic()` vẫn dùng `runTransaction` và `transaction.get(receipt/profile)`. Firestore SDK dùng endpoint `documents:batchGet`, nên khi backend throttle, Xóa thất bại 429/Quota exceeded trước khi rollback nợ.

Fix: caller đọc exact profile/receipt evidence bằng bounded query, tính rollback, rồi commit một `writeBatch` gồm receipt delete + tuition claim delete + profile rollback + immutable delete audit. Rules dùng audit companion + get/getAfter làm CAS tại server.

## Root cause 3 — Exam cancellation Rules rejected compatible stored state

Checkpoint cũ không phải schema v2 không thể được Admin/Owner nâng lên trong normal cancellation path; một số receipt lịch sử cũng không đạt strict typed-v2 gate dù có exam amount/revision/claim xác định.

Fix: normal cancellation có thể advance legacy/v1 checkpoint lên v2 khi và chỉ khi cùng batch có cancellation audit hợp lệ. Receipt eligibility hỗ trợ typed-v2, typed-v1 và legacy exam receipt có dữ liệu xác định, vẫn giữ exact profile/quý/revision/amount + active claim + audit + checkpoint CAS.

## Verification

- Finance reversal R7: PASS 8.
- Batch authority regression: PASS 7.
- UI/429 regression: PASS 7.
- Cancel/reopen: PASS 4.
- Rules static cancellation contract: PASS.
- Root/public parity: PASS 147/147.
- Module graph: 139 paired JS, 140 graph files, 280 edges, 0 duplicate module URL.
- Syntax: PASS 1148/1148 JS/MJS.

## Hashes

- app.js: `8275ce7e89fa261f0b9fcf141fb87f1f466c4a9a7cb38aa6236e0818f7ee4ca4`
- finance.service.js: `b227e1fe1f4a5c7186ce7316110d41d2a8eac332457b80c97e2e709ffce18e7e`
- tuitionCommandBoundary.js: `9865fca8c10f93cf5da27ac5839e004283d1da4709e637343c54b6dbf44a9cf3`
- firestore.rules: `4aac5a3e017a363de02940bb0a084c6111e3b043809be9482985ee6746e1c65a`
- firestore.indexes.json: `72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2`

## Release gate

Rules Emulator: NOT_RUN. Hosted write smoke: NOT_RUN. Release remains TEST_ONLY/HOLD.
