/**
 * listeners/exam.listeners.js — Phase 3.6B Listener Registration Safety
 * ────────────────────────────────────────────────────────────────
 * Quản lý lifecycle listener tab Thi Đai.
 *
 * TRẠNG THÁI PHASE 3.6B:
 *   exam.js là STUB — app.js xử lý toàn bộ logic thi đai.
 *   Không có Firestore onSnapshot riêng cho tab exam.
 *   Dữ liệu thi đai lấy từ global listeners:
 *     - allProfiles (profiles global listener)
 *     - allTransactions (finance global listener — lệ phí thi)
 *
 *   [3.6B] Pseudo-listener đã MIGRATE sang safeRegisterSnapshot():
 *     → safeRegisterSnapshot() kiểm tra key TRƯỚC khi đăng ký pseudo-entry
 *     → tránh duplicate entry khi switch tab nhiều lần
 *     → markListenerSnapshot(key) ghi nhận mỗi lần trigger render từ tab
 *
 *   Tab mount:
 *     → safeRegisterSnapshot() guard — không mount trùng
 *     → nếu đã mount: chỉ trigger render thôi
 *     → trigger renderExamList() + updateNextBeltPreview()
 *
 *   Tab cleanup (khi rời tab):
 *     → xóa pseudo-entry
 *     → không có Firestore unsub thực
 *
 *   Snapshot invalidation:
 *     → khi Profiles authority server-fresh thay đổi và Exam đang active
 *       → requestExamPresentationRefresh() dùng chính presentation owner này
 *     → khi transactions thay đổi → invalidateFinance() → exam cũng re-render
 *       vì examExpense dùng allTransactions
 *
 * TODO Phase 3.6C:
 *   Khi exam.js được extract hoàn chỉnh khỏi app.js:
 *   → Nếu cần realtime exam list, mount onSnapshot ở đây
 *   → cleanup khi rời tab
 *   → invalidateByDomain('exam', 'exam-listener-snapshot') trong callback
 * ────────────────────────────────────────────────────────────────
 */

import {
    safeRegisterSnapshot,
    hasListener,
    removeListener,
    markListenerSnapshot,
} from '../utils/listeners.js';

// ─────────────────────────────────────────────────────────────────
// KEY BUILDER
// ─────────────────────────────────────────────────────────────────

/**
 * Key cho exam pseudo-listener.
 * Scope: tab — lifecycle = tab session.
 * @param {string} clubId
 * @returns {string}
 */
import { FinanceService } from "../services/finance.service.js?v=a9r18-r13a9r2-open-action-dashboard-recovery-20261215";
import { ExamRoster } from "../ui/examRoster.js?v=a9r18-r13a9r2-open-action-dashboard-recovery-20261215";

function _examKey(clubId) {
    return `exam:tab:${clubId}`;
}

// ─────────────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────────────

// R2R5.2B: Exam presentation đã có một scheduler rAF tại owner này. Dùng lại
// chính scheduler đó cho Profile→Exam refresh để tab-entry + profile hydration
// trong cùng turn chỉ tạo một render, không dựng Exam invalidator/scheduler V2.
let _examRenderScheduled = false;
let _pendingExamRenderReason = '';
let _pendingProfileAuthorityToken = '';
let _lastRenderedProfileAuthorityToken = '';
let _deferredExamRetry = null;
const _examCancelConfirmations = new Set();
const _examCancelKey = (view, receiptId) => JSON.stringify([view.contextKey, receiptId]);

function _isExamActive() {
    return typeof window.getCurrentActiveTabId === 'function'
        && window.getCurrentActiveTabId() === 'exam';
}

