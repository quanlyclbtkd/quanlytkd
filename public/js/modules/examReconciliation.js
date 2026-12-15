import { isExamPeriod, quarterFromMonth } from '../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from '../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { certifyExamQuarter, pauseExamQuarterCertification } from "../services/examQuarterCertification.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { requireVerifiedHistorySnapshot } from '../services/examHistorySegments.js?v=a9r18-exam-history-r14-r4-20261203';

const decisions = {
    CONFIRM_VERIFIED_EXAM: 'Xác nhận phiếu thi của quý này',
    CONFIRM_UNRELATED_PERIOD: 'Xác nhận phiếu thuộc quý khác',
    KEEP_UNRESOLVED: 'Giữ trạng thái chờ xác minh',
};
const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const moneyText = value => value == null ? 'Chưa xác minh' : money.format(value);

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

export function openExamReconciliation({ db, sdk, auth, clubId, clubName }) {
    const session = window.__verifiedAuthContextState;
    const operatorUid = auth.currentUser?.uid;
    const generation = session?.generation;
    const authorized = () => {
        const live = window.__verifiedAuthContextState;
        return live?.ready === true && live.role === 'super_admin' && live.uid === operatorUid
            && auth.currentUser?.uid === operatorUid && live.generation === generation;
    };
    if (!operatorUid || !authorized() || !examParticipantKey(clubId)) return;
    if (document.getElementById('examReconciliationDialog')) return;

    const dialog = element('dialog', '', 'rounded-2xl border border-slate-200 bg-white p-4 shadow-xl text-slate-900');
    dialog.id = 'examReconciliationDialog';
    dialog.setAttribute('aria-labelledby', 'examReconciliationTitle');
    Object.assign(dialog.style, { width: 'min(94vw, 40rem)', maxHeight: '88vh', overflow: 'auto', margin: 'auto' });
    const title = element('h2', 'Đối soát lệ phí thi theo quý', 'font-bold text-lg mb-2');
    title.id = 'examReconciliationTitle';
    const club = element('p', clubName || clubId, 'text-sm text-slate-700 mb-3');
    const status = element('p', 'Mở phiên đối soát sẽ tạm khóa sửa hồ sơ và phiếu của CLB cho đến khi chốt hoặc tạm dừng.', 'my-3 text-sm');
    status.setAttribute('role', 'status');

    const controls = element('div', '', 'flex flex-wrap gap-2 my-3');
    const periodLabel = element('label', 'Quý thi', 'block text-sm font-semibold');
    const period = element('input', '', 'block border rounded p-2 w-full');
    period.id = 'examReconciliationPeriod';
    periodLabel.htmlFor = period.id;
    period.pattern = '[0-9]{4}-Q[1-4]';
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date());
    period.value = quarterFromMonth(today).periodKey || '';
    const revision = element('p', '', 'font-mono text-xs break-all my-2');
    revision.id = 'examReconciliationRevision';
    const detail = element('section', '', 'border rounded-lg p-3 mt-3');
    detail.hidden = true;
    const receiptLabel = element('label', 'Tìm theo mã phiếu gốc', 'block text-sm font-semibold');
    const receiptId = element('input', '', 'block border rounded p-2 w-full');
    receiptId.id = 'examReconciliationReceiptId';
    receiptLabel.htmlFor = receiptId.id;
    const noteLabel = element('label', 'Tham chiếu chứng từ', 'block text-sm font-semibold mt-2');
    const note = element('input', '', 'block border rounded p-2 w-full');
    note.id = 'examReconciliationEvidence';
    note.maxLength = 160;
    noteLabel.htmlFor = note.id;
    const card = element('dl', '', 'grid gap-2 my-3 text-sm break-all');
    const persisted = element('p', '', 'text-sm text-slate-700 mt-2');
    persisted.setAttribute('role', 'status');

    let busy = false;
    let inventory = null;
    let index = 0;
    let activeReceipt;
    let selectedAction;
    let selectionEpoch = 0;
    const actions = [];
    const current = () => dialog.isConnected && dialog.open && authorized();
    const root = sdk.doc(db, 'clubs', clubId);
    const options = () => ({ db, sdk, clubId, period: period.value.trim(), operatorUid, current });
    function button(label, action) {
        const node = element('button', label, 'rounded border border-slate-300 px-3 py-2 text-sm font-semibold');
        node.type = 'button';
        node.addEventListener('click', action);
        actions.push(node);
        return node;
    }
    function syncControls() {
        for (const node of actions) node.disabled = busy;
        period.disabled = busy || Boolean(inventory);
        receiptId.disabled = busy;
        note.disabled = busy;
        save.disabled = busy || !selectedAction;
        finish.disabled = busy || !inventory;
    }
    async function run(action) {
        if (busy) return;
        if (!current()) { dialog.close(); return; }
        if (!isExamPeriod(options().period)) { status.textContent = 'Nhập quý theo dạng 2026-Q4.'; return; }
        busy = true;
        syncControls();
        try { await action(); }
        catch (error) {
            if (current()) status.textContent = error?.code === 'permission-denied'
                ? 'Phiên đăng nhập hiện tại thiếu quyền đối soát.' : error.message;
        } finally {
            busy = false;
            if (current()) syncControls();
            else if (dialog.open) dialog.close();
        }
    }
    async function readLease() {
        const snap = requireVerifiedHistorySnapshot(await sdk.getDocFromServer(root));
        if (!current()) throw new Error('Phiên đăng nhập đã thay đổi.');
        return snap.data()?.examHistoryFenceR14;
    }
    function stage(name, progress) {
        if (!current()) return;
        if (name === 'fence-acquired') revision.textContent = 'Revision ' + progress.revision;
        if (name === 'inventory-checkpoint') status.textContent = `Đã kiểm ${progress.total.toLocaleString('vi-VN')} tài liệu · ${progress.source.split('/').at(-1)}`;
    }
    function fields(values) {
        card.replaceChildren();
        for (const [label, value] of values) {
            card.append(element('dt', label, 'font-semibold'), element('dd', String(value), 'mb-1'));
        }
    }
    async function present() {
        const rows = inventory?.reviewCandidates || [];
        const picked = rows[index];
        const epoch = ++selectionEpoch;
        activeReceipt = picked;
        selectedAction = '';
        note.value = '';
        persisted.textContent = '';
        detail.hidden = !inventory;
        if (!picked) {
            fields([['Phiếu cần đối soát', '0']]);
            syncControls();
            return;
        }
        receiptId.value = picked.receiptId;
        fields([
            ['Phiếu gốc', picked.receiptId], ['Số tiền ghi trên phiếu', moneyText(picked.receiptAmount)],
            ['Lệ phí thi đã xác minh', moneyText(picked.amount)], ['Hồ sơ có căn cứ', picked.profileId || 'Chưa xác định'],
            ['Quý có căn cứ', picked.period || 'Chưa xác định'], ['Trạng thái chứng cứ', picked.reason],
            ['SHA-256 chứng cứ', picked.sourceDigest], ['Vị trí', `${index + 1}/${rows.length}`],
        ]);
        if (!picked.cancelled) {
            selectedAction = picked.status === 'VERIFIED_EXAM' ? (picked.period === inventory.period
                ? 'CONFIRM_VERIFIED_EXAM' : 'CONFIRM_UNRELATED_PERIOD')
                : (!picked.period || picked.period === inventory.period) ? 'KEEP_UNRESOLVED' : '';
        }
        save.textContent = selectedAction ? decisions[selectedAction] : 'Chưa có quyết định phù hợp';
        syncControls();
        const record = sdk.doc(root, 'examObligations', inventory.period, 'reviewRuns', inventory.revision, 'receipts', picked.receiptId);
        try {
            const snap = requireVerifiedHistorySnapshot(await sdk.getDocFromServer(record));
            if (current() && epoch === selectionEpoch && snap.exists()) showDecision(snap.data());
        } catch (error) {
            if (current() && epoch === selectionEpoch) persisted.textContent = error.message;
        }
    }
    function showDecision(record) {
        persisted.textContent = [decisions[record.decision], record.evidenceRef, record.operatorUid, record.revision].join(' · ');
    }
    async function load(takeover) {
        const lease = await readLease();
        const context = options();
        let resume = {};
        if (lease?.state === 'NORMALIZING') {
            if (lease.period !== context.period) throw new Error('CLB đang đối soát quý ' + lease.period + '.');
            if (lease.expiresAt.toMillis() <= Date.now()) {
                if (!takeover) throw new Error('Phiên đã hết hạn. Chọn Tiếp nhận phiên hết hạn để bắt đầu revision mới.');
                resume = { takeoverRevision: lease.revision };
            } else {
                if (takeover || lease.ownerUid !== operatorUid) throw new Error('Phiên đang do một SuperAdmin xử lý.');
                resume = { resumeRevision: lease.revision };
            }
        } else if (takeover) {
            throw new Error('CLB chưa có phiên hết hạn cần tiếp nhận.');
        }
        inventory = await certifyExamQuarter({ ...context, ...resume, inspectOnly: true, onStage: stage });
        index = 0;
        status.textContent = `Đã đọc chứng cứ của ${inventory.reviewCandidates.length.toLocaleString('vi-VN')} phiếu.`;
        await present();
    }
    const open = button('Mở hoặc tiếp tục phiên', () => run(() => load(false)));
    const takeover = button('Tiếp nhận phiên hết hạn', () => run(() => load(true)));
    const pause = button('Tạm dừng phiên', () => run(async () => {
        const lease = await readLease();
        if (lease?.state !== 'NORMALIZING') throw new Error('CLB chưa có phiên đang đối soát.');
        await pauseExamQuarterCertification({ ...options(), expectedRevision: lease.revision });
        inventory = null;
        selectionEpoch++;
        detail.hidden = true;
        status.textContent = 'Đã tạm dừng. Có thể tiếp tục ghi hồ sơ và phiếu thường.';
    }));
    const find = button('Tìm phiếu', () => {
        const result = inventory?.reviewCandidates.findIndex(row => row.receiptId === receiptId.value.trim());
        if (result >= 0) { index = result; void present(); }
        else status.textContent = 'Mã phiếu chưa có trong lượt kiểm tra này.';
    });
    const previous = button('Phiếu trước', () => { if (index > 0) { index--; void present(); } });
    const next = button('Phiếu sau', () => {
        if (index + 1 < (inventory?.reviewCandidates.length || 0)) { index++; void present(); }
    });
    const save = button('Lưu quyết định', () => run(async () => {
        if (!activeReceipt || !selectedAction || !note.value.trim()) throw new Error('Nhập tham chiếu chứng từ.');
        const result = await certifyExamQuarter({ ...options(), resumeRevision: inventory.revision, recordOnly: true,
            reviewRequests: [{ receiptId: activeReceipt.receiptId, profileId: activeReceipt.profileId,
                decision: selectedAction, evidenceRef: note.value.trim() }] });
        showDecision(result.reviewDecisions[0]);
        status.textContent = 'Máy chủ đã xác nhận lưu quyết định.';
    }));
    const finish = button('Chốt đối soát quý', () => run(async () => {
        const { certificate } = await certifyExamQuarter({ ...options(), resumeRevision: inventory.revision, onStage: stage });
        inventory = null;
        selectionEpoch++;
        detail.hidden = true;
        status.textContent = certificate.phase === 'ACTIVE' ? 'Quý đã được chứng nhận trên máy chủ.'
            : `Quý còn ${certificate.unresolved} phiếu cần xác minh.`;
    }));
    const close = button('Đóng', () => dialog.close());
    controls.append(open, takeover, pause, finish, close);
    detail.append(receiptLabel, receiptId, find, previous, next, card, noteLabel, note, save, persisted);
    dialog.append(title, club, periodLabel, period, controls, revision, status, detail);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    document.body.append(dialog);
    syncControls();
    dialog.showModal();
}
