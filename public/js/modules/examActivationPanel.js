import { examPeriodLabel, quarterFromMonth } from '../core/examPeriod.js?v=a9r18-exam-activation-r10-20261202';
import { getLocalToday } from '../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h';
import { createExamActivation } from '../services/examQuarterActivation.js?v=a9r18-exam-activation-r10-20261202';

const issueLabels = {
    AMBIGUOUS_PARTICIPANT: 'Chưa xác định được hồ sơ',
    ORPHAN_PROFILE: 'Mã võ sinh thiếu hồ sơ tương ứng',
    AMBIGUOUS_PERIOD: 'Chưa xác định được quý',
    UNSUPPORTED_FORMAT: 'Cấu trúc hoặc số tiền của phiếu cần đối chiếu',
    DUPLICATE_PAYMENT: 'Có nhiều phiếu cho cùng hồ sơ và quý',
    CANCELLED: 'Phiếu đã hủy cần xác minh',
};

export function openExamActivationPanel(clubId, clubName) {
    const auth = window.__verifiedAuthContextState;
    const { db, auth: firebaseAuth } = window.getAppContext?.('exam-activation') || {};
    const uid = auth?.uid, generation = auth?.generation;
    const current = () => auth === window.__verifiedAuthContextState && auth?.ready === true && auth.uid === uid
        && auth.generation === generation && auth.role === 'super_admin' && window.userRole === 'super_admin'
        && !!uid && firebaseAuth?.currentUser?.uid === uid;
    if (!db || !current() || document.getElementById('saExamActivationDialog')?.open) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'saExamActivationDialog';
    dialog.className = 'rounded-xl bg-white p-5 shadow-lg';
    dialog.style.cssText = 'width:min(calc(100% - 24px),32rem);max-height:85vh;margin:auto;color:#0f172a';
    dialog.setAttribute('aria-labelledby', 'saExamActivationHeading');
    dialog.innerHTML = `
        <h2 id="saExamActivationHeading" class="text-lg font-bold">Mở thu lệ phí thi</h2>
        <p id="saExamActivationClub" class="mb-3 text-sm"></p>
        <div class="flex gap-2 items-end mb-3">
            <label class="flex-1">
                <span class="block text-sm font-bold">Quý</span>
                <select id="saExamActivationQuarter" class="w-full border rounded-lg p-2">
                    <option value="1">Quý 1</option><option value="2">Quý 2</option>
                    <option value="3">Quý 3</option><option value="4">Quý 4</option>
                </select>
            </label>
            <label class="flex-1">
                <span class="block text-sm font-bold">Năm</span>
                <input id="saExamActivationYear" type="number" min="1" max="9999" step="1" class="w-full border rounded-lg p-2">
            </label>
        </div>
        <p id="saExamActivationStatus" class="text-sm mb-3" role="status" aria-live="polite"></p>
        <ol id="saExamActivationIssues" class="text-sm mb-3" style="max-height:10rem;overflow:auto;overflow-wrap:anywhere" hidden></ol>
        <p id="saExamActivationPause" class="text-sm mb-3" hidden>Sổ thu của CLB tạm dừng trong lúc liên kết các phiếu cũ.</p>
        <div class="flex flex-wrap gap-2">
            <button id="saExamActivationReview" type="button" class="btn-primary bg-blue-700 text-white px-4 py-2">Kiểm tra dữ liệu</button>
            <button id="saExamActivationConfirm" type="button" class="rounded-lg bg-green-700 text-white font-bold px-4 py-2" hidden>Mở thu quý này</button>
            <button id="saExamActivationClose" type="button" class="border rounded-lg px-4 py-2">Đóng</button>
        </div>`;
    document.body.appendChild(dialog);
    const find = id => dialog.querySelector('#saExamActivation' + id);
    const quarter = find('Quarter'), year = find('Year');
    const status = find('Status'), issues = find('Issues'), pause = find('Pause');
    const review = find('Review'), confirm = find('Confirm'), close = find('Close');
    const today = quarterFromMonth(getLocalToday().slice(0, 7));
    quarter.value = String(today.quarter);
    year.value = String(today.year);
    find('Club').textContent = clubName + ' · ' + clubId;
    let plan = null;
    let busy = false;

    const setStatus = message => { if (current() && dialog.open) status.textContent = message; };
    const activation = createExamActivation({ db, clubId, scope: { uid }, sdk: window._fb_init, current, onProgress: setStatus });
    function resetReview() {
        plan = null;
        confirm.hidden = true;
        pause.hidden = true;
        issues.hidden = true;
        issues.replaceChildren();
        status.textContent = '';
    }
    function render(result) {
        plan = result;
        const label = examPeriodLabel(result.period);
        if (result.state === 'OPEN') {
            setStatus(label + ' đã mở thu lệ phí. Admin có thể thu trong Thi đai và Thu gộp.');
            return;
        }
        const detail = result.detail;
        setStatus(label + ' · ' + detail.obligations.length + ' võ sinh đã nộp · ' + detail.issues.length + ' phiếu cần đối soát.');
        if (result.state === 'RECOVERY_REQUIRED') {
            setStatus(label + ' có dữ liệu thay đổi sau lần đối soát gián đoạn. Kết thúc lượt cũ rồi kiểm tra dữ liệu lại.');
            confirm.hidden = false;
            confirm.textContent = 'Kết thúc lượt cũ';
        } else if (result.state === 'REVIEWED') {
            confirm.hidden = false;
            pause.hidden = false;
            confirm.textContent = result.resume ? 'Tiếp tục mở thu' : 'Mở thu quý này';
        }
        issues.hidden = !detail.issues.length;
        for (const issue of detail.issues) {
            const item = document.createElement('li');
            item.textContent = issue.docId + ' · ' + (issueLabels[issue.status] || 'Cần kiểm tra phiếu') + ' (' + issue.reason + ')';
            issues.appendChild(item);
        }
    }
    async function run(action) {
        if (busy || !current()) return;
        busy = true;
        for (const el of [quarter, year, review, confirm, close]) el.disabled = true;
        try {
            await action();
        } catch (error) {
            confirm.hidden = true;
            pause.hidden = true;
            const message = String(error?.code || '').startsWith('exam/') ? error.message
                : 'Chưa hoàn tất. Kiểm tra kết nối Firebase rồi bấm Kiểm tra dữ liệu.';
            setStatus(message);
            console.warn('[exam-activation]', error?.code || 'unexpected', error);
        } finally {
            busy = false;
            for (const el of [quarter, year, review, confirm, close]) el.disabled = false;
        }
    }
    review.addEventListener('click', () => run(async () => {
        resetReview();
        const period = String(year.value).padStart(4, '0') + '-Q' + quarter.value;
        setStatus('Đang kết nối Firebase…');
        render(await activation.review(period));
    }));
    confirm.addEventListener('click', () => run(async () => {
        const approved = plan;
        resetReview();
        if (approved?.state === 'RECOVERY_REQUIRED') {
            await activation.restorePrevious(approved);
            setStatus('Đã kết thúc lượt gián đoạn. Bấm Kiểm tra dữ liệu để đối soát lại.');
        } else render(await activation.activate(approved));
    }));
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    quarter.addEventListener('change', resetReview);
    year.addEventListener('input', resetReview);
    dialog.showModal();
    review.focus();
}