function _profileAuthorityToken(explicit = null) {
    if (explicit && typeof explicit === 'object') {
        const clubId = String(explicit.clubId || '');
        const sessionEpoch = explicit.sessionEpoch ?? '';
        const ownerUid = String(explicit.ownerUid || '');
        const version = Number(explicit.version);
        if (clubId && ownerUid && Number.isFinite(version)) {
            return `${clubId}|${sessionEpoch}|${ownerUid}|${version}|${explicit.freshness ?? 'fresh'}|${explicit.pendingWrites === true}`;
        }
    }
    try {
        const m = typeof window.getProfilesListenerMetrics === 'function'
            ? window.getProfilesListenerMetrics() : null;
        if (!m) return '';
        const clubId = String(m.authorityClubId || m.clubId || '');
        const ownerUid = String(m.activeOwnerUid || '');
        const version = Number(m.authoritySnapshotVersion);
        if (!clubId || !ownerUid || !Number.isFinite(version)) return '';
        return `${clubId}|${m.authoritySessionEpoch ?? ''}|${ownerUid}|${version}|${m.authorityFreshness ?? 'fresh'}|${m.authorityHasPendingWrites === true}`;
    } catch (_) {
        return '';
    }
}

function _triggerExamRender(reason, { dedupeProfileAuthority = false, profileAuthority = null } = {}) {
    // Keep the canonical Exam owner explicit: inherited recovery gates and tab-entry
    // semantics require _triggerExamRender itself to own the direct presentation call.
    const _renderCurrentExam = () => {
        if (typeof window.renderExamList === 'function') window.renderExamList();
        if (typeof window.updateNextBeltPreview === 'function') window.updateNextBeltPreview();
    };

    if (!_isExamActive()) return { accepted: false, reason: 'exam-not-active' };

    const token = _profileAuthorityToken(profileAuthority);
    if (dedupeProfileAuthority && token && token === _lastRenderedProfileAuthorityToken && !_examRenderScheduled) {
        return { accepted: true, deduped: true };
    }

    _pendingExamRenderReason = reason || 'exam-refresh';
    if (token) _pendingProfileAuthorityToken = token;
    if (_examRenderScheduled) return { accepted: true, coalesced: true };

    _examRenderScheduled = true;
    try {
        requestAnimationFrame(function() {
            _examRenderScheduled = false;
            // Canonical active-tab authority is rechecked at execution time. If
            // the user left Exam before paint, hidden Exam does zero DOM work;
            // the normal tab-entry owner will render latest RAM when reopened.
            if (!_isExamActive()) {
                _pendingExamRenderReason = '';
                _pendingProfileAuthorityToken = '';
                return;
            }

            const renderReason = _pendingExamRenderReason || reason || 'exam-refresh';
            const pendingToken = _pendingProfileAuthorityToken;
            _pendingExamRenderReason = '';
            _pendingProfileAuthorityToken = '';

            _renderCurrentExam();

            _lastRenderedProfileAuthorityToken = _profileAuthorityToken() || pendingToken || '';
            if (window.__store) {
                window.__store._lastExamRenderReason = renderReason;
                window.__store._lastExamRenderAt = Date.now();
                window.__store._lastExamProfileAuthorityToken = _lastRenderedProfileAuthorityToken;
            }
        });
    } catch (e) {
        _examRenderScheduled = false;
        _pendingExamRenderReason = '';
        _pendingProfileAuthorityToken = '';
        console.warn('[exam.listeners] direct render failed:', e);
        return { accepted: false, reason: 'schedule-failed' };
    }
    return { accepted: true };
}

/**
 * Dựng lại danh sách Thi đai từ dữ liệu quý đang có khi Hồ sơ được xác minh.
 * Giữ lịch dựng tab hiện có. Cập nhật Hồ sơ không đọc mốc Hủy.
 *
 * @param {string} reason
 * @param {{clubId?:string,sessionEpoch?:number|string,ownerUid?:string,version?:number,freshness?:string,pendingWrites?:boolean}} [profileAuthority]
 * @returns {{accepted:boolean,coalesced?:boolean,deduped?:boolean,reason?:string}}
 */
export function requestExamPresentationRefresh(reason = 'profiles-server-fresh', profileAuthority = null) {
    const token = _profileAuthorityToken(profileAuthority);
    if (_isExamActive() && token && token === _lastRenderedProfileAuthorityToken && !_examRenderScheduled) {
        return { accepted: true, deduped: true };
    }
    if (_isExamActive()) {
        const view = FinanceService.getExamQuarterView();
        if (view && view.state !== 'WAITING') FinanceService.refreshExamQuarterProfileProjection();
        else if (!profileAuthority?.freshness || profileAuthority.freshness === 'fresh') requestExamQuarterRefresh('exam-profile-ready');
    }
    return _triggerExamRender(reason, {
        dedupeProfileAuthority: true,
        profileAuthority,
    });
}

