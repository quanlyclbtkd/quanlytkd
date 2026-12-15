import { FinanceService } from "../services/finance.service.js?v=a9r18-r13a13r2-dashboard-new-member-quickpay-critical-path-20261215";

const PAGE_SIZE = 40;
const EMPTY_PROFILES = Object.freeze({});
const nameOrder = new Intl.Collator('vi');
const money = amount => Number(amount).toLocaleString('vi-VN') + ' ₫';
const branchName = code => String(window.getBranchNameDisplay?.(code) || code);
const branchCode = value => window.BranchIdentity?.normalize(value, {fallback:''}) || '';
const selectedBranch = () => {
    const selected = document.getElementById('filterBranch')?.value;
    return selected ? (window.BranchIdentity?.normalize(selected, {allowAll:true,fallback:''}) || '') : 'all';
};
const profileBranch = profile => branchCode(String(profile?.branch || '').trim() || 'CS1');
const normalize = value => (window.normalizeVNForSearch || (text => String(text || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '').replace(/[đĐ]/gu, 'd').toLowerCase().trim().replace(/\s+/gu, ' ')))(value);
let state;

function sameInputs(before, after) {
    return before?.length === after.length && before.every((value, i) => Object.is(value, after[i]));
}

function cell(row, text) {
    const td = row.insertCell();
    td.textContent = text ?? '';
    return td;
}

function replaceRows(body, rows, message, columns) {
    const output = document.createDocumentFragment();
    for (const row of rows) output.append(row);
    if (!rows.length) {
        const row = document.createElement('tr');
        const td = cell(row, message);
        td.colSpan = columns;
        td.className = 'text-center text-slate-500 py-4';
        output.append(row);
    }
    body.replaceChildren(output);
}

function setText(id, text) {
    const element = document.getElementById(id);
    if (element && element.textContent !== text) element.textContent = text;
}

function scope(quarter) {
    const auth = window.__verifiedAuthContextState || {};
    const store = window.__store || {};
    return JSON.stringify([auth.ready, auth.uid, auth.role, auth.clubId, auth.generation, auth.sessionEpoch,
        auth.authGeneration, auth.branchGeneration, auth.assignmentVersion, window.userRole, store.clubId, quarter]);
}

function projectProfiles(profiles) {
    const store = window.__store || {};
    const source = [profiles, window.studentProfileStore?.version, store._profileDataVersion, store._dataVersion];
    if (sameInputs(state.source, source)) return;
    state.source = source;
    state.profiles = Object.entries(profiles).filter(([, profile]) =>
        (window.classifyProfileStatus?.(profile) ?? profile.status) === 'active')
        .sort(([a],[b]) => nameOrder.compare(a,b)).map(([id,profile]) => {
            const name = window.ProfileCanonicalStore?.resolveDisplayName?.(id, profile)
                || String(profile.displayName || profile.name || profile.fullName || profile.studentName || id).trim();
            const belt = profile.belt || 'Đai trắng - Cấp 10';
            const search = normalize([name,id,profile.name,profile.fullName,profile.studentName,profile.phone,profile.memberId,belt]
                .filter(Boolean).join(' '));
            return {id,profile,name,belt,search,branch:profileBranch(profile)};
        });
}

function updateFilters(search, belt, month, quarter, admin, branch) {
    const key = [state.profiles, search, belt, month, quarter, admin, branch, window.BELT_NEXT?.[belt]];
    if (sameInputs(state.filterKey,key)) return;
    if (state.belt !== belt || state.search !== search || state.branch !== branch) {
        state.profilePage = 0;
        state.selected.clear();
        state.paidAuthority = null;
    }
    if (state.branch !== branch) state.paidPage = 0;
    state.search = search;
    state.belt = belt;
    state.month = month;
    state.branch = branch;
    state.filterKey = key;
    state.filtered = state.profiles.filter(row =>
        (branch === 'all' || (branch && row.branch === branch)) &&
        (search ? row.search.includes(search) : !belt || row.belt === belt));
    state.eligible = new Map(state.filtered.filter(row => {
        const from = row.profile.upgradedFrom;
        const alreadyUpgraded = quarter && from && window.BELT_NEXT?.[from] === belt
            && window.isNewlyUpgradedExamStudent?.(row.id,row.profile,month,quarter);
        return admin && row.belt === belt && window.BELT_NEXT?.[belt] && !alreadyUpgraded;
    }).map(row => [row.id,row]));
    for (const id of state.selected.keys()) if (!state.eligible.has(id)) state.selected.delete(id);
}

