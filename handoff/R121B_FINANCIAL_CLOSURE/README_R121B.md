# R12.1-B — Authenticated Financial Closure (Windows)

Đây là runner **test-only, fail-closed** cho Gate B. Runner không deploy và chỉ chấp nhận project `demo-a9r18-r121`.

## Điều kiện
- Dùng đúng workspace R12.1-A đã recovery trên Windows.
- `production-source/node_modules` phải còn nguyên từ `npm ci` đã nghiệm thu.
- Firestore Emulator JAR `cloud-firestore-emulator-v1.21.0.jar` phải có trong `%USERPROFILE%\.cache\firebase\emulators\`.
- Port 8180, 9099, 4173 phải trống. Runner **không kill process lạ**.

## Chạy
Mở PowerShell tại thư mục chứa `production-source`, rồi:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\production-source\handoff\R121B_FINANCIAL_CLOSURE\Run-R121B-Financial-Closure.ps1
```

Hoặc chỉ định source:

```powershell
.\Run-R121B-Financial-Closure.ps1 -SourceRoot "D:\A9R18\R12_BLOCKER_CLOSURE\production-source"
```

## Runner thực hiện
1. Xác minh hash runtime R11/R12.1 và Rules; không cho source drift.
2. Xác minh exact dependencies: firebase 12.15.0, rules-unit-testing 5.0.0, firebase-tools 15.22.3, Playwright 1.62.1.
3. Xác minh Java, Chromium và Emulator JAR.
4. Kiểm tra ownership các port; không tự kill process.
5. Khởi động Auth + Firestore Emulator bằng `firebase emulators:exec` trên project demo.
6. Seed dữ liệu tổng hợp qua Rules-disabled fixture context.
7. Chạy browser Firebase Web 10.7.1 vendored qua actual `window.deleteTx`, `window.quickPay`, `confirmExamCancellationDirect`, `window.quickCollectExam`, `window.processCombo`.
8. Chạy Rules negative controls, access-budget evidence và critical regression.
9. Chặn mọi HTTP/WebSocket ngoài localhost trong browser test.
10. Xuất `production-source/evidence/R121B/**` và `R121B_WINDOWS_FINANCIAL_EVIDENCE.zip`.

## Kết quả cuối
Runner chỉ kết thúc bằng một trong:
- `R12.1-B FINANCIAL CLOSURE: PASS`
- `R12.1-B FINANCIAL CLOSURE: FAIL`
- `R12.1-B FINANCIAL CLOSURE: BLOCKED`

Nếu PASS, gửi lại `R121B_WINDOWS_FINANCIAL_EVIDENCE.zip` để tiếp tục R12.1-C/D. Không deploy production.