/**
 * Mount exam tab listeners.
 *
 * [3.6B] Dùng safeRegisterSnapshot() thay vì registerListener() trực tiếp.
 * An toàn gọi nhiều lần — hasListener() guard chống duplicate.
 * Nếu đã mount rồi, chỉ trigger re-render.
 *
 * @param {{ clubId?: string }} [context]
 */
export function mountExamListeners(context = {}) {
    const clubId = (context && context.clubId)
        || (window.__store && window.__store.clubId)
        || 'unknown';
    const key = _examKey(clubId);

    if (hasListener(key)) {
        // Reuse a current quarter, including an in-flight load or a draining SDK request.
        const view = FinanceService.getExamQuarterView();
        if (!view?.sdkDraining && !['CURRENT','LOADING'].includes(view?.freshnessState)) {
            requestExamQuarterRefresh('exam-tab-remount');
        }
        markListenerSnapshot(key);
        _triggerExamRender('exam-tab-remount');
        return;
    }

    requestExamQuarterRefresh('exam-tab-entry');
    // [3.6B] safeRegisterSnapshot: kiểm tra key TRƯỚC khi tạo pseudo-entry
    // exam dùng global data → pseudo-listener (noop unsub)
    safeRegisterSnapshot(
        key,
        () => () => {}, // createUnsubscribe: trả về noop (không có onSnapshot thực)
        {
            owner:  'exam',
            scope:  'tab',
            tabId:  'exam',
            reason: 'mount-exam-tab',
        }
    );

    markListenerSnapshot(key);
    _triggerExamRender('exam-tab-mount');
}

/**
 * Cleanup exam tab listeners — gọi khi rời tab.
 * @param {string} [reason]
 */
export function cleanupExamListeners(reason = 'tab-leave') {
    _deferredExamRetry = null;
    const clubId = (window.__store && window.__store.clubId) || 'unknown';
    removeListener(_examKey(clubId), reason);
}

/** All quarter load triggers share the existing tab presentation owner. */
export function requestExamQuarterRefresh(reason = 'exam-quarter-refresh', options = {}) {
    if (!_isExamActive()) return;
    if (options.afterDrain && globalThis.document?.visibilityState === 'hidden') {
        _deferredExamRetry = FinanceService.getExamQuarterView();
        return;
    }
    if (options.renderOnly) { _triggerExamRender(reason); return; }
    const pending = FinanceService.loadExamQuarterEvidence(options);
    _triggerExamRender(reason);
    void pending.then(evidence => {
        if (evidence?.contextKey && evidence.contextKey === FinanceService.getExamQuarterView()?.contextKey) {
            _triggerExamRender('exam-quarter-evidence');
            // Cancellation validates/initializes its checkpoint inside the receipt transaction.
        }
    });
}

function renderExamCancellationHistory(view, profiles, cell, branchName, money, setText) {
    const ledger = view?.ledger;
    setText('examRecordedAmount', view?.verifiedComplete ? money(ledger.recordedRevenue) : '—');
    setText('examCancelledAmount', view?.verifiedComplete ? money(ledger.cancelledAmount) : '—');
    const history = document.getElementById('examCancellationHistory');
    const historyBody = document.getElementById('examCancellationRows');
    if (history && historyBody) {
        const cancellations = ledger?.cancellations || [];
        history.hidden = cancellations.length === 0;
        if (historyBody.__examLedger !== ledger) {
            const list = document.createDocumentFragment();
            for (const item of cancellations) {
                const row = document.createElement('tr');
                row.dataset.examCancellationReceipt = item.id;
                const profile = profiles[item.profileId];
                cell(row, window.ProfileCanonicalStore?.resolveDisplayName?.(item.profileId, profile) || item.displayName);
                cell(row, branchName(item.branch));
                cell(row, item.id);
                cell(row, money(item.amount));
                cell(row, item.cancellation.reason);
                list.append(row);
            }
            historyBody.replaceChildren(list);
            historyBody.__examLedger = ledger;
        }
    }
}