function samePaymentPresentationSnapshot(before, after) {
    return !!before && !!after
        && before.contextKey === after.contextKey
        && before.period === after.period
        && before.paymentObservation === after.paymentObservation
        && before.revision === after.revision;
}

function paidAuthorityCurrent(authority, presentation, model = state) {
    return !!authority && !!presentation
        && authority.contextKey === presentation.contextKey
        && authority.period === presentation.period
        && authority.paymentObservation === presentation.paymentObservation
        && authority.selectedBelt === model?.belt
        && authority.targetBelt === window.BELT_NEXT?.[model?.belt]
        && authority.month === model?.month
        && authority.branch === model?.branch
        && authority.search === model?.search;
}

function paidMatches(id, model, paymentPresentation) {
    const receipts = paymentPresentation?.positiveByProfile?.[id];
    const profile = model.eligible.get(id)?.profile;
    if (!Array.isArray(receipts) || !profile
        || window.isNewlyUpgradedExamStudent?.(id,profile,model.month,paymentPresentation?.period)) return false;
    const targetBelt = window.BELT_NEXT?.[model.belt];
    return receipts.some(receipt => receipt?.beltAtPayment === model.belt && receipt?.targetBelt === targetBelt);
}

function currentSelection(paymentPresentation = FinanceService.getExamProfilePaymentPresentation?.(), model = state) {
    return [...model.selected].filter(([id, mode]) => model.eligible.has(id)
        && (mode !== 'paid' || (paidAuthorityCurrent(model.paidAuthority,paymentPresentation,model)
            && paidMatches(id,model,paymentPresentation))))
        .map(([id]) => id);
}

function syncSelection(paymentPresentation = FinanceService.getExamProfilePaymentPresentation?.()) {
    if (!state) return;
    const selected = new Set(currentSelection(paymentPresentation));
    for (const checkbox of document.querySelectorAll('#examList .exam-check')) checkbox.checked = selected.has(checkbox.value);
    const master = document.getElementById('checkAllExam');
    if (master) {
        master.disabled = state.eligible.size === 0;
        master.checked = state.eligible.size > 0 && selected.size === state.eligible.size;
        master.indeterminate = selected.size > 0 && !master.checked;
    }
}

function pageRows(prefix, items) {
    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    const key = prefix + 'Page';
    state[key] = Math.min(state[key], pages - 1);
    const page = state[key];
    const nav = document.getElementById(prefix === 'paid' ? 'examPaidPages' : 'examProfilePages');
    if (nav) {
        nav.hidden = pages === 1;
        nav.querySelector('[data-page-status]').textContent = `Trang ${page+1}/${pages} · ${items.length}`;
        for (const button of nav.querySelectorAll('button[data-page-step]')) {
            const step = Number(button.dataset.pageStep);
            button.disabled = page + step < 0 || page + step >= pages;
            button.onclick = () => {
                if (button.disabled) return;
                state[key] += step;
                window.renderExamList();
            };
        }
    }
    return items.slice(page * PAGE_SIZE,(page + 1) * PAGE_SIZE);
}

