/** Modern cancellation regression — receipt-specific marker + claim release authority. */
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>existsSync(resolve(root,p))?readFileSync(resolve(root,p),'utf8'):'';
const app=read('app.js'), service=read('js/services/finance.service.js'), tx=read('js/services/examCancellationTransaction.js'), roster=read('js/ui/examRoster.js'), listeners=read('js/listeners/exam.listeners.js');
let fail=0; const check=(label,ok,hint='')=>{console.log(`${ok?'\x1b[32m✅ PASS\x1b[0m':'\x1b[31m❌ FAIL\x1b[0m'}  ${label}`); if(!ok){if(hint)console.log('       💡 '+hint);fail++;}};
console.log('\n🔍 Exam cancellation receipt-specific authority regression\n');
check('app.js exposes cancelExamPayment bridge',app.includes('window.cancelExamPayment = async function'));
check('Exam cancellation UI delegates through canonical bridge/view',app.includes('window.ExamCancellationView')&&app.includes('ExamCancellationView.confirm')&&roster.includes('ExamCancellationView?.renderAction')&&listeners.includes('window.cancelExamPayment(receiptId, profileId, button)'));
const start=service.indexOf('async cancelExamPayment('), end=service.indexOf('\n    /**',start); const block=service.slice(start,end>start?end:start+9000);
check('FinanceService cancellation uses receipt-specific commit owner',block.includes('commitExamCancellation')&&block.includes('receiptId')&&block.includes('profileId')&&block.includes('period')&&!block.includes('this.deleteTransaction('),'Do not restore hard-delete cancellation.');
check('Cancellation is atomic marker + claim/audit/checkpoint update',tx.includes('batch.update(receipt, { [field]: marker })')&&tx.includes('batch.delete(claim)')&&tx.includes('batch.set(audit, marker)')&&tx.includes('batch.set(checkpoint')&&tx.includes('await batch.commit()'),'Keep receipt; release participant claim atomically.');
check('Mixed/pure receipts share one cancellation marker path without deleting original receipt',tx.includes('Không xóa phiếu gốc')&&!tx.includes('deleteDoc(')&&service.includes('examAmount')&&service.includes("localTx.type === 'Lệ phí thi'"));
check('Successful cancellation invalidates RAM views and auto-refreshes Exam evidence',block.includes("requestExamQuarterRefresh?.('exam-cancellation-ack'")&&block.includes("invalidateList?.('tx.txList', 'exam-cancellation-ack')")&&block.includes("invalidateDashboard?.('exam-cancellation-ack')"));
check('Cancellation remains fail-closed on role/context/reason and has debug helper',service.includes("!['admin','owner'].includes")&&block.includes('validExamCancellationReason')&&block.includes('assertCurrent')&&app.includes('window.debugExamCancelState'));
console.log(''); if(fail){console.log(`\x1b[31m❌ ${fail} check(s) failed\x1b[0m\n`);process.exit(1);} console.log('\x1b[32m✅ All checks passed (7/7)\x1b[0m\n');