function renderExamCancelAction(cell, profileId, receiptId, view) {
    if (!['admin','owner'].includes(String(window.userRole || '').toLowerCase())) return false;
    const record = view?.ledger?.byProfile?.[profileId];
    if (record?.id !== receiptId) return false;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-sm bg-rose-50 text-rose-800';
    button.textContent = 'Hủy ghi nhận';
    button.disabled = FinanceService.isExamCancellationPending(receiptId)
        || _examCancelConfirmations.has(_examCancelKey(view, receiptId));
    button.title = 'Hủy ghi nhận sau khi máy chủ xác minh phiếu gốc và claim';
    button.addEventListener('click', () => window.cancelExamPayment(receiptId, profileId, button));
    cell.append(button);
    return true;
}

function renderExamPaymentAction(cell, profileId, profile, payment, cancelled, view) {
    if (payment) {
        renderExamCancelAction(cell,profileId,payment.id,view);
        return;
    }
    // A cancelled historical receipt is not an active obligation. Keep the history
    // visible but allow Admin/Owner to collect the fee again.
    if (!['admin','owner'].includes(String(window.userRole || '').toLowerCase())) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-sm bg-blue-50 text-blue-700';
    button.textContent = '💰 Thu phí';
    button.disabled = !FinanceService.examCollectionAvailableForProfile(profileId, view);
    button.addEventListener('click', () => window.quickCollectExam(profileId, profile.branch));
    cell.append(button);
}

export async function confirmExamCancellation(txId, profileId, button) {
    const view = FinanceService.getExamQuarterView();
    const record = view?.ledger?.byProfile?.[profileId];
    if (!record || record.id !== txId) {
        if (['admin','owner'].includes(String(window.userRole || '').toLowerCase())) window.showToast('Phiếu lệ phí chưa đủ định danh để Hủy.');
        return false;
    }
    const key = _examCancelKey(view, txId);
    if (FinanceService.isExamCancellationPending(txId) || _examCancelConfirmations.has(key)) return false;
    const db = window.__store?.db, release = FinanceService.examExportRelease;
    const isCurrent = () => _isExamActive() && window.__store?.db === db && FinanceService.examExportRelease === release
        && FinanceService.getExamQuarterView()?.contextKey === view.contextKey;
    _examCancelConfirmations.add(key);
    if (button) button.disabled = true;
    let completed = false;
    try {
        if (!isCurrent()) return false;
        // UI freshness is not cancellation authority. The service re-reads the exact
        // receipt + active claim inside the Firestore transaction before any write.
        const profile = window.__store?.profiles?.[profileId];
        const name = window.ProfileCanonicalStore?.resolveDisplayName?.(profileId, profile) || record.displayName;
        const branch = window.getBranchNameDisplay?.(record.branch) || record.branch;
        const reason = window.prompt(`${name} · ${branch} · ${view.label}\nPhiếu ${txId} · ${record.amount.toLocaleString('vi-VN')} ₫\nHủy ghi nhận lệ phí và đăng ký của quý. Tiền đã thu và các khoản khác trên phiếu giữ nguyên.\n\nNhập lý do để xác nhận Hủy.`, '');
        if (reason === null || !isCurrent()) return false;
        const result = await FinanceService.cancelExamPayment({ receiptId: txId, profileId, period: view.period, reason, revision: record.paymentRevision || record.examWriteRevision || '', amount: record.amount });
        completed = result?.status === 'CANCELLED' || result?.status === 'ALREADY_CANCELLED';
        if (isCurrent()) {
            window.showToast(result.status === 'CANCELLED'
                ? '✅ Đã hủy ghi nhận lệ phí. Võ sinh đã trở lại trạng thái chưa đóng phí.'
                : 'Phiếu này đã hủy ghi nhận; đang cập nhật trạng thái chưa đóng phí.');
            window.requestExamQuarterRefresh?.('exam-cancellation-ui-ack', { refresh:true, afterCommit:true });
        }
        return completed;
    } catch (error) {
        if (isCurrent() && error?.code !== 'finance/write-context-stale') {
            const code = String(error?.code || '');
            window.showToast(code.startsWith('exam/') ? error.message : code.endsWith('permission-denied')
                ? 'Tài khoản hoặc phiếu chưa được máy chủ cho phép Hủy. Kiểm tra phiên bản Rules.' : 'Chưa xác nhận được Hủy lệ phí từ máy chủ.');
        }
        return false;
    } finally {
        _examCancelConfirmations.delete(key);
        if (button?.isConnected && isCurrent()) {
            // Keep the old Hủy button disabled after a confirmed cancellation until the
            // quarter view re-renders. Re-enabling it here created a short window where
            // the operator could click Hủy twice against the stale pre-cancel row.
            button.disabled = completed || FinanceService.examCancellationCandidate(profileId)?.id !== txId;
        }
    }
}