function profileRow(entry, view, readiness, paymentPresentation, previousEvidence, singleBranch) {
    const {id, profile, name, belt} = entry;
    const ledger = view?.ledger;
    const payment = ledger?.byProfile?.[id];
    const cancelled = ledger?.cancelledByProfile?.[id];
    const paymentState = FinanceService.getExamProfilePaymentState(id,paymentPresentation);
    const displayPayment = paymentState.receipt;
    const row = document.createElement('tr');
    row.dataset.examProfileId = id;
    row.dataset.examPaymentState = paymentState.state;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'exam-check w-4 h-4 accent-orange-500 rounded';
    checkbox.value = id;
    checkbox.setAttribute('aria-label', `Chọn thăng đai cho ${name}`);
    checkbox.disabled = !state.eligible.has(id);
    checkbox.addEventListener('change', () => {
        if (!state.eligible.has(id)) return;
        if (checkbox.checked) state.selected.set(id,'manual');
        else state.selected.delete(id);
        syncSelection();
    });
    cell(row).append(checkbox);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'name-link text-left text-[0.95rem]';
    button.textContent = name;
    button.addEventListener('click', () => window.openProfile?.(id));
    const nameCell = cell(row);
    nameCell.className = 'name-link';
    nameCell.append(button);
    if (window.isNewlyUpgradedExamStudent?.(id,profile,state.month,readiness?.period || view?.period)) {
        const badge = document.createElement('span');
        badge.className = 'ml-1 text-xs font-bold text-amber-800';
        badge.textContent = ' ↑ Mới lên';
        nameCell.append(badge);
    }
    if (!singleBranch) cell(row, branchName(profile.branch || 'CS1')).className = 'col-branch';
    cell(row,belt);
    cell(row,displayPayment ? `Đã nộp (${money(displayPayment.amount)})` : paymentState.label);
    // Cancellation authority remains receipt-specific and comes from the full quarter view.
    window.ExamCancellationView?.renderAction(cell(row),id,profile,payment,cancelled,view);
    return row;
}

function paidRow(receipt, view) {
    const row = document.createElement('tr');
    row.dataset.examReceiptId = receipt.id;
    row.dataset.examProfileId = receipt.profileId;
    const name = cell(row,receipt.displayName);
    cell(row,branchName(receipt.branch));
    cell(row,receipt.targetBelt || receipt.beltAtPayment || 'Chưa đủ dữ liệu');
    cell(row,receipt.date || '—');
    cell(row,money(receipt.amount));
    const primary = view.ledger.byProfile[receipt.profileId];
    cell(row,!primary ? 'Cần xác minh nghĩa vụ' : primary.id !== receipt.id ? 'Phiếu trùng cần đối soát' : 'Đã nộp');
    if (primary?.id === receipt.id) window.ExamCancellationView?.renderCancelAction(name,receipt.profileId,receipt.id,view);
    return row;
}

