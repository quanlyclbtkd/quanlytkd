# R12.1-C/D Windows Closure

Mục tiêu: chạy Regression Closure + Auth Session Closure bằng browser thật trên Auth/Firestore Emulator, không deploy production.

## Authority
- Frozen package SHA-256: `0d276dfdc7ed76db8eacc6808a2883a64dd10857d8e3eb8a55ce4c04768318eb`
- `firestore.rules` SHA-256: `8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd`
- R12.1-A = PASS
- R12.1-B = PASS
- Project test duy nhất: `demo-a9r18-r121cd`
- Firestore: `127.0.0.1:8180`
- Auth: `127.0.0.1:9099`
- Static browser server: `127.0.0.1:4173`

## Chạy
Giải nén FULL package vào `D:\A9R18_R151_R121CD_WORK` sao cho source nằm tại:
`D:\A9R18_R151_R121CD_WORK\production-source`.

Mở PowerShell và chạy một lệnh:

```powershell
powershell -ExecutionPolicy Bypass -File "D:\A9R18_R151_R121CD_WORK\production-source\handoff\R121CD_CLOSURE\Run-R121CD-Closure.ps1"
```

Runner **không chạy npm install**. Nếu workspace mới chưa có `node_modules`, runner chỉ tạo junction tạm đến dependency tree đã được R12.1-A recovery tại:
`D:\A9R18_R151_R121_FULL_PARTIAL_BLOCKED_TEST_ONLY\production-source\node_modules`, sau khi xác minh cùng `package-lock.json`. Junction được xóa khi runner kết thúc.

Có thể truyền đường dẫn dependency recovery khác bằng `-RecoveredDependencySource` nếu workspace R12.1-A nằm nơi khác.

## Runner tự kiểm tra
- frozen source hashes + canonical R121B PASS evidence;
- exact dependency versions: Firebase 12.15.0, Rules Unit Testing 5.0.0, firebase-tools 15.22.3, Playwright 1.62.1;
- Firestore Emulator JAR v1.21.0;
- Java + Chromium;
- port ownership; không kill process lạ;
- zero production/external browser requests.

Sau đó chạy tự động:
1. 38/38 critical structured regression;
2. financial actual-command browser regression trên frozen B Rules;
3. full-app Debt/Dashboard/Exam/Inventory browser regression;
4. toàn bộ Auth Session matrix Admin/Coach/SuperAdmin;
5. same-UID, account/club/role/branch transitions;
6. logout/bootstrap race, offline recovery, token refresh, stale callback, multi-tab;
7. listener lifecycle + auth read attribution;
8. 38/38 regression lần cuối;
9. ownership delta + root/public parity + production isolation.

## Output
Runner tạo ở package root:
- `R121CD_WINDOWS_CLOSURE_EVIDENCE.zip`
- `R121CD_WINDOWS_CLOSURE_EVIDENCE.zip.sha256`
- `R121CD_RELEASE_STATUS.json`
- `R121CD_BASELINE_STATUS.txt`

Chỉ khi C và D đều PASS mới có:
`NEXT_PHASE=R12.1-E PERFORMANCE BASELINE`.

Không có `firebase deploy`, không ghi Firebase production, không dùng dữ liệu võ sinh thật.