export async function confirmExamCancellationDirect(txId, profileId, period, button, revision = '', amountHint = 0) {
    if (!['admin','owner'].includes(String(window.userRole || '').toLowerCase())) return false;
    const id = String(txId || '').trim(), pid = String(profileId || '').trim(), per = String(period || '').trim();
    if (!id || !pid || !/^\d{4}-Q[1-4]$/.test(per)) {
        window.showToast?.('Phiếu Thi đai chưa đủ định danh để Hủy.');
        return false;
    }
    const tx = (window.__store?.transactions || []).find(row => String(row?.id || '') === id) || {};
    const display = tx.studentName || tx.profileName || tx.description || pid;
    const amount = Number(amountHint || tx.examAmount || (tx.type === 'Lệ phí thi' ? tx.amount : 0) || 0);
    const reason = window.prompt(`Hủy ghi nhận lệ phí thi\nVõ sinh: ${display}\nPhiếu: ${id}${amount > 0 ? `\nLệ phí thi: ${amount.toLocaleString('vi-VN')} ₫` : ''}\n\nNhập lý do Hủy:`, '');
    if (reason === null) return false;
    if (button) button.disabled = true;
    let completed = false;
    try {
        const result = await FinanceService.cancelExamPayment({ receiptId:id, profileId:pid, period:per, reason, revision, amount: Number(amountHint || amount || 0) });
        completed = result?.status === 'CANCELLED' || result?.status === 'ALREADY_CANCELLED';
        if (completed) {
            window.showToast?.('✅ Đã hủy ghi nhận lệ phí thi. Võ sinh trở lại trạng thái chưa đóng phí.');
            window.requestExamQuarterRefresh?.('exam-cancellation-finance-tab', { refresh:true, afterCommit:true });
            window.invalidateList?.('tx.txList', 'exam-cancellation-finance-tab');
            window.invalidateDashboard?.('exam-cancellation-finance-tab');
            window.scheduleRender?.('exam-cancellation-finance-tab');
        }
        return completed;
    } catch (error) {
        const code = String(error?.code || '');
        window.showToast?.(code.startsWith('exam/') ? error.message
            : code.endsWith('permission-denied') ? 'Firestore Rules chưa cho phép Hủy phiếu này.'
            : 'Không Hủy được lệ phí thi. Dữ liệu chưa bị thay đổi.');
        return false;
    } finally {
        if (button?.isConnected) button.disabled = completed === true;
    }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.ExamCancellationView = {
        renderHistory: renderExamCancellationHistory,
        renderAction: renderExamPaymentAction,
        renderCancelAction: renderExamCancelAction,
        confirm: confirmExamCancellation,
        confirmDirect: confirmExamCancellationDirect,
    };
    window.ExamRoster = ExamRoster;
    window.requestExamQuarterRefresh = requestExamQuarterRefresh;
    window.examQuarterForMonth = month => FinanceService.examQuarterForMonth(month);
    window.addEventListener('app:context-ready', () => requestExamQuarterRefresh('exam-context-ready'));
    const renderConnectivity = () => _triggerExamRender('exam-connectivity');
    window.addEventListener('offline', renderConnectivity);
    window.addEventListener('online', renderConnectivity);
    globalThis.document?.addEventListener?.('visibilitychange', () => {
        if (!_deferredExamRetry || document.visibilityState !== 'visible') return;
        const interrupted = _deferredExamRetry;
        _deferredExamRetry = null;
        if (FinanceService.getExamQuarterView() === interrupted) {
            requestExamQuarterRefresh('exam-visible-after-sdk-drain', { refresh:true, afterDrain:true });
        }
    });
}