function renderSummary(view, profiles, previousEvidence, admin) {
    const ledger = view?.ledger;
    const complete = view?.verifiedComplete;
    const current = ledger && !previousEvidence;
    const showRevenue = complete || (current && ledger.receipts.length > 0);
    const showExpense = complete || (current && ledger.expenses.length > 0);
    const showCount = complete || (current && ledger.count > 0);
    setText('examQuarterLabel',view?.label || 'Chưa xác định quý');
    setText('examProfitCaption',complete ? 'Lệ phí hiệu lực sau chi phí' : 'Chênh lệch đã xác minh');
    setText('examQuarterPaidHeading',previousEvidence ? 'Đã nộp · lần xác minh trước'
        : complete ? 'Đã nộp trong quý' : 'Đã nộp · các phiếu đã nhận');
    let message = 'Đang tải chứng từ quý…';
    if (complete) message = 'Đã xác minh đầy đủ dữ liệu quý.';
    else if (view?.accessDenied) message = 'Phiên chưa có quyền đọc chứng từ kỳ thi.';
    else if (view?.sdkDraining) message = view.readFailureStep === 'exam-period/page'
        ? 'Chưa xác minh đủ chứng từ. Trang phiếu quá thời gian chờ, đang chờ máy chủ kết thúc lượt đọc.'
        : 'Chưa xác minh đủ chứng từ quý. Đang chờ lượt đọc máy chủ kết thúc.';
    else if (view?.refreshingAfterCommit && view.state === 'LOADING') message = 'Đang xác minh lại danh sách đã nộp…';
    else if (['source-count-mismatch', 'rewind-page-changed'].includes(view?.readFailure)) {
        message = 'Chưa xác minh đủ chứng từ quý. Số phiếu tải được chưa khớp với máy chủ. Hệ thống đang tự cập nhật lại…';
        if (previousEvidence) message += ' Đang hiện danh sách lần xác minh trước.';
    } else if (['source-count-changed', 'observed-receipt-change', 'coverage-changed'].includes(view?.readFailure)) {
        message = 'Dữ liệu quý vừa thay đổi. Hệ thống đang tự cập nhật lại…';
    } else if (view?.retainedEvidence) message = 'Chưa tải đủ chứng từ quý. Đang hiện danh sách lần xác minh trước.';
    else if (view?.readFailure === 'offline') message = 'Thiết bị đang ngoại tuyến. Hệ thống sẽ tự cập nhật khi kết nối trở lại.';
    else if (view?.readFailure === 'page-limit') message = 'Chưa xác minh đủ: lượt đọc đã chạm giới hạn chứng từ của quý.';
    else if (view?.state === 'PARTIAL') message = view.queryComplete ? 'Quý còn chứng từ cần đối soát.'
        : 'Chưa tải đủ chứng từ quý. Hệ thống đang tự cập nhật lại…';
    setText('examQuarterEvidenceStatus',message);
    setText('examQuarterWriteStatus',!admin || view?.canCollect || view?.readFailure ? '' : FinanceService.examWriteHoldMessage());
    const exportButton = document.getElementById('examPaidExport');
    if (exportButton) exportButton.disabled = !complete;
    setText('examCancellationStatus',admin || window.userRole === 'owner' ? FinanceService.examCancellationHoldMessage(view) : '');
    setText('exam_registered_count_tab',showCount ? ledger.count + ' người' : 'Chưa đủ dữ liệu');
    setText('sum_exam_tab',showRevenue ? money(ledger.revenue) : '—');
    setText('sum_exam_expense_tab',showExpense ? money(ledger.expenseTotal) : '—');
    setText('sum_exam_profit_tab',showRevenue && showExpense ? money(ledger.profit) : '—');
    const branches = showRevenue ? Object.fromEntries(Object.values(ledger.branchMap).map(row => [row.branch,row.revenue])) : {};
    window.renderExamBranchFees?.(branches,showRevenue ? ledger.revenue : 0);
    window.ExamCancellationView?.renderHistory(view,profiles,cell,branchName,money,setText);

    const expenseBody = document.getElementById('examExpenseList');
    if (expenseBody) {
        const expenses = (ledger?.expenses || []).map(expense => {
            const row = document.createElement('tr');
            row.dataset.examExpenseId = expense.id;
            cell(row,expense.date || '—');
            cell(row,expense.description);
            cell(row,money(expense.amount));
            cell(row);
            return row;
        });
        replaceRows(expenseBody,expenses,complete ? 'Quý này chưa ghi chi phí kỳ thi.' : 'Chưa có chứng từ chi đã xác minh.',4);
    }
}

