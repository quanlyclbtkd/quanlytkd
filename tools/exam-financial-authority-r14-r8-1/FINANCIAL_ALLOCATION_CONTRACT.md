# Phân bổ tài chính R14 R8.1

| Trường | Cách dùng |
| --- | --- |
| `date` | Ngày ghi nhận dạng `YYYY-MM-DD`. Dùng làm tháng mặc định cho phiếu lịch sử thiếu tháng ghi sổ. |
| `txMonth` | Tháng ghi sổ. Ưu tiên cho các khoản thu, chi theo tháng ghi nhận. |
| `paymentMonth` | Tháng hưởng học phí khi thiếu danh sách `packageMonths` và khoản học phí thiếu tháng riêng. |
| `month` | Tháng riêng của cấu phần. Trường cùng tên của phiếu cũ có thể dùng làm tháng ghi nhận khi thiếu `txMonth`. |
| `packageMonths` | Danh sách các tháng học phí xác định số tháng chia đều. Tổng quan Excel tiếp tục làm tròn phần học phí một lần theo kỳ báo cáo. |
| `accountingMonths` | Chỉ mục tìm phiếu từ các tháng liên quan. Phiếu có thể được đọc cho nhiều tháng và chỉ góp tiền vào tháng do bộ phân bổ xác định. |
| `examPeriod` | Quý thẩm quyền của nghĩa vụ Thi đai. Sổ Thi đai dùng quý này. |

Phiếu số tiền đơn và phiếu chứa nhiều cấu phần dùng `accountingComponents` cùng `getFinancialComponentAmountForMonth`. Học phí dùng gói, tháng riêng của khoản, rồi `paymentMonth` và tháng ghi nhận. Các khoản thông thường kế thừa tháng ghi nhận khi thiếu tháng riêng. Bảng tiền mặt SuperAdmin duy trì phạm vi tháng ghi sổ của mình.

Phiếu có `txMonth`, `paymentMonth`, `month` hoặc `date` đã điền nhưng sai lịch phải đối soát, kể cả khi cấu phần có thể kế thừa một trường khác. Các trường lịch sử tùy chọn được để trống vẫn có thể kế thừa từ căn cứ hợp lệ. Cờ `financialIntegrityR14` giữ mã phiếu vật lý, số tiền, giá trị lịch gốc và cấu phần gốc. Các tổng cần chứng cứ đầy đủ giữ trạng thái đối soát.

Ca chuẩn có ngày và tháng ghi sổ 12/2026, tháng học phí 11/2026, số tiền 50.000 ₫. Phân bổ học phí và thu theo cơ sở cùng ghi nhận tháng 11 và tháng 12 lần lượt 50.000 ₫ và 0 ₫. Tiền mặt trên cache theo tháng ghi sổ vẫn ghi vào tháng 12. Phạm vi truy vấn và chủ sở hữu cache giữ nguyên. Việc tìm thấy một phiếu lịch sử vẫn phụ thuộc vào nguồn và chỉ mục đã có.
