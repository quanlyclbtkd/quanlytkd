# A9R18 R15.1 — DELETE / CANCELLATION REVERSAL REPORT

## Kết luận nguyên nhân

### Xóa học phí không trả lại tháng nợ
Luồng cũ xóa document giao dịch trước, sau đó mới gọi evidence toàn tháng để tính lại `paidUntil/paidMonths`. Khi evidence không đủ, receipt đã bị xóa nhưng profile vẫn giữ trạng thái đã đóng. `studentsRenderer` dùng `paidUntil` làm boundary thanh toán liên tục nên Báo nợ tiếp tục ẩn võ sinh. Đây là lỗi transaction ownership, không phải lỗi render.

### Hủy Thi đai không “trả lại giao dịch”
Contract cũ giữ participant claim sau Hủy và gắn cancellation marker lên claim. `resolveExamPaymentForWrite`, `examCollectionAvailableForProfile`, roster và ledger đều xem lịch sử Hủy như một khóa không được Thu lại. Vì vậy nút Hủy/Thu lại không khớp nghiệp vụ mong muốn.

### Module identity
`examCollectionAuthority.js` từng được import bằng hai query-version khác nhau từ `finance.service.js` và các service chuẩn bị/chứng nhận quý. Candidate chuẩn hóa về một effective URL để tránh hai instance module cùng tồn tại trong một phiên.

## Thay đổi

### Tuition delete
- Đọc server profile + bounded receipt evidence của đúng võ sinh **trước** khi mutation.
- `deleteTuitionReceiptAtomic()` transaction đọc lại exact receipt + profile, kiểm state/revision, xóa receipt và cập nhật `paidUntil/paidMonths` cùng commit.
- Nếu rollback profile không thể xác minh, transaction không xóa receipt.
- Sau ACK cập nhật local profile và invalidate `tx.txList`, `students.debtList`, `students.activeList`, dashboard projection.

### Exam cancellation
- Phiếu gốc giữ cancellation marker + audit/checkpoint.
- Active claim `examObligations/{period}/participants/{profileId}` bị **delete** trong cùng transaction.
- Cancelled history không còn khóa Thu lại; nếu không có active claim/receipt thì direct authority là `VERIFIED_UNPAID`.
- Roster hiển thị `Chưa đóng phí (đã hủy phiếu cũ)`; Thu lại tạo active claim mới.
- UI Hủy dùng concrete active receipt làm pointer; server transaction là write authority.
- Sau ACK giữ nút Hủy cũ disabled tới khi quarter view re-render để tránh double click trên stale row.

## Kết quả kiểm thử cuối
- Syntax: PASS 322 items.
- Root/public parity: PASS 147/147.
- Module URL identity: PASS, 139 canonical JS, 280 reachable edges, 0 duplicate physical-module URL.
- Tuition delete reversal: PASS 3/3.
- Exam cancellation reopen: PASS 4/4.
- Cancellation direct mock: PASS 21/21.
- Cancellation contracts: PASS 9/9.
- Exam direct UI authority: PASS 5/5.
- Rules cancellation static contract: PASS 6/6.
- Transaction recovery regression: PASS 7/7.
- Quarter coverage regression: PASS 38/38.
- Debt actions sync: PASS 17/17.
- Tuition Debt Source of Truth V4C: PASS.

## Known non-candidate blocker
`tools/r151-pay/tuition-evidence.mjs` vẫn đỏ ở ca `legacy-paid-full` (`UNKNOWN !== PAID`) trên cả baseline transaction-recovery trước bản sửa và candidate mới. Đây là harness/contract cũ đã đỏ sẵn, không được dùng để quy lỗi cho delete-reversal candidate.

## Chưa chạy
- Firestore Rules Emulator: BLOCKED do Firebase dependencies/JAR không khả dụng trong môi trường hiện tại.
- Hosted website smoke: NOT_RUN; không có deploy production/staging trong phase này.

## Release
`TEST_ONLY`, `RELEASE_AUTHORIZED=false`, `PRODUCTION_RELEASE=HOLD`.