function render(profiles, config) {
    const body = document.getElementById('examList');
    const paid = document.getElementById('examQuarterPaidRoster');
    const paidSection = document.getElementById('examQuarterPaidSection');
    if (paidSection) paidSection.hidden = true;
    const filter = document.getElementById('exam_filter_belt');
    if (!body || !paid || !filter) return;
    const view = FinanceService.getExamQuarterView();
    const readiness = FinanceService.getExamAutoSelectReadiness();
    const paymentPresentation = FinanceService.getExamProfilePaymentPresentation?.();
    const auth = window.__verifiedAuthContextState;
    const profileAuthority = window.getProfilesListenerMetrics?.();
    const profileClub = profileAuthority?.authorityClubId;
    const profileUid = profileAuthority?.activeOwnerUid;
    if (!view || (profileClub && profileClub !== auth?.clubId) || (profileUid && profileUid !== auth?.uid)) profiles = EMPTY_PROFILES;
    const month = document.getElementById('filterMonth')?.value || window.__store?.selectedMonth;
    const quarter = view?.period || FinanceService.examQuarterForMonth(month);
    const key = scope(quarter);
    const db = window.__store?.db;
    if (state?.scope !== key || state.db !== db) state = {scope:key,db,profilePage:0,paidPage:0,selected:new Map()};
    const admin = window.userRole === 'admin';
    const singleBranch = config?.branchCount === 1;
    const previousEvidence = !!view?.ledger && (view.state === 'LOADING' || view.retainedEvidence);
    const search = normalize(window.__store?._globalSearchTerm);
    projectProfiles(profiles);
    const branch = selectedBranch();
    updateFilters(search,filter.value,month,quarter,admin,branch);
    for (const [id,mode] of state.selected) {
        if (mode === 'paid' && (!paidAuthorityCurrent(state.paidAuthority,paymentPresentation,state)
            || !paidMatches(id,state,paymentPresentation))) {
            state.selected.delete(id);
        }
    }
    const presentation = [key,view?.ledger,view?.state,view?.label,view?.retainedEvidence,view?.verifiedComplete,
        view?.cancellationTrial,view?.accessDenied,view?.canCollect,view?.queryComplete,view?.readFailure,view?.readFailureStep,view?.writeStatus?.code,
        view?.coverageRevision,view?.sdkDraining,view?.refreshingAfterCommit,globalThis.navigator?.onLine,
        FinanceService.getExamCancellationCheckpoint().state,admin,config,window.__store?._settingsVersion];
    if (!sameInputs(state.summary,presentation)) {
        renderSummary(view,profiles,previousEvidence,admin);
        state.summary = presentation;
    }
    const receipts = view?.ledger?.receipts || [];
    const receiptFilterKey = [receipts,branch];
    if (!sameInputs(state.receiptFilterKey,receiptFilterKey)) {
        state.receiptFilterKey = receiptFilterKey;
        state.filteredReceipts = branch === 'all' ? receipts : receipts.filter(receipt => branch && branchCode(receipt.branch) === branch);
    }
    const paidRows = pageRows('paid',state.filteredReceipts);
    const paidKey = [...presentation,state.paidPage,branch];
    if (!sameInputs(state.paidKey,paidKey) || !paid.firstChild) {
        replaceRows(paid,paidRows.map(row => paidRow(row,view)),view?.verifiedComplete
            ? 'Quý này chưa có đăng ký đã nộp.' : 'Chưa có chứng từ đã xác minh.',6);
        state.paidKey = paidKey;
    }
    const visible = pageRows('profile',state.filtered);
    const profilesReady = !!view && profileAuthority?.fullAuthorityComplete;
    const profileKey = [...presentation,state.filterKey,state.profilePage,profilesReady,singleBranch,
        readiness.ready,readiness.evidenceRevision,readiness.paymentObservation,readiness.profileAuthorityToken,
        paymentPresentation?.revision,paymentPresentation?.paymentSourcesComplete,paymentPresentation?.positiveByProfile];
    if (!sameInputs(state.profileKey,profileKey) || !body.firstChild) {
        const message = state.profiles.length === 0 && profilesReady === false ? 'Đang tải danh sách võ sinh…'
            : search ? 'Không tìm thấy võ sinh phù hợp' : filter.value ? 'Không có võ sinh nào ở cấp đai này' : 'Không có võ sinh đang tập';
        replaceRows(body,visible.map(entry => profileRow(entry,view,readiness,paymentPresentation,previousEvidence,singleBranch)),message,singleBranch ? 5 : 6);
        state.profileKey = profileKey;
    }
    syncSelection(paymentPresentation);
}

function selectPaid(paymentPresentation = FinanceService.getExamProfilePaymentPresentation?.()) {
    const belt = document.getElementById('exam_filter_belt')?.value;
    const targetBelt = window.BELT_NEXT?.[belt];
    if (!belt || !targetBelt || window.userRole !== 'admin' || window.__examUpgradeInFlight) return false;
    window.renderExamList();
    const model = state;
    const filterKey = model?.filterKey;
    const snapshot = paymentPresentation;
    const evidenceIsCurrent = () => {
        const store = window.__store;
        const live = FinanceService.getExamProfilePaymentPresentation?.();
        return model && state === model && model.filterKey === filterKey
            && samePaymentPresentationSnapshot(snapshot,live)
            && model.db === store?.db && model.scope === scope(snapshot?.period || FinanceService.examQuarterForMonth(model.month))
            && window.userRole === 'admin' && !window.__examUpgradeInFlight
            && window.BELT_NEXT?.[belt] === targetBelt
            && model.belt === belt && document.getElementById('exam_filter_belt')?.value === belt
            && model.branch === selectedBranch() && model.search === normalize(store?._globalSearchTerm)
            && model.month === (document.getElementById('filterMonth')?.value || store?.selectedMonth);
    };
    if (!snapshot || !evidenceIsCurrent()) {
        const empty = new Map();
        model.selected = empty;
        model.paidAuthority = null;
        syncSelection(snapshot);
        window.showToast('Chưa có võ sinh đã đóng phí đúng lượt thăng trong đai đang lọc.');
        return true;
    }

    const selected = new Map();
    for (const id of model.eligible.keys()) {
        if (paidMatches(id, model, snapshot)) selected.set(id, 'paid');
    }
    if (!evidenceIsCurrent()) return false;
    model.selected = selected;
    model.paidAuthority = Object.freeze({
        contextKey:snapshot.contextKey, period:snapshot.period, paymentObservation:snapshot.paymentObservation,
        presentationRevision:snapshot.revision, selectedBelt:belt, targetBelt, branch:model.branch,
        search:model.search, month:model.month,
    });
    syncSelection(snapshot);
    window.showToast(selected.size ? 'Đã chọn ' + selected.size + ' võ sinh đủ điều kiện trong đai đang lọc.'
        : 'Chưa có võ sinh đã đóng phí đúng lượt thăng trong đai đang lọc.');
    return true;
}

function toggleAll(checked) {
    window.renderExamList();
    if (!state) return;
    state.selected = checked ? new Map([...state.eligible.keys()].map(id => [id,'manual'])) : new Map();
    state.paidAuthority = null;
    syncSelection();
}

function getSelection() {
    window.renderExamList();
    const model = state;
    if (!model) return {ids:[],canUse:()=>false};
    const entries = new Map(model.selected);
    const {belt, search, month, branch, paidAuthority} = model;
    const branches = new Map([...entries.keys()].map(id => [id, model.eligible.get(id)?.branch]));
    const currentPresentation = FinanceService.getExamProfilePaymentPresentation?.();
    return {ids:currentSelection(currentPresentation,model),
        canUse(ids) {
            const presentation = FinanceService.getExamProfilePaymentPresentation?.();
            const store = window.__store;
            const period = presentation?.period || FinanceService.examQuarterForMonth(state.month);
            return ids.length > 0 && state === model && state.belt === belt && state.search === search && state.month === month
                && selectedBranch() === branch && state.branch === branch
                && document.getElementById('exam_filter_belt')?.value === belt
                && normalize(store?._globalSearchTerm) === search
                && (document.getElementById('filterMonth')?.value || store?.selectedMonth) === month
                && state.db === store?.db && state.scope === scope(period)
                && ids.every(id => Object.hasOwn(store?.profiles || {}, id) && profileBranch(store.profiles[id]) === branches.get(id))
                && ids.every(id => entries.has(id) && state.selected.get(id) === entries.get(id) && state.eligible.has(id)
                    && (entries.get(id) !== 'paid' || (paidAuthorityCurrent(paidAuthority,presentation,model)
                        && paidMatches(id,model,presentation))));
        }};
}

export const ExamRoster = {
    render,selectPaid,toggleAll,getSelection,
    invalidateProfiles() { if (state) state.source = null; },
};
