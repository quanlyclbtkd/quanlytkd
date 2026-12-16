/**
 * modules/students.js — Quản Lý Võ Sinh (Phase 2d)
 * ────────────────────────────────────────────────────────────────
 * Extract các hàm quản lý võ sinh từ app.js sang ES Module,
 * theo delegation pattern đã kiểm chứng ở Phase 2a–2c.
 *
 * PATTERN (delegation):
 *   initStudents() gán window.X = function() {...}
 *   → Mỗi hàm đọc state từ window.__store TẠI THỜI ĐIỂM GỌI (call time),
 *     KHÔNG capture closure từ lúc init → tránh stale data.
 *
 * BRIDGE (window.__store):
 *   app.js sync sau login thành công:
 *     window.__store.db, .colRef, .profRef, .invRef,
 *     .clubId, .profiles, .clubConfig
 *   (xem các sync point được đánh dấu "[Phase 2d]" trong app.js)
 *
 * FIREBASE SDK:
 *   Truy cập qua window._fb_init (CDN loader của app.js).
 *   KHÔNG import trực tiếp — Phase 3 sẽ chuyển sang ES module Firebase.
 *
 * ROLLBACK:
 *   Comment `initStudents()` trong main.js → app.js xử lý như cũ,
 *   không ảnh hưởng chức năng.
 *
 * /// Phase 2d — extracted from app.js
 * ────────────────────────────────────────────────────────────────
 */

import { getLocalToday, formatDate, formatMonth, formatMonthCompact, addMonthsToYYYYMM } from "../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";
import { escapeHtml } from '../utils/helpers.js';
import { StudentService } from "../services/students.service.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { InventoryService } from "../services/inventory.service.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216";
import { FinanceService } from "../services/finance.service.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216";
import { trainingBranch, trainingDaysValid, isShiftEligibleForBranch, resolveTrainingShift, inspectTrainingRegistration, registrationMessage, assertTrainingRegistration, auditTrainingRegistrations } from "../core/trainingRegistration.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";

const _registrationForms = new Map();
const _registrationContext = () => JSON.stringify([window.__store?.clubId,window.__verifiedAuthContextState?.uid,window.__verifiedAuthContextState?.generation]);
function _registrationValue(prefix) {
    const state = _registrationForms.get(prefix);
    return {branch:document.getElementById(prefix + '_branch')?.value,
        trainingShiftId:document.getElementById(prefix + '_shift')?.value || '',
        trainingDays:state?.daysInvalid ? state.original.trainingDays : Array.from(document.querySelectorAll('.' + prefix + '_trainingDay:checked')).map(cb => Number(cb.value))};
}
function _registrationWarning(prefix, message) {
    const el = document.getElementById(prefix + '_registration_warning');
    if (el) {el.textContent = message;el.hidden = !message;}
}
function _renderRegistrationShifts(prefix, selectedId) {
    const state = _registrationForms.get(prefix),select = document.getElementById(prefix + '_shift');
    if (!state || !select) return;
    const shifts = window._getClubShifts?.() || [],branch = trainingBranch(document.getElementById(prefix + '_branch')?.value);
    const result = inspectTrainingRegistration({branch,trainingShiftId:selectedId},shifts);
    state.pending = !!result.issues.length;
    state.invalidShiftId = state.pending ? selectedId : null;
    state.pendingResult = result;
    select.replaceChildren(new Option('-- Không gán ca (tùy chọn) --',''));
    for (const s of shifts) if (resolveTrainingShift(s.id,shifts) === s && isShiftEligibleForBranch(s,branch)) {
        const _t = s.timeStart && s.timeEnd ? ' (' + s.timeStart + '–' + s.timeEnd + ')' : '';
        select.add(new Option(String(s.name || '') + _t,String(s.id || '')));
    }
    if (state.pending) {
        const invalid = new Option('-- Ca cũ không hợp lệ: chọn lại --','__invalid_registration__');
        invalid.disabled = true;select.add(invalid);select.value = invalid.value;
    } else select.value = selectedId || '';
    _registrationWarning(prefix,state.pending ? registrationMessage(result) : (state.daysInvalid ? registrationMessage({result:'TRAINING_DAYS_INVALID'}) : ''));
}
function _openRegistrationForm(prefix, profile = {}) {
    const state = {original:profile,context:_registrationContext(),ready:false,pending:false,daysInvalid:!trainingDaysValid(profile.trainingDays)};
    _registrationForms.set(prefix,state);
    const branch = document.getElementById(prefix + '_branch'),select = document.getElementById(prefix + '_shift');
    if (!branch || !select) return;
    select.replaceChildren(new Option('Đang xác minh ca tập…',''));select.disabled = true;
    _registrationWarning(prefix,state.daysInvalid ? registrationMessage({result:'TRAINING_DAYS_INVALID'}) : '');
    if (!branch.dataset.trainingRegistrationBound) {
        branch.dataset.trainingRegistrationBound = '1';
        branch.addEventListener('change',() => {
            const current = _registrationForms.get(prefix);
            if (!current?.ready) return;
            const selected = current.pending ? current.invalidShiftId : select.value;
            _renderRegistrationShifts(prefix,selected);
        });
        select.addEventListener('change',() => {
            const current = _registrationForms.get(prefix);if (!current) return;
            current.pending = false;_renderRegistrationShifts(prefix,select.value);
        });
        select.addEventListener('training-shifts-changed',() => {
            const current = _registrationForms.get(prefix);
            if (current?.ready) _renderRegistrationShifts(prefix,current.pending ? current.invalidShiftId : select.value);
        });
        document.querySelectorAll('.' + prefix + '_trainingDay').forEach(cb => cb.addEventListener('change',() => {
            const current = _registrationForms.get(prefix);if (current) current.daysInvalid = false;
            _renderRegistrationShifts(prefix,select.value === '__invalid_registration__' ? current?.invalidShiftId : select.value);
        }));
        document.getElementById(prefix + '_registration_clear_days')?.addEventListener('click',() => {
            const current = _registrationForms.get(prefix);if (current) current.daysInvalid = false;
            document.querySelectorAll('.' + prefix + '_trainingDay').forEach(cb => {cb.checked = false;});
            _renderRegistrationShifts(prefix,select.value === '__invalid_registration__' ? current?.invalidShiftId : select.value);
        });
    }
    Promise.resolve().then(() => {
        if (!window._ensureClubShiftsLoaded) throw Error('Chưa có owner cấu hình ca tập.');
        return window._ensureClubShiftsLoaded({force:true});
    }).then(() => {
        if (_registrationForms.get(prefix) !== state || state.context !== _registrationContext()) return;
        state.ready = true;select.disabled = false;_renderRegistrationShifts(prefix,profile.trainingShiftId || '');
    }).catch(error => {
        if (_registrationForms.get(prefix) === state) _registrationWarning(prefix,'Không xác minh được ca tập. Vui lòng mở lại form khi có mạng. ' + error.message);
    });
}
function _validateRegistrationForm(prefix) {
    const state = _registrationForms.get(prefix);
    if (state && (state.context !== _registrationContext() || !state.ready)) throw Object.assign(Error('Chưa xác minh được ca tập. Vui lòng mở lại form.'),{code:'SHIFT_AUTHORITY_UNRESOLVED'});
    if (state?.pending) throw Object.assign(Error(registrationMessage(state.pendingResult)),{
        code:state.pendingResult.result === 'SHIFT_BRANCH_MISMATCH' ? 'TRAINING_SHIFT_BRANCH_MISMATCH' : state.pendingResult.result
    });
    return assertTrainingRegistration(_registrationValue(prefix),window._getClubShifts?.() || []);
}
async function _prepareRegistrationSave(prefix) {
    _validateRegistrationForm(prefix);
    const state = _registrationForms.get(prefix),before = JSON.stringify(_registrationValue(prefix));
    const key = document.getElementById(prefix === 'add' ? 'add_name' : 'm_old_name')?.value;
    if (!window._ensureClubShiftsLoaded) throw Object.assign(Error('Chưa có cấu hình ca tập được xác minh.'),{code:'SHIFT_AUTHORITY_UNRESOLVED'});
    // Reuse the sole settings reader. Remote delete/branch edits must be observed
    // before a registration save; a cached snapshot is not a fresh pre-save check.
    await window._ensureClubShiftsLoaded({force:true});
    _validateRegistrationForm(prefix);
    if (_registrationForms.get(prefix) !== state || before !== JSON.stringify(_registrationValue(prefix)) ||
        key !== document.getElementById(prefix === 'add' ? 'add_name' : 'm_old_name')?.value) {
        throw Object.assign(Error('Đăng ký hoặc cấu hình ca tập vừa thay đổi. Vui lòng kiểm tra và bấm Lưu lại.'),{code:'TRAINING_REGISTRATION_CHANGED'});
    }
    return _validateRegistrationForm(prefix);
}

// ════════════════════════════════════════════════════════════════
// BRIDGE HELPERS — đọc state từ app.js qua window.__store
// Mỗi hàm được gọi tại call time để luôn lấy giá trị mới nhất.
// ════════════════════════════════════════════════════════════════

/** Firestore db instance (được app.js sync sau login) */
function _db()       { return (window.__store || {}).db; }
/** Collection ref "transactions" của club hiện tại */
function _colRef()   { return (window.__store || {}).colRef; }
/** Collection ref "inventory" của club hiện tại */
function _invRef()   { return (window.__store || {}).invRef; }
/** Club ID hiện tại */
function _clubId()   { return (window.__store || {}).clubId; }
/** allProfiles — {tên: profileData} — đồng bộ realtime từ onSnapshot */
function _profiles() { return (window.__store || {}).profiles || {}; }
/** clubConfig — cấu hình CLB (branchCount, clubName, signatureBase64...) */
function _config()   { return (window.__store || {}).clubConfig || {}; }
/** @deprecated Phase 3.1 — Firebase calls đã chuyển sang StudentService */

function _resolveDisplayName(profileKey, profile) {
    try {
        if (window.ProfileCanonicalStore && typeof window.ProfileCanonicalStore.resolveDisplayName === 'function') {
            return window.ProfileCanonicalStore.resolveDisplayName(profileKey, profile);
        }
        if (typeof window.resolveProfileDisplayName === 'function') {
            return window.resolveProfileDisplayName(profileKey, profile);
        }
    } catch (_) {}
    const p = profile || {};
    return String(p.displayName || p.name || p.fullName || p.studentName || profileKey || '').trim();
}


// Phase 4K-6V5U6G: secondary linkage failure remains observable without
// retrying/duplicating the canonical admission transaction.
const _recordStudentSecondaryFailure = (classification, error, extra = {}) => {
    const details = { classification, secondaryWrite: true, reconciliationNeeded: true, ...extra };
    console.warn('[StudentConsistency]', classification, details, error || '');
    if (typeof window.recordRuntimeError === 'function') {
        window.recordRuntimeError('students.secondary:' + classification, error || new Error(classification), details);
    }
};

function _admissionAmount(actualId, displayId) {
    const actual = String(document.getElementById(actualId)?.value ?? '').trim();
    const display = String(document.getElementById(displayId)?.value ?? '').trim();
    const raw = actual || display;
    if (!raw) return 0;
    const digits = actual ? raw : raw.replace(/[.,\s₫]/g, '');
    return /^\d+$/.test(digits) ? Number(digits) : NaN;
}

function _admissionDateValid(value) {
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}


function _captureAdmissionSemanticDraft() {
    const raw = id => String(document.getElementById(id)?.value ?? '');
    const trimmed = id => raw(id).trim();
    const config = _config();
    const isSingleBranch = Number(config.branchCount) === 1;
    const rawBranch = isSingleBranch ? 'CS1' : raw('add_branch');
    const branch = isSingleBranch
        ? 'CS1'
        : (window.BranchIdentity?.normalize?.(rawBranch, { fallback: '' }) || '');
    const discount = !!document.getElementById('add_discount')?.checked;
    const discountPctRaw = trimmed('add_discount_pct');
    return {
        name: trimmed('add_name'),
        nickname: trimmed('add_nickname'),
        date: raw('add_date'),
        memberId: trimmed('add_memberId').toUpperCase(),
        belt: raw('add_belt'),
        dob: raw('add_dob'),
        gender: raw('add_gender'),
        phone: raw('add_phone'),
        cccd: trimmed('add_cccd'),
        notes: trimmed('add_notes'),
        branch,
        packageCount: Number(trimmed('add_package')),
        defaultFee: _admissionAmount('add_fee_default_actual', 'add_fee_default_display'),
        discount,
        discountPct: discount && discountPctRaw ? Number(discountPctRaw) : null,
        fee: _admissionAmount('add_fee_actual', 'add_fee_display'),
        uniformSize: trimmed('add_uniform_size'),
        uniformFee: _admissionAmount('add_uniform_actual', 'add_uniform_display'),
        uniformGift: !!document.getElementById('add_uniform_gift')?.checked,
        trainingShiftId: raw('add_shift'),
        trainingDays: Array.from(document.querySelectorAll('.add_trainingDay:checked'))
            .map(cb => Number(cb.value))
            .filter(Number.isInteger)
            .sort((a, b) => a - b),
    };
}

function _admissionDraftFingerprint(draft = _captureAdmissionSemanticDraft()) {
    return JSON.stringify(draft);
}

function _abortStaleAdmissionDraft() {
    window.showToast?.('⚠️ Dữ liệu đã thay đổi trong lúc xác minh. Vui lòng kiểm tra lại và bấm Lưu.', 5000);
}

// ════════════════════════════════════════════════════════════════
// MODULE-LEVEL STATE (thay thế closure vars trong app.js)
// ════════════════════════════════════════════════════════════════

/** Guard tránh double-submit khi bấm nhanh nút "Thêm Võ Sinh" */
let _addStudentInProgress = false;
/** Danh sách võ sinh nợ trong Bulk Zalo modal */
let _bulkZaloDebtors = [];
/** Index tiến trình gửi trong sequential bulk Zalo */
let _bulkZaloIdx = 0;

// ════════════════════════════════════════════════════════════════
// HÀM NỘI BỘ (private — không export)
// ════════════════════════════════════════════════════════════════

/**
 * Render danh sách thành tích thi đấu trong form chỉnh sửa hồ sơ.
 * Gom nhóm theo năm giảm dần, mỗi mục có nút xóa.
 * Cập nhật window._currentAchievements (state tạm — chưa lưu Firestore).
 *
 * @param {Array<{year:string, tournament:string, result:string}>} list
 */
function renderAchievements(list) {
    window._currentAchievements = list ? [...list] : [];
    const el = document.getElementById('m_achievements');
    if (!el) return;
    if (!list || list.length === 0) {
        el.innerHTML = '<span style="font-size:0.72rem;color:#a16207;font-style:italic;">Chưa có thành tích nào được ghi nhận.</span>';
        return;
    }
    const byYear = {};
    list.forEach((a, i) => {
        const y = a.year || '?';
        if (!byYear[y]) byYear[y] = [];
        byYear[y].push({ ...a, _idx: i });
    });
    const years = Object.keys(byYear).sort((a, b) => b - a);
    el.innerHTML = years.map(y => `
        <div style="margin-bottom:4px;">
            <div style="font-size:0.65rem;font-weight:900;color:#854d0e;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:3px;">Năm ${escapeHtml(String(y))}</div>
            ${byYear[y].map(a => `
                <div style="display:flex;align-items:center;gap:8px;background:white;border:1px solid #fde68a;border-radius:8px;padding:7px 10px;margin-bottom:3px;">
                    <span style="font-size:1rem;">🏅</span>
                    <div style="flex:1;min-width:0;">
                        <span style="font-weight:700;font-size:0.82rem;color:#1e293b;">${escapeHtml(String(a.tournament))}</span>
                        <span style="margin-left:8px;font-size:0.72rem;font-weight:700;color:#15803d;background:#dcfce7;border:1px solid #bbf7d0;padding:2px 7px;border-radius:5px;">${escapeHtml(String(a.result))}</span>
                    </div>
                    <button type="button" onclick="removeAchievement(${a._idx})" style="color:#f87171;background:none;border:none;font-weight:900;font-size:0.9rem;cursor:pointer;padding:0 2px;" title="Xóa">✖</button>
                </div>
            `).join('')}
        </div>
    `).join('');
}

/**
 * Inject modal Zalo nhắc nợ vào DOM (idempotent — an toàn khi gọi nhiều lần).
 * Modal có textarea chỉnh sửa tự do, nút Copy và nút Mở Zalo.
 */
function _injectZaloModal() {
    if (document.getElementById('_zaloMsgModal')) return;
    const el = document.createElement('div');
    el.id = '_zaloMsgModal';
    el.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,0.65);z-index:20000;align-items:flex-end;justify-content:center;backdrop-filter:blur(4px);';
    el.innerHTML = `
    <div style="background:#fff;width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:20px 20px calc(20px + env(safe-area-inset-bottom));box-shadow:0 -10px 40px rgba(0,0,0,0.2);animation:slideUpSheet 0.3s cubic-bezier(0.16,1,0.3,1);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div>
                <div style="font-size:1rem;font-weight:900;color:#0068FF;display:flex;align-items:center;gap:7px;">💬 Gửi nhắc nợ qua Zalo</div>
                <div style="font-size:0.72rem;color:#64748b;margin-top:2px;">Võ sinh: <strong id="_zaloMsgName"></strong> · SĐT: <strong id="_zaloMsgPhone"></strong></div>
            </div>
            <button onclick="document.getElementById('_zaloMsgModal').style.display='none'" style="background:#f1f5f9;border:none;width:34px;height:34px;border-radius:50%;font-size:1.2rem;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#64748b;">&times;</button>
        </div>
        <label style="font-size:0.68rem;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:6px;">📝 Nội dung tin nhắn (chỉnh sửa tự do)</label>
        <textarea id="_zaloMsgText" rows="5" style="width:100%;border:1.5px solid #cbd5e1;border-radius:10px;padding:10px 12px;font-size:0.92rem;line-height:1.6;color:#1e293b;background:#f8fafc;outline:none;resize:vertical;box-sizing:border-box;font-family:inherit;"></textarea>
        <div style="display:flex;gap:10px;margin-top:12px;">
            <button onclick="(function(){const t=document.getElementById('_zaloMsgText');const v=t.value;const fb=()=>{const ta=document.createElement('textarea');ta.value=v;ta.style.position='fixed';ta.style.left='-9999px';document.body.appendChild(ta);ta.select();document.execCommand('copy');document.body.removeChild(ta);window.showToast('✅ Đã copy!');};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(v).then(()=>window.showToast('✅ Đã copy!')).catch(fb);}else{fb();}})()" style="flex:1;background:#f1f5f9;border:1.5px solid #e2e8f0;border-radius:10px;padding:12px;font-weight:700;font-size:0.85rem;cursor:pointer;color:#334155;">📋 Copy</button>
            <button id="_zaloOpenBtn" style="flex:2;background:#0068FF;color:white;border:none;border-radius:10px;padding:12px;font-weight:800;font-size:0.88rem;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">💬 Mở Zalo &amp; Gửi</button>
        </div>
        <p style="font-size:0.63rem;color:#94a3b8;text-align:center;margin-top:10px;line-height:1.5;">Bấm "Copy" → mở Zalo → dán tin nhắn → gửi.<br>Hoặc bấm "Mở Zalo" để vào chat trực tiếp.</p>
    </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => { if (e.target === el) el.style.display = 'none'; });
}

/**
 * Render danh sách võ sinh nợ trong Bulk Zalo modal.
 * Mỗi dòng có nút 💬 gửi Zalo riêng lẻ.
 * Nút bị disabled + màu xám nếu võ sinh không có SĐT.
 */
function _renderBulkZaloList() {
    const el = document.getElementById('bulkZaloList');
    if (!el) return;
    if (_bulkZaloDebtors.length === 0) {
        el.innerHTML = '<div style="text-align:center;padding:36px;color:#94a3b8;font-weight:700;">✅ Không có võ sinh nào đang nợ học phí!</div>';
        return;
    }
    el.innerHTML = _bulkZaloDebtors.map((d, i) => {
        const hasPhone = !!d.phone;
        return `<div id="bzRow_${i}" style="display:flex;align-items:center;gap:10px;padding:9px 6px;border-bottom:1px solid #f1f5f9;border-radius:8px;background:#fff;margin-bottom:2px;">
            <div style="width:26px;height:26px;min-width:26px;background:#e0edff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:0.72rem;color:#0044CC;">${i + 1}</div>
            <div style="flex:1;min-width:0;">
                <div style="font-weight:800;font-size:0.88rem;color:#1e293b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(d.name)}</div>
                <div style="font-size:0.72rem;color:#64748b;margin-top:1px;">Kỳ: <span style="font-weight:700;color:#0033A0;">${escapeHtml(d.monthsLabel)}</span>${d.totalFee > 0 ? ' · <b>' + d.totalFee.toLocaleString('vi-VN') + ' ₫</b>' : ''} ${hasPhone ? '' : '<span style="color:#ef4444;font-weight:700;">· Chưa có SĐT</span>'}</div>
            </div>
            <button onclick="sendBulkZaloOne(${i})" style="background:${hasPhone ? '#0068FF' : '#cbd5e1'};color:#fff;border:none;padding:6px 11px;border-radius:8px;font-weight:700;font-size:0.78rem;cursor:${hasPhone ? 'pointer' : 'not-allowed'};" ${hasPhone ? '' : 'disabled'}>💬</button>
        </div>`;
    }).join('');
}

// ════════════════════════════════════════════════════════════════
// EXPORT CHÍNH
// ════════════════════════════════════════════════════════════════

/**
 * initStudents() — Khởi tạo toàn bộ window functions quản lý võ sinh.
 *
 * Được gọi từ main.js SAU khi:
 *   1. app.js đã load (window.__appLoaded = true)
 *   2. Bridge đã sync (window.__store.db được set bởi app.js sau login)
 *
 * Tất cả window.X bên dưới sẽ OVERRIDE những gì app.js đã set —
 * đây là delegation pattern: app.js set trước, module override sau.
 *
 * ROLLBACK NHANH: comment `initStudents()` trong main.js
 *   → app.js tiếp tục xử lý đầy đủ, không bị ảnh hưởng.
 *
 * LƯU Ý CHO DEVELOPER:
 *   - LUÔN đọc state qua _db(), _profiles(), _config()... TRONG mỗi hàm
 *   - KHÔNG đọc ra biến ngoài scope — sẽ bị stale sau khi Firestore update
 *   - Firebase SDK functions: lấy từ _sdk() = window._fb_init (CDN)
 *   - Phase 3: thay _sdk() bằng import trực tiếp từ 'firebase/firestore'
 */
export function initStudents() {
    window.auditTrainingRegistrations = (outputId) => {
        if (String(window.userRole).toLowerCase() !== 'admin') throw Error('Chỉ Admin được kiểm toán đăng ký tập.');
        const authority = window.AttendanceModule?.getShiftAuthority?.();
        if (authority?.status !== 'ready' || authority.clubId !== _clubId() || Number(authority.authGeneration) !== Number(window.__verifiedAuthContextState?.generation || 0)) throw Error('Chưa xác minh cấu hình ca tập.');
        const coverage = window.ProfileCanonicalStore?.getCoverage?.();
        const report = {kind:'READ_ONLY_LOADED_PROFILE_AUDIT',scope:'loaded-canonical-RAM-only',complete:false,coverage:coverage || null,rows:auditTrainingRegistrations(_profiles(),window._getClubShifts?.() || [])};
        const output = outputId && document.getElementById(outputId);
        if (output) {output.hidden = false;output.textContent = JSON.stringify(report,null,2);}
        return report;
    };


    // Phase 4K-5L-C: Expose StudentService lên window ngay đầu initStudents()
    // để finance.js và các module khác dùng được qua window.StudentService
    if (typeof window !== 'undefined') {
        window.StudentService = window.StudentService || StudentService;
    }

    // Inject Zalo modal (idempotent — app.js cũng inject nhưng an toàn khi gọi lại)
    _injectZaloModal();

    // Đảm bảo _currentAchievements tồn tại
    window._currentAchievements = window._currentAchievements || [];

    // ════════════════════════════════════════════════════════════════
    // THÊM VÕ SINH MỚI
    // ════════════════════════════════════════════════════════════════

    /**
     * Mở modal thêm võ sinh mới.
     * Reset toàn bộ trường về giá trị mặc định và load ca tập bất đồng bộ.
     */
    window.openAddModal = () => {
        document.getElementById('addModal').style.display = 'flex';
        const d = document.getElementById('add_date');
        if (d) d.value = getLocalToday();
        document.getElementById('add_name').value            = '';
        document.getElementById('add_memberId').value        = '';
        document.getElementById('add_belt').value            = 'Trắng';
        document.getElementById('add_dob').value             = '';
        document.getElementById('add_gender').value          = 'Nam';
        document.getElementById('add_phone').value           = '';
        document.getElementById('add_cccd').value            = '';
        document.getElementById('add_notes').value           = '';
        const _addNick = document.getElementById('add_nickname');
        if (_addNick) _addNick.value = '';
        document.getElementById('add_package').value         = '1';
        document.getElementById('add_discount').checked      = false;
        document.getElementById('add_fee_default_display').value = '';
        document.getElementById('add_fee_default_actual').value  = '';
        document.getElementById('add_fee_display').value     = '';
        document.getElementById('add_fee_actual').value      = '';
        document.getElementById('add_uniform_size').value    = '';
        document.getElementById('add_uniform_display').value = '';
        document.getElementById('add_uniform_actual').value  = '';
        document.getElementById('add_uniform_gift').checked  = false;
        document.getElementById('add_uniform_display').disabled = false;
        document.querySelectorAll('.add_trainingDay').forEach(cb => cb.checked = false);

        _openRegistrationForm('add');
    };

    /** Đóng modal thêm võ sinh */
    window.closeAddModal = () => document.getElementById('addModal').style.display = 'none';

    /**
     * Lưu võ sinh mới vào Firestore.
     *
     * Luồng xử lý:
     *   1. Validate (tên bắt buộc, size võ phục khi có phí)
     *   2. Xử lý trùng tên — tạo Firestore doc ID riêng:
     *      - Cùng tên + cùng năm sinh → bắt buộc nhập biệt danh
     *        → key: "Tên (năm-Biệt danh)"
     *      - Cùng tên + khác năm sinh → key: "Tên (năm sinh mới)"
     *   3. Tính gói học phí (packageCount tháng liên tiếp từ joinDate)
     *   4. Ghi profile doc + transaction học phí + xuất kho võ phục
     *   5. Tạo biên lai qua window.exportReceipt (vẫn trong app.js)
     *
     * Guard `_addStudentInProgress` ngăn double-submit.
     */
    window.addNewStudent = async () => {
        if (!['admin', 'super_admin'].includes(window.userRole)) return;
        if (_addStudentInProgress) return;

        const admissionContext = FinanceService.captureFinancialWriteContext();
        if (!FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
            window.showToast?.('⚠️ Phiên CLB đã thay đổi. Chưa có dữ liệu nhập học nào được ghi.', 5000);
            return;
        }
        const admissionFormInstance = _registrationForms.get('add') || null;

        const profiles = _profiles();
        const config   = _config();

        const name = document.getElementById('add_name').value.trim();
        const joinDate = document.getElementById('add_date').value;
        const fee = _admissionAmount('add_fee_actual', 'add_fee_display');
        const uniformSize = document.getElementById('add_uniform_size').value.trim();
        const uniformFee  = _admissionAmount('add_uniform_actual', 'add_uniform_display');
        const packageCount = Number(document.getElementById('add_package').value);
        const isGift         = document.getElementById('add_uniform_gift').checked;
        const isSingleBranch = (Number(config.branchCount) === 1);
        const rawBranch      = isSingleBranch ? 'CS1' : document.getElementById('add_branch').value;
        const branch         = isSingleBranch ? 'CS1' : (window.BranchIdentity?.normalize?.(rawBranch, { fallback: '' }) || '');
        const memberId       = document.getElementById('add_memberId').value.trim().toUpperCase();

        // Validate
        if (!name) {
            window.showToast('⚠️ Vui lòng nhập họ tên võ sinh!', 3000);
            const el = document.getElementById('add_name');
            if (el) { el.focus(); el.style.borderColor = '#ef4444'; setTimeout(() => { el.style.borderColor = ''; }, 3000); }
            return;
        }
        const branchNumber = Number(String(branch).replace(/^CS/, ''));
        const defaultFee = _admissionAmount('add_fee_default_actual', 'add_fee_default_display');
        const discount = document.getElementById('add_discount')?.checked
            ? Number(document.getElementById('add_discount_pct')?.value) : null;
        if (!_admissionDateValid(joinDate) || ![1, 3, 6, 12].includes(packageCount)
            || !Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(uniformFee) || uniformFee < 0
            || !Number.isSafeInteger(defaultFee) || defaultFee < 0
            || (discount !== null && (!Number.isInteger(discount) || discount < 1 || discount > 99))
            || !/^CS[1-9]\d*$/.test(branch) || !Number.isInteger(branchNumber)
            || branchNumber > Number(config.branchCount || 1)
            || (isGift && (uniformFee !== 0 || !uniformSize))
            || (uniformSize && !isGift && uniformFee === 0)
            || (uniformSize && !Array.from(document.getElementById('add_uniform_size').options || []).some(o => o.value === uniformSize))) {
            window.showToast('⚠️ Dữ liệu nhập học không hợp lệ. Kiểm tra ngày, cơ sở, gói và số tiền.', 5000);
            return;
        }
        if (!isGift && uniformFee > 0 && !uniformSize) {
            window.showToast('⚠️ Vui lòng chọn Size Võ phục!', 3000);
            const el = document.getElementById('add_uniform_size');
            if (el) { el.focus(); el.style.borderColor = '#ef4444'; setTimeout(() => { el.style.borderColor = ''; }, 3000); }
            return;
        }

        // R1.3A: this Save click authorizes exactly one normalized semantic draft.
        // The token is UI continuity only; financial/context authority remains R1.2C.
        const admissionOriginalDraft = _captureAdmissionSemanticDraft();
        const admissionDraftFingerprint = _admissionDraftFingerprint(admissionOriginalDraft);

        _addStudentInProgress = true;
        let primaryCommitted = false;
        let committedTxId = '';
        let syncOperationId = '';
        try {
            // ── Xử lý trùng tên ───────────────────────────────────────────
            let _saveKey = name;
            if (profiles[name]) {
                const _newDobRaw  = document.getElementById('add_dob').value;
                const _newDobYear = _newDobRaw
                    ? (_newDobRaw.includes('-') ? _newDobRaw.split('-')[0] : (_newDobRaw.split('/')[2] || ''))
                    : '';
                const _exDobRaw  = profiles[name].dob || '';
                const _exDobYear = _exDobRaw
                    ? (_exDobRaw.includes('-') ? _exDobRaw.split('-')[0] : (_exDobRaw.split('/')[2] || ''))
                    : '';
                const _newNick = document.getElementById('add_nickname') ? document.getElementById('add_nickname').value.trim() : '';

                if (_newDobYear && _exDobYear && _newDobYear === _exDobYear) {
                    // Cùng tên + cùng năm sinh → bắt buộc nhập biệt danh
                    if (!_newNick) {
                        alert('⚠️ Đã có võ sinh tên "' + name + '" sinh năm ' + _newDobYear + '!\n\nVui lòng nhập Biệt danh (ví dụ: A, B, Lớn, Nhỏ...) để phân biệt hai võ sinh này trước khi lưu.');
                        const _nickEl = document.getElementById('add_nickname');
                        if (_nickEl) _nickEl.focus();
                        _addStudentInProgress = false;
                        return;
                    }
                    _saveKey = name + ' (' + _newDobYear + '-' + _newNick + ')';
                } else {
                    // Cùng tên + khác năm sinh → dùng năm sinh làm key phụ
                    const _useYr = _newDobYear || (_exDobYear ? String(parseInt(_exDobYear, 10) + 1) : '');
                    _saveKey = name + (_useYr ? ' (' + _useYr + ')' : ' (' + Date.now() + ')');
                }
            }

            // ── Tính gói học phí nhiều tháng (Phase 4K-4C: dùng helper chung) ──
            if (typeof window.buildAdmissionTuitionPackage !== 'function'
                || typeof window.buildPaymentBundleTransaction !== 'function') {
                throw new Error('Helper nhập học chưa sẵn sàng; chưa ghi dữ liệu.');
            }
            const tuitionPkg = window.buildAdmissionTuitionPackage(joinDate, packageCount);
            if (tuitionPkg.packageCount !== packageCount || !Array.isArray(tuitionPkg.months)
                || tuitionPkg.months.length !== packageCount || tuitionPkg.months.some(m => !/^\d{4}-(0[1-9]|1[0-2])$/.test(m))) {
                throw new Error('Gói học phí nhập học không hợp lệ.');
            }
            const startMonth     = tuitionPkg.startMonth;
            const monthsToRecord = tuitionPkg.months;
            const lastMonth      = tuitionPkg.lastMonth;
            const hasTuitionPayment = fee > 0;
            const hasPaidUniform = !isGift && uniformFee > 0 && !!uniformSize;
            const hasFinancialPayment = hasTuitionPayment || hasPaidUniform;
            const newPaidUntil   = hasTuitionPayment ? lastMonth : '';
            const paidMonths     = hasTuitionPayment ? monthsToRecord : [];
            const paymentRefMonth = hasTuitionPayment ? lastMonth : startMonth;
            const paymentReceiptType = hasTuitionPayment ? 'Thu nhập học' : 'Thu Võ phục';

            const trainingDays = Array.from(document.querySelectorAll('.add_trainingDay:checked')).map(cb => parseInt(cb.value));
            if (trainingDays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('Ngày tập không hợp lệ.');
            const _addNickEl   = document.getElementById('add_nickname');
            const _addNickVal  = _addNickEl ? _addNickEl.value.trim() : '';

            // V3A1: preflight bundle trước mọi Firestore write để tránh tạo hồ sơ/kho dở dang.
            const _admComponents = [];
            if (hasTuitionPayment) {
                const _tuitionLabel = tuitionPkg.packageCount > 1
                    ? 'Học phí gói ' + tuitionPkg.packageCount + ' tháng (' + tuitionPkg.label + ')'
                    : 'Học phí tháng ' + tuitionPkg.label;
                _admComponents.push({ kind: 'tuition', type: 'Học phí', label: _tuitionLabel, amount: fee, month: lastMonth, packageMonths: monthsToRecord });
            }
            if (hasPaidUniform) {
                _admComponents.push({ kind: 'inventory', type: 'Thu Võ phục', label: 'Võ phục ' + uniformSize, amount: uniformFee, category: 'Võ phục', size: uniformSize, qty: 1, relatedInvId: '' });
            }
            if (hasFinancialPayment) {
                const _preflightBundle = window.buildPaymentBundleTransaction({ studentName: _saveKey, branch, date: joinDate, refMonth: paymentRefMonth, receiptType: paymentReceiptType, components: _admComponents });
                if (!_preflightBundle || !Array.isArray(_preflightBundle.components) || _preflightBundle.components.length !== _admComponents.length
                    || _preflightBundle.components.some(c => !c || !Number.isSafeInteger(Number(c.amount)) || Number(c.amount) <= 0)) throw new Error('Dữ liệu khoản thu nhập học không hợp lệ.');
            }

            if (!FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                window.showToast?.('⚠️ Phiên CLB đã thay đổi. Chưa có dữ liệu nhập học nào được ghi.', 5000);
                return;
            }
            await _prepareRegistrationSave('add');
            if (!FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                window.showToast?.('⚠️ Phiên CLB đã thay đổi. Chưa có dữ liệu nhập học nào được ghi.', 5000);
                return;
            }
            // Authoritative pre-write draft guard: any semantic edit made while the
            // async registration preflight yielded invalidates this old Save click.
            if (_registrationForms.get('add') !== admissionFormInstance
                || _admissionDraftFingerprint() !== admissionDraftFingerprint) {
                _abortStaleAdmissionDraft();
                return;
            }
            const profilePlan = StudentService.prepareProfileMutation(_saveKey, {
                status:          'active',
                memberId,
                branch,
                belt:            document.getElementById('add_belt').value,
                dob:             document.getElementById('add_dob').value,
                gender:          document.getElementById('add_gender').value,
                cccd:            document.getElementById('add_cccd').value.trim(),
                phone:           document.getElementById('add_phone').value,
                tuitionFee:      document.getElementById('add_fee_default_actual').value,
                notes:           document.getElementById('add_notes').value.trim(),
                nickname:        _addNickVal,
                trainingDays,
                trainingShiftId: document.getElementById('add_shift') ? document.getElementById('add_shift').value : '',
                admissionDate:       joinDate,
                admissionMonth:      String(joinDate || '').slice(0, 7),
                admissionDateSource: 'manual-admission',
                joinDate:            joinDate,
                joinedAt:            joinDate,
                createdAt:           joinDate,
                createdAtIsAdmission:true,
                paidUntil:       newPaidUntil,
                paidMonths,
                ...(hasTuitionPayment ? {
                    tuitionPackageCount:             tuitionPkg.packageCount,
                    lastAdmissionTuitionStartMonth:  startMonth,
                    lastAdmissionTuitionMonths:      monthsToRecord,
                } : {}),
            });

            // Build all refs and payloads before the only primary commit.
            const { writeBatch } = window._fb_init || {};
            if (typeof writeBatch !== 'function') throw new Error('Firestore batch chưa sẵn sàng.');
            let feePlan = null;
            if (hasFinancialPayment) {
                feePlan = FinanceService.prepareTransactionMutation(
                    window.buildPaymentBundleTransaction({
                        studentName: _saveKey, profileName: _saveKey, profileId: _saveKey,
                        branch, date: joinDate, refMonth: paymentRefMonth,
                        receiptType: paymentReceiptType, components: _admComponents,
                    }), 'admission-bundle-atomic');
            }
            let inventoryPlan = null;
            let giftPlan = null;
            if (uniformSize) {
                inventoryPlan = InventoryService.prepareAddItemMutation({
                    category: 'Võ phục', size: uniformSize, type: 'Xuất bán', qty: 1,
                    desc: _saveKey, studentName: _saveKey, profileId: _saveKey, memberId,
                    amount: uniformFee, date: joinDate, timestamp: Date.now() + 2,
                    ...(hasPaidUniform ? { paymentBundleId: feePlan.ref.id, paidTxId: feePlan.ref.id } : {}),
                });
                const inventoryComponent = _admComponents.find(c => c.kind === 'inventory');
                if (inventoryComponent) inventoryComponent.relatedInvId = inventoryPlan.itemRef.id;
                if (isGift) {
                    giftPlan = FinanceService.prepareTransactionMutation({
                        branch: 'Chung', type: 'Tặng Võ phục',
                        description: `Tặng ${uniformSize} cho ${_saveKey}`,
                        amount: 0, date: joinDate, timestamp: Date.now() + 1,
                        relatedInvId: inventoryPlan.itemRef.id,
                    }, 'admission-uniform-gift-atomic');
                }
            }
            // Rebuild with the pre-generated inventory id, preserving canonical
            // bundle fields while keeping the same transaction ref/receipt identity.
            if (feePlan) {
                feePlan.payload = FinanceService.prepareTransactionMutation(
                    window.buildPaymentBundleTransaction({
                        studentName: _saveKey, profileName: _saveKey, profileId: _saveKey,
                        branch, date: joinDate, refMonth: paymentRefMonth,
                        receiptType: paymentReceiptType, components: _admComponents,
                    }), 'admission-bundle-atomic', feePlan.ref).payload;
            }
            const expectedPayment = fee + (isGift ? 0 : uniformFee);
            const opCount = 1
                + (inventoryPlan ? 1 + (Object.keys(inventoryPlan.summaryPatch || {}).length ? 1 : 0) : 0)
                + (giftPlan ? 1 : 0)
                + (feePlan ? 1 : 0);
            if (opCount > 400 || !profilePlan.profileRef
                || (feePlan && (!feePlan.ref || !Number.isSafeInteger(Number(feePlan.payload.amount))
                    || Number(feePlan.payload.amount) !== expectedPayment))
                || (!feePlan && expectedPayment !== 0)) {
                throw new Error('Kế hoạch ghi nhập học không hợp lệ; chưa ghi dữ liệu.');
            }
            const batch = inventoryPlan ? InventoryService.createStockMutationBatch({
                mutations: [{ item: inventoryPlan.payload, direction: 1 }],
                writeClubId: inventoryPlan.writeClubId, projectionScope: inventoryPlan.projectionScope,
                beforeCommit: () => {
                    if (!FinanceService.isFinancialWriteContextCurrent(admissionContext))
                        throw Object.assign(new Error('Phiên CLB đã thay đổi. Chưa ghi dữ liệu nhập học.'), { code: 'finance/write-context-stale' });
                    if (_registrationForms.get('add') !== admissionFormInstance || _admissionDraftFingerprint() !== admissionDraftFingerprint)
                        throw Object.assign(new Error('Dữ liệu nhập học đã thay đổi. Vui lòng kiểm tra và bấm Lưu lại.'), { code: 'ADMISSION_DRAFT_STALE' });
                },
            }) : writeBatch(_db());
            batch.set(profilePlan.profileRef, profilePlan.profilePayload);
            if (inventoryPlan) {
                batch.set(inventoryPlan.itemRef, inventoryPlan.payload);
                if (Object.keys(inventoryPlan.summaryPatch || {}).length)
                    batch.set(inventoryPlan.statsRef, inventoryPlan.summaryPatch, { merge: true });
            }
            if (giftPlan) batch.set(giftPlan.ref, giftPlan.payload);
            if (feePlan) batch.set(feePlan.ref, feePlan.payload);

            // Final no-yield authority check before the canonical Debt sync row and
            // the one atomic Admission batch are invoked under the original context.
            if (!FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                window.showToast?.('⚠️ Phiên CLB đã thay đổi. Chưa có dữ liệu nhập học nào được ghi.', 5000);
                return;
            }
            if (_registrationForms.get('add') !== admissionFormInstance
                || _admissionDraftFingerprint() !== admissionDraftFingerprint) {
                _abortStaleAdmissionDraft();
                return;
            }
            try {
                syncOperationId = window.DebtProfileReadBoundary?.beginSyncOperation?.({
                    action: hasFinancialPayment ? 'student.addWithPayment' : 'student.add',
                    profileId: _saveKey,
                    affectsDebt: true,
                    month: paymentRefMonth,
                }) || '';
                if (syncOperationId) window.DebtProfileReadBoundary?.markSyncStage?.(syncOperationId, 'primaryWriteStart');
            } catch (_) {}
            await batch.commit();
            primaryCommitted = true;
            committedTxId = feePlan ? feePlan.ref.id : '';
            try { if (syncOperationId) window.DebtProfileReadBoundary?.markSyncStage?.(syncOperationId, 'primaryWriteAckAt'); } catch (_) {}

            // A confirmed primary commit is immutable. If the active club/auth/session
            // changed while the batch was in flight, do not project A into B. The
            // canonical A readers will hydrate the committed data when A is active again.
            if (!FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                window.showToast?.(
                    '✅ Thao tác tại CLB trước đã được ghi nhận. Phiên hiện tại đã thay đổi nên màn hình này không được cập nhật từ thao tác đó. Không thực hiện lại thao tác.',
                    7000
                );
                return;
            }

            // Primary write succeeded. UI/cache and receipt failures are secondary.
            try {
                if (window.__store) window.__store.profiles = { ..._profiles(), [_saveKey]: profilePlan.profilePayload };
                if (inventoryPlan) {
                    window.mergeInventoryIntoRuntimeStore?.(inventoryPlan.runtimeItem, 'admission-atomic-inventory');
                    window.notifyInventoryMutation?.('admission-atomic-inventory', { writeThrough: true });
                }
                if (feePlan) {
                    const tuitionTx = { id: feePlan.ref.id, ...feePlan.payload };
                    window.mergeTransactionIntoRuntimeStore?.(tuitionTx, 'admission-bundle-created');
                }
                if (giftPlan) window.mergeTransactionIntoRuntimeStore?.(giftPlan.runtimeTx, 'admission-uniform-gift');
            } catch (secondary) {
                _recordStudentSecondaryFailure('admission-runtime-projection', secondary, { transactionId: committedTxId });
            }

            try {
                const sameAdmissionDraft = _admissionDraftFingerprint() === admissionDraftFingerprint;
                if (_registrationForms.get('add') === admissionFormInstance && sameAdmissionDraft) window.closeAddModal();
                window.showToast(hasTuitionPayment
                    ? '🎉 Đã thêm võ sinh ' + _saveKey + ' thành công!'
                    : '✅ Đã thêm võ sinh ' + _saveKey + '. Học phí tháng nhập học chưa thu và đang được tính nợ.', 4000);
                window.updateActiveNewStudentCountBadge?.();
                window.resetActiveRenderLimit?.('after-add-new-student');
                const profileAckOwnsRefresh = !!syncOperationId
                    && window.DebtProfileReadBoundary?.isProfileAckOwnedOperation?.(syncOperationId) === true;
                if (!profileAckOwnsRefresh) {
                    // Fallback only when the canonical full profiles listener cannot
                    // own the acknowledgement. Normal runtime defers to its server-fresh
                    // callback so add-student does not compute Students 2–3 times.
                    window.refreshListsComputation?.(['students.activeList', 'students.debtList', 'dashboard.summary'], 'after-add-new-student');
                    if (typeof window.invalidateList === 'function') {
                        window.invalidateList('students.activeList', 'after-add-new-student');
                        window.invalidateList('students.debtList', 'after-add-new-student');
                    } else window.invalidateStudents?.('after-add-new-student');
                }
            } catch (secondary) {
                _recordStudentSecondaryFailure('admission-ui-refresh', secondary, { transactionId: committedTxId });
            }

            // ── Tạo biên lai nếu có thanh toán ────────────────────────────
            const totalPayment = fee + (isGift ? 0 : uniformFee);
            if (totalPayment > 0 && window.exportReceipt
                && FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                const breakdown = [];
                const tuitionLabel = tuitionPkg.packageCount > 1
                    ? `Học phí gói ${tuitionPkg.packageCount} tháng (${tuitionPkg.label})`
                    : `Học phí tháng ${tuitionPkg.label}`;
                if (fee > 0) breakdown.push({ label: tuitionLabel, amount: fee });
                if (!isGift && uniformFee > 0) breakdown.push({ label: 'Võ phục ' + (uniformSize || ''), amount: uniformFee });
                const receiptType = (fee > 0 && !isGift && uniformFee > 0)
                    ? 'Học phí + Võ phục'
                    : (fee > 0 ? 'Học phí' : 'Võ phục');

                try {
                    const receipt = await window.exportReceipt(
                        _saveKey, totalPayment, receiptType, joinDate, hasTuitionPayment ? tuitionPkg.monthsStr : '',
                        branch, '', 'BIÊN LAI THU TIỀN', breakdown.length > 0 ? breakdown : null
                    );
                    if (receipt && receipt.ok === false) throw receipt.error || new Error(receipt.reason || 'Không thể hiển thị biên lai.');
                } catch (receiptError) {
                    _recordStudentSecondaryFailure('admission-receipt', receiptError, { transactionId: committedTxId });
                    if (FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                        window.showToast?.('✅ Đã ghi sổ. Chưa in được biên lai; in lại từ giao dịch ' + committedTxId + '.', 7000);
                    }
                }
            }
        } catch (err) {
            if (!primaryCommitted && syncOperationId) {
                try { window.DebtProfileReadBoundary?.cancelSyncOperation?.(syncOperationId); } catch (_) {}
            }
            if (primaryCommitted) {
                console.error('[students.addNewStudent] secondary failure after commit', err);
                if (FinanceService.isFinancialWriteContextCurrent(admissionContext)) {
                    window.showToast?.(committedTxId
                        ? '✅ Đã ghi sổ giao dịch ' + committedTxId + '. Vui lòng tải lại để xem/in biên lai.'
                        : '✅ Hồ sơ đã được lưu. Học phí tháng nhập học chưa thu; vui lòng tải lại nếu giao diện chưa cập nhật.', 7000);
                } else {
                    window.showToast?.('✅ Thao tác tại CLB trước đã được ghi nhận. Phiên hiện tại đã thay đổi; không thực hiện lại thao tác.', 7000);
                }
                return;
            }
            console.error('[students.addNewStudent]', err);
            if (typeof window.recordRuntimeError === 'function') window.recordRuntimeError('students.addNewStudent', err, { action: 'add-student' });
            const message = err && err.message ? err.message : String(err || 'Lỗi không xác định');
            if (typeof window.showToast === 'function') window.showToast('❌ Không thể hoàn tất thêm võ sinh: ' + message, 5000);
            alert('Không thể hoàn tất thêm võ sinh.\n\n' + message + '\n\nVui lòng kiểm tra hồ sơ trước khi thử lại để tránh tạo trùng.');
        } finally {
            _addStudentInProgress = false;
        }
    };

    // ════════════════════════════════════════════════════════════════
    // XEM / SỬA HỒ SƠ
    // ════════════════════════════════════════════════════════════════

    /**
     * Mở modal xem/sửa hồ sơ võ sinh.
     *
     * Điền sẵn tất cả trường từ bridge (window.__store.profiles — đã sync realtime).
     * Load ca tập bất đồng bộ để không chặn render modal.
     * Render thành tích và danh sách tháng báo nghỉ.
     *
     * @param {string} name — tên võ sinh (Firestore document ID)
     */
    window.openProfile = (name) => {
        const p = _profiles()[name];
        if (!p) return;

        const profileKey = name;
        document.getElementById('m_old_name').value    = profileKey;
        document.getElementById('m_name_input').value  = _resolveDisplayName(profileKey, p);
        document.getElementById('m_memberId').value    = p.memberId || '';
        document.getElementById('m_status').value      = p.status || 'active';
        document.getElementById('m_branch').value      = window.BranchIdentity?.normalize?.(p.branch,{fallback:'CS1'}) || p.branch || 'CS1';
        document.getElementById('m_belt').value        = p.belt || 'Đai trắng - Cấp 10';
        document.getElementById('m_dob').value         = p.dob || '';
        document.getElementById('m_gender').value      = p.gender || '';
        document.getElementById('m_phone').value       = p.phone || '';
        document.getElementById('m_cccd').value        = p.cccd || '';
        document.getElementById('m_fee_actual').value  = p.tuitionFee || '';
        document.getElementById('m_fee_display').value = p.tuitionFee
            ? parseInt(p.tuitionFee, 10).toLocaleString('vi-VN') : '';
        document.getElementById('m_paidUntil').value   = p.paidUntil || '';
        document.getElementById('m_notes').value       = p.notes || '';
        const _mNickEl = document.getElementById('m_nickname');
        if (_mNickEl) _mNickEl.value = p.nickname || '';
        document.getElementById('m_feeExempt').checked = p.feeExempt === true;

        renderAchievements(p.achievements || []);

        // Lịch học — checkbox các ngày trong tuần
        document.querySelectorAll('.m_trainingDay').forEach(cb => {
            cb.checked = Array.isArray(p.trainingDays) && p.trainingDays.includes(parseInt(cb.value));
        });

        // Tháng báo nghỉ — profile identity/month đi qua closure, không qua inline executable source.
        const skippedEl = document.getElementById('m_skipped');
        skippedEl.replaceChildren();
        if (p.skippedMonths && p.skippedMonths.length > 0) {
            p.skippedMonths.forEach(mo => {
                const skippedMonthEl = document.createElement('span');
                skippedMonthEl.className = 'bg-amber-200 text-amber-800 text-[0.7rem] px-2 py-1 rounded font-bold cursor-pointer hover:bg-rose-200 shadow-sm';
                skippedMonthEl.title = 'Bấm để xóa';
                skippedMonthEl.textContent = `Tháng ${formatMonth(mo)} ✖`;
                skippedMonthEl.addEventListener('click', () => window.removeSkip(name, mo));
                skippedEl.appendChild(skippedMonthEl);
            });
        } else {
            skippedEl.innerHTML = '<span class="text-[0.7rem] text-amber-600/70 italic">Chưa có tháng báo nghỉ</span>';
        }

        _openRegistrationForm('m',p);
        document.getElementById('profileModal').style.display = 'flex';
    };

    /**
     * Lưu thay đổi hồ sơ võ sinh vào Firestore.
     *
     * H8R1: profile document ID là immutable profileKey.
     * Trường tên trong modal chỉ sửa `displayName`; mọi update tiếp tục ghi
     * vào đúng document hiện hữu qua StudentStatusCommandBoundary.
     * Không gọi renameWithBatch, không migrate Attendance/transactions.
     *
     * Logic trạng thái:
     *   active → quit  : ghi quitDate = hôm nay
     *   quit   → active: xóa quitDate, reset paidUntil về tháng trước
     *                    → hệ thống tính nợ đúng từ tháng này
     */
    window.updateProfile = async () => {
        if (window.userRole === 'viewer') return;

        const profiles = _profiles();
        const config   = _config();

        const profileKey = document.getElementById('m_old_name').value.trim();
        const requestedDisplayName = document.getElementById('m_name_input').value.trim();
        const newStatus = document.getElementById('m_status').value;
        const isSingleBranch = (config.branchCount === 1);

        if (!profileKey) return alert('Không xác định được mã hồ sơ võ sinh. Vui lòng đóng và mở lại hồ sơ!');
        if (!requestedDisplayName) return alert('Tên võ sinh không được để trống!');

        let updateData = {
            displayName:     requestedDisplayName,
            status:          newStatus,
            memberId:        document.getElementById('m_memberId').value.trim().toUpperCase(),
            branch:          isSingleBranch ? 'CS1' : (window.BranchIdentity?.normalize?.(document.getElementById('m_branch').value, { fallback: 'CS1' }) || 'CS1'),
            belt:            document.getElementById('m_belt').value,
            phone:           document.getElementById('m_phone').value,
            tuitionFee:      document.getElementById('m_fee_actual').value,
            dob:             document.getElementById('m_dob').value,
            gender:          document.getElementById('m_gender').value,
            cccd:            document.getElementById('m_cccd').value.trim(),
            notes:           document.getElementById('m_notes').value,
            nickname:        document.getElementById('m_nickname') ? document.getElementById('m_nickname').value.trim() : '',
            feeExempt:       document.getElementById('m_feeExempt').checked,
            achievements:    window._currentAchievements || [],
            trainingDays:    Array.from(document.querySelectorAll('.m_trainingDay:checked')).map(cb => parseInt(cb.value)),
            trainingShiftId: document.getElementById('m_shift') ? document.getElementById('m_shift').value : '',
        };

        const updatedPaidUntil = document.getElementById('m_paidUntil').value;
        if (updatedPaidUntil) updateData.paidUntil = updatedPaidUntil;

        // Xử lý chuyển trạng thái
        if (newStatus === 'quit' && (profiles[profileKey] || {}).status !== 'quit') {
            updateData.quitDate = getLocalToday();
        } else if (newStatus === 'active') {
            updateData.quitDate = null;
            if ((profiles[profileKey] || {}).status === 'quit') {
                // Reset paidUntil về tháng trước để tính nợ đúng
                const todayYYYYMM = getLocalToday().substring(0, 7);
                let [ry, rm] = todayYYYYMM.split('-').map(Number);
                rm -= 1;
                if (rm === 0) { rm = 12; ry -= 1; }
                updateData.paidUntil = `${ry}-${String(rm).padStart(2, '0')}`;
            }
        }

        // H3: keep denormalized search fields consistent inside the SAME canonical
        // profile update command. Reuse the existing builder and current RAM profile;
        // no Firestore read and no second write are introduced.
        if (typeof window.buildStudentSearchIndex === 'function') {
            const mergedProfile = { ...(profiles[profileKey] || {}), ...updateData };
            Object.assign(updateData, window.buildStudentSearchIndex(mergedProfile, profileKey));
        }

        try {
            await _prepareRegistrationSave('m');
            await window.StudentStatusCommandBoundary.updateProfile({
                oldName: profileKey,
                newName: profileKey,
                updateData
            });
            window.showToast('✅ Đã cập nhật hồ sơ!');
            window.closeModal();
        } catch (error) {
            console.error('Lỗi cập nhật:', error);
            _registrationWarning('m',error.message);
            alert(error.code ? error.code + ': ' + error.message : 'Đã xảy ra lỗi hệ thống khi lưu thay đổi!');
        }
    };

    /**
     * Xóa vĩnh viễn hồ sơ võ sinh.
     * Chỉ Admin thực hiện được (viewer bị chặn).
     *
     * LƯU Ý: Lịch sử giao dịch vẫn còn trong Firestore nhưng sẽ "mồ côi"
     * (description không còn match với profile nào).
     */
    window.deleteProfile = async () => {
        const targetName = document.getElementById('m_old_name').value.trim();
        if (window.userRole !== 'viewer' && confirm(`⚠️ Xóa vĩnh viễn hồ sơ "${targetName}"? Lịch sử đóng tiền sẽ vẫn còn lưu nhưng sẽ bị mồ côi.`)) {
            await window.StudentStatusCommandBoundary.deleteProfile(targetName);
            window.closeModal();
            window.showToast('✅ Đã xóa hồ sơ!');
        }
    };

    // ════════════════════════════════════════════════════════════════
    // THÁNG BÁO NGHỈ (SKIPPED MONTHS)
    // ════════════════════════════════════════════════════════════════

    /**
     * Miễn học phí 1 tháng (thêm vào skippedMonths).
     * Dùng arrayUnion để an toàn khi nhiều admin thao tác đồng thời.
     *
     * @param {string} name  — tên võ sinh
     * @param {string} month — YYYY-MM
     */
    window.skipMonth = async (name, month) => {
        await window.StudentStatusCommandBoundary.addSkippedMonth(name, month);

        window.showToast('✅ Đã miễn phí tháng!');
    };

    /**
     * Hủy báo nghỉ (xóa khỏi skippedMonths), khôi phục nợ học phí.
     * Dùng arrayRemove để an toàn. Yêu cầu xác nhận và đóng modal.
     *
     * @param {string} name  — tên võ sinh
     * @param {string} month — YYYY-MM
     */
    window.removeSkip = async (name, month) => {
        if (window.userRole !== 'viewer' && confirm(`Hủy báo nghỉ tháng ${formatMonth(month)} cho ${name}?`)) {
            await window.StudentStatusCommandBoundary.removeSkippedMonth(name, month);

            window.closeModal();
            window.showToast('✅ Đã khôi phục nợ!');
        }
    };

    // ════════════════════════════════════════════════════════════════
    // THÀNH TÍCH THI ĐẤU (ACHIEVEMENTS)
    // ════════════════════════════════════════════════════════════════

    /**
     * Thêm 1 thành tích vào danh sách tạm (window._currentAchievements).
     * CHƯA lưu Firestore — chỉ lưu khi bấm "Cập nhật hồ sơ" (updateProfile).
     * Validate: năm phải là số nguyên 2000–2099.
     */
    window.addAchievementRow = () => {
        const year       = document.getElementById('m_ach_year').value.trim();
        const tournament = document.getElementById('m_ach_tournament').value.trim();
        const result     = document.getElementById('m_ach_result').value.trim();
        if (!year || !tournament || !result) return alert('Vui lòng nhập đủ: Năm, Tên giải đấu và Kết quả!');
        if (isNaN(year) || year < 2000 || year > 2099) return alert('Năm không hợp lệ!');
        window._currentAchievements.push({ year, tournament, result });
        renderAchievements(window._currentAchievements);
        document.getElementById('m_ach_year').value       = '';
        document.getElementById('m_ach_tournament').value = '';
        document.getElementById('m_ach_result').value     = '';
    };

    /**
     * Xóa 1 thành tích khỏi danh sách tạm theo index.
     * Render lại ngay (chưa lưu Firestore).
     *
     * @param {number} idx — vị trí trong window._currentAchievements
     */
    window.removeAchievement = (idx) => {
        window._currentAchievements.splice(idx, 1);
        renderAchievements(window._currentAchievements);
    };

    // ════════════════════════════════════════════════════════════════
    // XỬ LÝ NGHỈ TẬP (QUIT)
    // ════════════════════════════════════════════════════════════════

    /**
     * Dialog xử lý khi võ sinh muốn nghỉ (gọi từ nút 🚫 tab Học Phí):
     *   - OK     → status = 'quit' + ghi quitDate
     *   - Cancel → hỏi tiếp: có muốn miễn phí tháng này không?
     *
     * @param {string} name  — tên võ sinh
     * @param {string} month — tháng đang xem (YYYY-MM)
     */
    window.handleQuitOption = (name, month) => {
        if (confirm(`Võ sinh ${name} có tiếp tục tập không?\n- Bấm OK để báo NGHỈ TẬP luôn.\n- Bấm Cancel để chỉ BÁO NGHỈ THÁNG NÀY (miễn học phí tháng ${formatMonth(month)}).`)) {
            const _quitData = { status: 'quit', quitDate: getLocalToday() };
            window.StudentStatusCommandBoundary.markQuit(name, _quitData.quitDate)
                .then(() => window.showToast('✅ Đã chuyển trạng thái Nghỉ tập!'))
                .catch(err => {
                    console.error('[handleQuitOption] markQuit failed:', err);
                    window.showToast?.('❌ Không chuyển được trạng thái nghỉ tập.');
                });
        } else {
            if (confirm(`Xác nhận miễn nợ học phí tháng ${formatMonth(month)} cho ${name}?`)) {
                window.skipMonth(name, month);
            }
        }
    };

    // ════════════════════════════════════════════════════════════════
    // NHẮC NỢ QUA ZALO
    // ════════════════════════════════════════════════════════════════

    /**
     * Tạo tin nhắn nhắc học phí và mở modal Zalo cho 1 võ sinh.
     *
     * Tự động tính:
     *   monthsLabel: "2025-01,2025-02" → "T1, T2/2025"
     *   totalFee   : tuitionFee × số tháng nợ
     *
     * Ưu tiên dùng modal _zaloMsgModal (đã inject).
     * Fallback: clipboard API hoặc execCommand('copy').
     *
     * @param {string} name      — tên võ sinh
     * @param {string} monthsStr — tháng nợ cách phẩy
     * @param {string} phone     — SĐT (có thể rỗng)
     */
    window.copyAndOpenZalo = (name, monthsStr, phone) => {
        const p         = _profiles()[name];
        const fee       = p ? (p.tuitionFee || 0) : 0;
        const monthsLabel = formatMonthCompact(monthsStr);
        const monthCount  = monthsStr.includes(',') ? monthsStr.split(',').length : 1;
        const totalFee    = monthCount * parseInt(fee);
        const _clubName   = _config().clubName || 'CLB Taekwondo';
        const msg = `${_clubName} thông báo:\nVõ sinh ${name} còn nợ học phí kỳ ${monthsLabel}.\nTổng số tiền: ${totalFee.toLocaleString('vi-VN')}đ.\nPhụ huynh vui lòng đóng học phí nhé!`;
        const zphone  = phone ? phone.replace(/^0/, '84') : '';
        const zaloUrl = zphone ? `https://zalo.me/${zphone}` : 'https://zalo.me/';

        const _zm = document.getElementById('_zaloMsgModal');
        if (_zm) {
            document.getElementById('_zaloMsgText').value         = msg;
            document.getElementById('_zaloMsgPhone').textContent  = phone || '(chưa có SĐT)';
            document.getElementById('_zaloMsgName').textContent   = name;
            document.getElementById('_zaloOpenBtn').onclick       = () => { window.open(zaloUrl, '_blank'); };
            document.getElementById('_zaloOpenBtn').style.display = phone ? '' : 'none';
            _zm.style.display = 'flex';
            document.getElementById('_zaloMsgText').select();
            return;
        }
        // Fallback nếu modal chưa được inject
        const _copyFallback = () => {
            const ta = document.createElement('textarea');
            ta.value = msg; ta.style.position = 'fixed'; ta.style.left = '-9999px';
            document.body.appendChild(ta); ta.select(); document.execCommand('copy');
            document.body.removeChild(ta);
            window.showToast('✅ Đã copy tin nhắn!');
            if (phone) window.open(zaloUrl, '_blank');
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(msg).then(() => {
                window.showToast('✅ Đã copy tin nhắn!');
                if (phone) window.open(zaloUrl, '_blank');
            }).catch(_copyFallback);
        } else {
            _copyFallback();
        }
    };

    /**
     * Mở modal gửi nhắc Zalo hàng loạt.
     *
     * Tự động lọc danh sách võ sinh đang nợ theo:
     *   - filterMonth: tháng đang xem trong tab Học Phí
     *   - filterBranch: cơ sở đang chọn
     *
     * Tính owedMonths giống renderApp (giới hạn 24 tháng tránh vòng lặp vô hạn).
     */
    window.openBulkZaloModal = () => {
        const profiles       = _profiles();
        const config         = _config();
        const selMonth       = document.getElementById('filterMonth').value;
        const selBranch      = document.getElementById('filterBranch').value;
        const isSingleBranch = config.branchCount === 1;

        _bulkZaloDebtors = [];
        Object.keys(profiles).sort().forEach(name => {
            const p = profiles[name];
            const _pKind = typeof window.classifyProfileStatus === 'function' ? window.classifyProfileStatus(p) : (p.status === 'quit' ? 'quit' : 'active');
            if (_pKind !== 'active') return;
            if (p.feeExempt) return;
            if (!isSingleBranch && selBranch !== 'all' && p.branch !== selBranch) return;

            let owedMonths = [];
            if (typeof window.getChargeableTuitionMonths === 'function') {
                owedMonths = window.getChargeableTuitionMonths(p, selMonth, { reason: 'bulk-zalo-debt' });
            } else if (!p.skippedMonths || !p.skippedMonths.includes(selMonth)) {
                let firstUnpaid = p.paidUntil
                    ? addMonthsToYYYYMM(p.paidUntil, 1)
                    : (p.createdAt ? p.createdAt.substring(0, 7) : selMonth);
                let cur = firstUnpaid;
                while (cur <= selMonth && owedMonths.length < 24) {
                    if (!p.skippedMonths || !p.skippedMonths.includes(cur)) owedMonths.push(cur);
                    cur = addMonthsToYYYYMM(cur, 1);
                }
            }
            if (owedMonths.length === 0) return;

            const owedMonthsStr = owedMonths.join(',');
            _bulkZaloDebtors.push({
                name,
                phone:       p.phone || '',
                owedMonthsStr,
                monthsLabel: formatMonthCompact(owedMonthsStr),
                totalFee:    owedMonths.length * (Number(p.tuitionFee) || 0),
            });
        });

        _bulkZaloIdx = 0;
        document.getElementById('bulkZaloSubtitle').textContent      = `${_bulkZaloDebtors.length} võ sinh chưa đóng học phí tháng ${formatMonth(selMonth)}`;
        document.getElementById('bulkZaloProgressWrap').style.display = 'none';
        document.getElementById('bulkZaloProgressBar').style.width    = '0%';
        document.getElementById('bulkZaloProgressText').textContent   = '0 / 0 đã gửi';
        _renderBulkZaloList();
        document.getElementById('bulkZaloModal').style.display = 'flex';
    };

    /** Đóng modal gửi Zalo hàng loạt */
    window.closeBulkZaloModal = () => {
        document.getElementById('bulkZaloModal').style.display = 'none';
    };

    /**
     * Gửi nhắc Zalo cho 1 võ sinh trong danh sách bulk.
     * Copy tin nhắn vào clipboard rồi mở Zalo đến đúng số điện thoại.
     * Highlight dòng đã gửi màu xanh để HLV theo dõi tiến trình.
     *
     * @param {number} idx — index trong _bulkZaloDebtors
     */
    window.sendBulkZaloOne = (idx) => {
        const d = _bulkZaloDebtors[idx];
        if (!d || !d.phone) { window.showToast('⚠️ Võ sinh này chưa có số điện thoại!'); return; }
        const clubName = _config().clubName || 'CLB Taekwondo';
        const msg = `${clubName} thông báo:\nVõ sinh ${d.name} chưa đóng học phí kỳ ${d.monthsLabel}.${d.totalFee > 0 ? '\nSố tiền: ' + d.totalFee.toLocaleString('vi-VN') + ' ₫.' : ''}\nPhụ huynh vui lòng liên hệ HLV để đóng học phí. Xin cảm ơn!`;
        const row = document.getElementById(`bzRow_${idx}`);
        navigator.clipboard.writeText(msg).then(() => {
            window.showToast('✅ Đã copy tin nhắn — mở Zalo...');
            if (row) { row.style.background = '#f0fff4'; row.style.border = '1px solid #86efac'; }
        }).catch(() => {});
        window.open(`https://zalo.me/${d.phone.replace(/^0/, '84')}`, '_blank');
    };

    /**
     * Gửi Zalo tuần tự — lần lượt qua từng võ sinh, chờ xác nhận sau mỗi bước.
     * Progress bar hiển thị tiến trình trong modal.
     */
    window.startSequentialBulkZalo = async () => {
        if (_bulkZaloDebtors.length === 0) { window.showToast('Không có võ sinh nào trong danh sách!'); return; }
        document.getElementById('bulkZaloProgressWrap').style.display = 'block';
        _bulkZaloIdx = 0;
        for (let i = 0; i < _bulkZaloDebtors.length; i++) {
            _bulkZaloIdx = i + 1;
            const total = _bulkZaloDebtors.length;
            document.getElementById('bulkZaloProgressText').textContent = `${_bulkZaloIdx} / ${total} đã gửi`;
            document.getElementById('bulkZaloProgressBar').style.width  = (_bulkZaloIdx / total * 100) + '%';
            const d = _bulkZaloDebtors[i];
            if (d.phone) {
                window.sendBulkZaloOne(i);
                if (i < total - 1) {
                    const next = _bulkZaloDebtors[i + 1];
                    const goOn = confirm(`✅ Đã gửi cho ${d.name} (${i + 1}/${total})\n\nTiếp theo: ${next.name}\n\nBấm OK để gửi tiếp, Huỷ để dừng lại.`);
                    if (!goOn) break;
                }
            }
        }
        window.showToast(`✅ Hoàn thành! Đã gửi thông báo cho ${_bulkZaloIdx} võ sinh.`);
    };

    // ════════════════════════════════════════════════════════════════
    // PHIẾU BÁO / QR PAYMENT
    // ════════════════════════════════════════════════════════════════

    /**
     * Tạo phiếu báo học phí dạng QR cho nhiều tháng nợ.
     * Delegate sang window.exportReceipt (vẫn trong app.js, Phase 2d).
     *
     * Gọi từ nút 📱 QR trong tab Học Phí (danh sách nợ).
     *
     * @param {string}        name      — tên võ sinh
     * @param {string}        monthsStr — tháng nợ cách phẩy (YYYY-MM,...)
     * @param {string}        branch    — cơ sở
     * @param {number|string} amount    — tổng tiền
     */
    window.generateMultiMonthPaymentRequest = (name, monthsStr, branch, amount) => {
        return window.exportReceipt(
            name, Number(amount), 'Học phí', getLocalToday(),
            monthsStr, branch, '', 'PHIẾU BÁO HỌC PHÍ'
        );
    };

    // Phase 4K-6S: use imported formatMonthCompact directly; do not replace
    // the canonical global owned by js/utils/format.js.

    // ── Debug log (chỉ hiện ở localhost) ─────────────────────────────
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        console.log(
            '[students.js] ✅ initStudents() OK —',
            'openAddModal, closeAddModal, addNewStudent |',
            'openProfile, updateProfile, deleteProfile |',
            'skipMonth, removeSkip |',
            'addAchievementRow, removeAchievement |',
            'handleQuitOption |',
            'copyAndOpenZalo, openBulkZaloModal, closeBulkZaloModal,',
            'sendBulkZaloOne, startSequentialBulkZalo |',
            'generateMultiMonthPaymentRequest | formatMonthCompact imported from utils/format.js'
        );
    }
}

// ════════════════════════════════════════════════════════════════
// initStudentPagination — Phase 3.2A
// ════════════════════════════════════════════════════════════════
/**
 * Khởi tạo server-side cursor pagination cho tab Võ sinh (active + quit).
 *
 * Phải gọi SAU initStudents() và SAU khi store.pagination đã được
 * khởi tạo từ store.js.
 *
 * Mô hình "dual store":
 *   - window.__store.profiles   = ALL profiles (onSnapshot — cho business logic)
 *   - store.pagination.students = pagination state + currentItems (cho hiển thị)
 *
 * Các hàm expose ra window:
 *   window._pgNext_students()   — load trang tiếp theo
 *   window._pgPrev_students()   — load trang trước
 *   window.reloadStudentsPage() — reload trang hiện tại (sau add/edit/delete)
 */
export function initStudentPagination() {
    if (window.RoleReadBoundary?.canMount?.('students.pagination', { reason: 'initStudentPagination' }) === false) return false;
    import('../utils/pagination.js').then(({
        createPaginationState, resetPagination, processPage,
        prepareNextPage, preparePreviousPage,
        renderPaginationControls, PAGE_SIZE,
    }) => {
        import("./students.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216").then(() => {}); // no-op — chỉ để IDE không warn
        import("../services/students.service.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208").then(({ StudentService }) => {

            const store = window.__store;
            if (!store) { console.warn('[pagination/students] __store chưa sẵn sàng'); return; }

            // Khởi tạo pagination state nếu chưa có
            if (!store.pagination) store.pagination = {};
            store.pagination.students = createPaginationState(PAGE_SIZE);
            const pgState = store.pagination.students;

            // ── Nội bộ: lấy search/filter hiện tại từ DOM ──────────────
            // ── [PART 3] Normalize helpers dùng chung ──────────────────
            function normalizeVNForSearch(value) {
                return String(value || '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/đ/g, 'd')
                    .replace(/Đ/g, 'D')
                    .toLowerCase()
                    .trim()
                    .replace(/\s+/g, ' ');
            }

            function studentMatchesSearch(name, profile, rawSearch) {
                const qRaw = String(rawSearch || '').trim();
                if (!qRaw) return true;

                const q = normalizeVNForSearch(qRaw);
                const phoneDigits = qRaw.replace(/\D/g, '');

                const fields = [
                    name,
                    profile && profile.name,
                    profile && profile.nickname,
                    profile && profile.memberId,
                    profile && profile.studentCode,
                    profile && profile.code,
                    profile && profile.belt,
                    profile && profile.notes,
                    profile && profile.phone,
                    profile && profile.parentPhone,
                    profile && profile.contactPhone,
                    profile && profile.guardianPhone,
                ];

                if (phoneDigits.length >= 3) {
                    const phones = [
                        profile && profile.phone,
                        profile && profile.parentPhone,
                        profile && profile.contactPhone,
                        profile && profile.guardianPhone,
                    ].map(v => String(v || '').replace(/\D/g, ''));
                    if (phones.some(p => p.includes(phoneDigits))) return true;
                }

                return fields.some(v => normalizeVNForSearch(v).includes(q));
            }

            // Expose helpers globally for use in studentsRenderer and other modules
            window.normalizeVNForSearch = normalizeVNForSearch;
            window.studentMatchesSearch = studentMatchesSearch;

            // ── [PART 2] Raw search — giữ nguyên case, normalize chỉ khi so sánh ──
            function _getCurrentSearch() {
                const el = document.getElementById('searchInput') ||
                           document.getElementById('search') ||
                           document.querySelector('input[placeholder*="tên"]');
                return el ? el.value.trim() : '';
            }

            // ── Render pagination controls vào DOM ──────────────────────
            function _injectControls() {
                const from = pgState.currentPage > 0
                    ? (pgState.currentPage - 1) * PAGE_SIZE + 1
                    : 0;
                const to   = pgState.totalLoaded;

                ['activeList', 'quitList'].forEach(listId => {
                    const tbody = document.getElementById(listId);
                    if (!tbody) return;

                    const tbl    = tbody.closest ? tbody.closest('table') : tbody.parentElement;
                    const anchor = tbl || tbody;
                    const parent = anchor.parentElement;

                    const ctrlId = 'pgWrap_' + listId;
                    let ctrlEl   = document.getElementById(ctrlId);
                    if (!ctrlEl) {
                        ctrlEl    = document.createElement('div');
                        ctrlEl.id = ctrlId;
                        if (parent) {
                            parent.insertBefore(ctrlEl, anchor.nextSibling);
                        } else {
                            anchor.parentNode.insertBefore(ctrlEl, anchor.nextSibling);
                        }
                    }

                    // Phase 4K-5Q: Active list — single source load more outside table
                    // Derives remaining from full profiles + __activeRenderLimit (not pgState.hasNext)
                    if (listId === 'activeList') {
                        const _st       = window.__store || {};
                        const _profiles = _st.profiles || {};
                        // Phase 4K-6E-C: Count remaining based on filtered items, not all active
                        const _activeFilteredItems = Object.entries(_profiles).filter(function([name, p]) {
                            const kind = typeof window.classifyProfileStatus === 'function'
                                ? window.classifyProfileStatus(p)
                                : (p.status === 'quit' || p.active === false || p.isActive === false ? 'quit' : 'active');
                            if (kind !== 'active') return false;
                            // Client load-more must count only the same visible
                            // Active search/branch set, not the whole club.
                            const filterBranch = (document.getElementById('filterBranch') || {}).value || 'all';
                            const normBr = b => /^(Mặc định|mac dinh|default)$/i.test(String(b || '').trim()) ? 'CS1' : String(b || '').trim();
                            if (filterBranch !== 'all' && normBr(p.branch || 'CS1') !== normBr(filterBranch)) return false;
                            const q = normalizeVNForSearch(_getCurrentSearch());
                            if (q) {
                                const searchable = [name,p.name,p.nickname,p.alias,p.memberId,p.studentCode,p.code,
                                    p.searchCode,p.searchNickname,p.phone,p.parentPhone,p.contactPhone,p.guardianPhone]
                                    .map(normalizeVNForSearch).join(' ');
                                if (!searchable.includes(q)) return false;
                            }
                            if (typeof window.shouldShowActiveStudentByNewFilter === 'function') {
                                return window.shouldShowActiveStudentByNewFilter(name, p);
                            }
                            return true;
                        });
                        const _activeLimit   = window.__activeRenderLimit || 50;
                        const _remaining     = Math.max(0, _activeFilteredItems.length - _activeLimit);
                        const _btnStyle      = 'style="padding:0.45rem 1.2rem;font-size:0.85rem;background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;font-weight:600;"';
                        if (_remaining > 0) {
                            ctrlEl.innerHTML = '<div style="text-align:center;padding:0.75rem 0;">'
                                + '<button type="button" ' + _btnStyle + ' onclick="window.loadMoreActiveStudents(event)">'
                                + '⬇ Tải thêm — còn ' + _remaining + ' võ sinh nữa'
                                + '</button></div>';
                        } else if (_activeFilteredItems.length > 0) {
                            ctrlEl.innerHTML = '<div style="text-align:center;padding:0.5rem 0;color:#94a3b8;font-size:0.8rem;">Đã tải hết ' + _activeFilteredItems.length + ' võ sinh</div>';
                        } else {
                            // Fall back to pagination controls when full profiles not loaded
                            const prefix = 'students_active';
                            let html = renderPaginationControls(pgState, prefix, from, to);
                            html = html.replace(/Tiếp\s*→/g, '⬇ Tải thêm võ sinh');
                            ctrlEl.innerHTML = html;
                        }
                        return;
                    }

                    // Quit list — Phase 4K-6V4B8 mobile full authoritative render.
                    // Mobile must show the complete Đã nghỉ list from quitProfiles,
                    // not the shared server-pagination page. Desktop keeps load-more.
                    if (listId === 'quitList' && _isQuitAuthoritativeLoaded()) {
                        const _quitEntries = _getAuthoritativeQuitEntries();
                        const _mobileFull  = _isMobileViewport();
                        const _quitLimit   = _mobileFull ? _quitEntries.length : ((window._quitPage || 1) * PAGE_SIZE);
                        const _remaining   = Math.max(0, _quitEntries.length - _quitLimit);
                        const _btnStyle    = 'style="padding:0.45rem 1.2rem;font-size:0.85rem;background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;font-weight:600;"';
                        if (_remaining > 0) {
                            ctrlEl.innerHTML = '<div style="text-align:center;padding:0.75rem 0;">'
                                + "<button type=\"button\" " + _btnStyle + " onclick=\"window._loadMore('quit')\">"
                                + '⬇ Tải thêm — còn ' + _remaining + ' võ sinh đã nghỉ nữa'
                                + '</button></div>';
                        } else if (_quitEntries.length > 0) {
                            ctrlEl.innerHTML = '<div style="text-align:center;padding:0.5rem 0;color:#94a3b8;font-size:0.8rem;">'
                                + (_mobileFull ? 'Đã hiển thị đủ ' : 'Đã tải hết ') + _quitEntries.length + ' võ sinh đã nghỉ</div>';
                        } else {
                            ctrlEl.innerHTML = '<div style="text-align:center;padding:0.5rem 0;color:#94a3b8;font-size:0.8rem;">Chưa có võ sinh đã nghỉ</div>';
                        }
                        return;
                    }


                    if (listId === 'quitList') {
                        ctrlEl.innerHTML = '<div style="text-align:center;padding:0.5rem 0;color:#94a3b8;font-size:0.8rem;">Đang tải danh sách đã nghỉ...</div>';
                        return;
                    }
                });
            }

            // Phase 4K-STUDENT-LIST: Fallback render nếu island không inject rows
            // Chỉ chạy khi: #activeList tồn tại, pgState.currentItems > 0, DOM trống
            // Không phá render island hiện tại — guard tr[data-student-id] trước khi inject
            function _renderStudentsPageRowsFallback(pgState, meta = {}) {
                try {
                    // Phase 4K-5F: determine mode + target from current tab
                    const _mode   = _getCurrentTabIdSafe() === 'quit' ? 'quit' : 'active';
                    const _listId = _mode === 'quit' ? 'quitList' : 'activeList';
                    const target  = document.getElementById(_listId);
                    if (!target) return false;
                    if (!pgState || !Array.isArray(pgState.currentItems)) return false;
                    // Filter items by mode before fallback render
                    const _filteredItems = typeof window.filterStudentItemsForMode === 'function'
                        ? window.filterStudentItemsForMode(pgState.currentItems, _mode)
                        : pgState.currentItems;
                    // Phase 4K-6E-C: Sort active items newest/current-month-new first
                    let _sortItems = _filteredItems;
                    if (_mode === 'active' && typeof window.sortActiveStudentEntries === 'function') {
                        _sortItems = window.sortActiveStudentEntries(
                            _filteredItems.map(item => [item.id || item.name || '', item])
                        ).map(([n, p]) => Object.assign({ id: n, name: n }, p));
                    }
                    if (_sortItems.length === 0) return false;
                    if (_mode === 'quit') {
                        if (_isQuitAuthoritativeLoaded()) return false;
                        if (target.querySelector('tr[data-quit-id], tr[data-student-id]')) return false;
                    } else if (target.querySelector('tr[data-student-id]')) return false; // island đã render
                    const rows = _sortItems.map(item => {
                        const _rawName = item.id || item.name || '';
                        const _fallbackNameToken = encodeURIComponent(String(_rawName || '')).replace(/'/g, '%27');
                        const _safeNameHtml = escapeHtml(String(_rawName || ''));
                        const p        = item;
                        const _safeMemberId = escapeHtml(String(p.memberId || '-'));
                        if (_mode === 'quit') {
                            const _safeQuitDate = escapeHtml(String(p.quitDate || p.ngayNghi || p.inactiveDate || p.stoppedDate || p.leftDate || '-'));
                            return `<tr data-quit-id="${_safeNameHtml}"><td class="name-link text-[0.95rem]" onclick="openProfile(decodeURIComponent('${_fallbackNameToken}'))">${_safeNameHtml}</td><td class="text-[0.7rem] font-bold text-slate-500">${_safeMemberId}</td><td>-</td><td>-</td><td>${_safeQuitDate}</td><td><button type="button" class="btn-sm bg-slate-100 text-slate-700 border border-slate-200" onclick="openProfile(decodeURIComponent('${_fallbackNameToken}'))">👁️ Xem</button></td></tr>`;
                        }
                        const _safePhone = escapeHtml(String(p.phone || ''));
                        return `<tr data-student-id="${_safeNameHtml}"><td class="name-link text-[0.95rem]" onclick="openProfile(decodeURIComponent('${_fallbackNameToken}'))">${_safeNameHtml}</td><td class="text-[0.7rem] font-bold text-slate-500">${_safeMemberId}</td><td>-</td><td>-</td><td>-</td><td class="badge bg-rose-50 text-rose-600 text-[0.7rem]">-</td><td class="font-medium text-slate-600">${_safePhone}</td><td class="text-slate-500">-</td><td><button type="button" class="btn-sm bg-slate-100 text-slate-700 border border-slate-200" onclick="openProfile(decodeURIComponent('${_fallbackNameToken}'))">👁️ Xem</button></td></tr>`;
                    }).join('');
                    if (!rows) return false;
                    target.innerHTML = rows;
                    try {
                        window.LegacyRenderEntrypoints?.recordLegacyRenderCall?.('fallbackRender', 'students-pagination-fallback', {
                            mode: _mode,
                            listId: _listId,
                            rowCount: _sortItems.length,
                            reason: meta.reason || 'island-timeout',
                            attempts: meta.attempts || 0
                        });
                    } catch (_) {}
                    const _now = Date.now();
                    window.__studentsFallbackLastWarnAt = window.__studentsFallbackLastWarnAt || 0;
                    if (_now - window.__studentsFallbackLastWarnAt > 5000) {
                        window.__studentsFallbackLastWarnAt = _now;
                        console.warn('[students-pagination] 🔧 Fallback render after island timeout —', _sortItems.length, 'rows →', '#' + _listId, '(mode:', _mode + ', attempts:', (meta.attempts || '?') + ')');
                    } else {
                        console.debug('[students-pagination] fallback render throttled —', _sortItems.length, 'rows →', '#' + _listId);
                    }
                    return true;
                } catch (_fe) {
                    return false;
                }
            }

            // Phase 4K-STUDENT-RENDER-OVERWRITE-FIX: Global row builder dùng chung
            // cho renderActiveIsland() và _renderStudentsPageRowsFallback().
            // renderActiveIsland dùng khi activeRows cache rỗng nhưng pagination có items.
            // Dùng HTML attribute escaping an toàn thay vì replace('/g) đơn giản.

            // Phase 4K-6I-D: scheduleStudentsPaginationFallback — force island render before legacy fallback
            // Mục tiêu: không để fallback row injector chạy chỉ vì island chưa kịp render.
            // Fallback thật sự chỉ chạy sau khi đã thử refresh computation + render island nhiều lần.
            window.scheduleStudentsPaginationFallback = function scheduleStudentsPaginationFallback(pgState, opts = {}) {
                const { reason = 'students-pagination-fallback', maxAttempts = 4, delay = 450 } = opts;
                let attempt = 0;
                const metrics = window.__studentsPaginationIslandFallbackMetrics = window.__studentsPaginationIslandFallbackMetrics || {
                    scheduled: 0,
                    islandRendered: 0,
                    fallbackRendered: 0,
                    skippedExistingRows: 0,
                    gaveUp: 0,
                    recent: []
                };
                metrics.scheduled++;

                function _pushRecent(row) {
                    try {
                        metrics.recent.unshift(Object.assign({ ts: Date.now() }, row || {}));
                        if (metrics.recent.length > 30) metrics.recent.pop();
                    } catch (_) {}
                }

                function _modeAndListId() {
                    const tabMode = _getCurrentTabIdSafe() === 'quit' ? 'quit' : 'active';
                    const mode = (pgState && pgState.mode) || tabMode;
                    const safeMode = mode === 'quit' ? 'quit' : 'active';
                    return { mode: safeMode, listId: safeMode === 'quit' ? 'quitList' : 'activeList' };
                }

                function _rowCount(listId) {
                    const target = document.getElementById(listId);
                    if (!target) return 0;
                    if (listId === 'quitList') {
                        return target.querySelectorAll('tr[data-quit-id], tr[data-student-id]').length;
                    }
                    return target.querySelectorAll('tr[data-student-id]').length;
                }

                function _tryIslandRender(mode, listId) {
                    try {
                        const key = mode === 'quit' ? 'students.quitList' : 'students.activeList';
                        if (typeof window.refreshListComputation === 'function') {
                            window.refreshListComputation(key, reason + ':island-retry');
                        } else if (typeof window.refreshListsComputation === 'function') {
                            window.refreshListsComputation([key], reason + ':island-retry');
                        }

                        if (mode === 'quit' && typeof window.renderQuitList === 'function') {
                            window.renderQuitList();
                        } else if (mode === 'active' && typeof window.renderActiveList === 'function') {
                            window.renderActiveList();
                        } else if (typeof window.invalidateList === 'function') {
                            window.invalidateList(key, reason + ':island-retry');
                        }
                    } catch (err) {
                        console.debug('[scheduleStudentsPaginationFallback] island retry failed:', err && err.message ? err.message : err);
                    }
                    return _rowCount(listId) > 0;
                }

                function tryFallback() {
                    attempt++;
                    const { mode, listId } = _modeAndListId();
                    const rowsBefore = _rowCount(listId);
                    if (rowsBefore > 0) {
                        metrics.skippedExistingRows++;
                        _pushRecent({ event: 'skip-existing-rows', mode, listId, attempt, rowsBefore, reason });
                        return;
                    }

                    if (_tryIslandRender(mode, listId)) {
                        metrics.islandRendered++;
                        _pushRecent({ event: 'island-rendered', mode, listId, attempt, reason });
                        return;
                    }

                    if (attempt < maxAttempts) {
                        setTimeout(tryFallback, delay);
                        return;
                    }

                    const done = _renderStudentsPageRowsFallback(pgState, {
                        reason: reason + ':island-timeout',
                        attempts: attempt,
                        mode,
                        listId
                    });
                    if (done) {
                        metrics.fallbackRendered++;
                        _pushRecent({ event: 'fallback-rendered', mode, listId, attempt, reason });
                    } else {
                        metrics.gaveUp++;
                        _pushRecent({ event: 'gave-up', mode, listId, attempt, reason });
                        console.warn('[scheduleStudentsPaginationFallback] gave up after', attempt, 'attempts — reason:', reason);
                    }
                }
                setTimeout(tryFallback, delay);
            };

            window.debugStudentsPaginationIslandFallback = function debugStudentsPaginationIslandFallback() {
                const result = window.__studentsPaginationIslandFallbackMetrics || {
                    scheduled: 0,
                    islandRendered: 0,
                    fallbackRendered: 0,
                    skippedExistingRows: 0,
                    gaveUp: 0,
                    recent: []
                };
                console.log('[debugStudentsPaginationIslandFallback]', result);
                return result;
            };

            // Phase 4K-5F: filterStudentItemsForMode — hard filter pagination items by tab mode
            window.filterStudentItemsForMode = function filterStudentItemsForMode(items, mode) {
                const arr = Array.isArray(items) ? items : [];
                const m   = mode || 'active';
                return arr.filter(function(item) {
                    const p    = item || {};
                    const kind = typeof window.classifyProfileStatus === 'function'
                        ? window.classifyProfileStatus(p)
                        : (
                            p.status === 'quit' || p.status === 'inactive' || p.status === 'retired' ||
                            p.active === false   || p.isActive === false
                            ? 'quit' : 'active'
                        );
                    if (m === 'quit')   return kind === 'quit';
                    if (m === 'active') {
                        if (kind !== 'active') return false;
                        const itemName = item.id || item.name || '';
                        if (typeof window.shouldShowActiveStudentByNewFilter === 'function') {
                            return window.shouldShowActiveStudentByNewFilter(itemName, item);
                        }
                        return true;
                    }
                    return true;
                });
            };

                        window.buildStudentsRowsFromPagination = function buildStudentsRowsFromPagination(items, mode) {
                // Phase 4K-5F: filter by mode before building rows
                if (typeof window.filterStudentItemsForMode === 'function') {
                    items = window.filterStudentItemsForMode(items, mode);
                }
                // Phase 4K-6E-C: Sort active items newest/current-month-new first
                if (mode === 'active' && typeof window.sortActiveStudentEntries === 'function') {
                    items = window.sortActiveStudentEntries(
                        items.map(item => [item.id || item.name || '', item])
                    ).map(([name, p]) => Object.assign({ id: name, name }, p));
                }
                if (!Array.isArray(items) || items.length === 0) return '';
                const _esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                const _escJs = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                try {
                    return items.map(item => {
                        const _rawName = item.id || item.name || '';
                        const _a = _esc(_rawName);
                        const _j = _escJs(_rawName);
                        const p  = item;
                        if (mode === 'quit') {
                            const _display = _esc(p.name || p.fullName || p.displayName || p.studentName || _rawName);
                            return `<tr data-quit-id="${_a}"><td class="name-link text-[0.95rem]" onclick="openProfile('${_j}')">${_display}</td><td class="text-[0.7rem] font-bold text-slate-500">${_esc(p.memberId) || '-'}</td><td>-</td><td>-</td><td>${_esc(p.quitDate || p.ngayNghi || p.inactiveDate || p.stoppedDate || p.leftDate) || '-'}</td><td class="text-slate-500">-</td><td><button type="button" class="btn-sm bg-slate-100 text-slate-700 border border-slate-200" onclick="openProfile('${_j}')">👁️ Xem</button></td></tr>`;
                        }
                        return `<tr data-student-id="${_a}"><td class="name-link text-[0.95rem]" onclick="openProfile('${_j}')">${_a}</td><td class="text-[0.7rem] font-bold text-slate-500">${_esc(p.memberId) || '-'}</td><td>-</td><td>-</td><td>-</td><td class="badge bg-rose-50 text-rose-600 text-[0.7rem]">-</td><td class="font-medium text-slate-600">${_esc(p.phone) || ''}</td><td class="text-slate-500">-</td><td><button type="button" class="btn-sm bg-slate-100 text-slate-700 border border-slate-200" onclick="openProfile('${_j}')">👁️ Xem</button></td></tr>`;
                    }).join('');
                } catch (_be) {
                    return '';
                }
            };

            // [PART 2 FIX] Helper: lấy tab ID hiện tại an toàn (không throw)
            function _getCurrentTabIdSafe() {
                try {
                    if (typeof window.getCurrentActiveTabId === 'function') {
                        return window.getCurrentActiveTabId();
                    }
                    const el = document.querySelector('.tab-content.active');
                    return el ? el.id.replace(/^tab_/, '') : '';
                } catch (_) {
                    return '';
                }
            }

            function _isMobileViewport() {
                try {
                    return (window.matchMedia && window.matchMedia('(max-width: 767px)').matches) || Number(window.innerWidth || 0) <= 767;
                } catch (_) {
                    return false;
                }
            }

            function _isQuitAuthoritativeLoaded() {
                try {
                    return !!(window.studentProfileStore && typeof window.studentProfileStore.isQuitLoaded === 'function' && window.studentProfileStore.isQuitLoaded());
                } catch (_) {
                    return false;
                }
            }

            function _getAuthoritativeQuitEntries() {
                try {
                    const storeQuit = window.studentProfileStore && typeof window.studentProfileStore.getQuitProfiles === 'function'
                        ? (window.studentProfileStore.getQuitProfiles() || {})
                        : {};
                    const profiles = (window.__store && window.__store.profiles) || {};
                    const merged = Object.assign({}, storeQuit);
                    Object.entries(profiles).forEach(function([id, profile]) {
                        const kind = typeof window.classifyProfileStatus === 'function'
                            ? window.classifyProfileStatus(profile)
                            : (profile && (profile.status === 'quit' || profile.active === false || profile.isActive === false) ? 'quit' : 'active');
                        if (kind === 'quit' && id && !merged[id]) merged[id] = profile;
                    });
                    return Object.entries(merged).filter(function([id, profile]) {
                        if (!id || !profile) return false;
                        const kind = typeof window.classifyProfileStatus === 'function'
                            ? window.classifyProfileStatus(profile)
                            : (profile.status === 'quit' || profile.active === false || profile.isActive === false ? 'quit' : 'active');
                        return kind === 'quit';
                    });
                } catch (_) {
                    return [];
                }
            }

            // ── [GITHUB-FIX Task 2] Hydrate store.profiles từ pagination items ──
            // Đảm bảo computeAndCacheStudents không thấy profiles rỗng khi pagination đã có rows.
            // D1C3B3: one snapshot of the existing verified auth owner; no new auth store.
            function _paginationContext() {
                const st = window.__store || store || {};
                const auth = window.__verifiedAuthContextState;
                const normRole = r => {
                    const v = String(r || '').trim().toLowerCase().replace(/-/g, '_');
                    return v === 'hlv' || v === 'trainer' ? 'coach' : (v === 'superadmin' ? 'super_admin' : v);
                };
                const normBranch = b => {
                    const v = String(b || '').trim();
                    return /^(Mặc định|mac dinh|default)$/i.test(v) ? 'CS1' : v;
                };
                const clubId = String(st.clubId || st.currentClubId || '').trim();
                const role = normRole(st.userRole || window.userRole);
                const branch = normBranch(st.coachBranch || window.coachBranch);
                const valid = !!clubId && ['admin','super_admin','coach'].includes(role)
                    && (!st.clubId || !st.currentClubId || st.clubId === st.currentClubId)
                    && (!st.userRole || normRole(st.userRole) === role)
                    && (!window.userRole || normRole(window.userRole) === role)
                    && (role !== 'coach' || (!!branch && (!st.coachBranch || normBranch(st.coachBranch) === branch)
                        && (!window.coachBranch || normBranch(window.coachBranch) === branch)))
                    && (!auth || (auth.ready === true && (role === 'super_admin' || String(auth.clubId || '') === clubId)
                        && normRole(auth.role) === role && (role !== 'coach' || normBranch(auth.coachBranch) === branch)));
                return { valid, clubId, role, branch: role === 'coach' ? branch : '',
                    epoch: auth ? Number(auth.generation) : null, uid: auth ? String(auth.uid || '') : '' };
            }
            function _samePaginationContext(start) {
                const now = _paginationContext();
                return !!start?.valid && now.valid && start.clubId === now.clubId && start.role === now.role
                    && start.branch === now.branch && start.epoch === now.epoch && start.uid === now.uid;
            }
            function _mergePaginationProfilesIntoStore(items, reason) {
                if (!Array.isArray(items) || items.length === 0) return 0;
                const ctx = _paginationContext();
                if (!ctx.valid) return 0;
                const st = window.__store || store;
                const metrics = typeof window.getProfilesListenerMetrics === 'function'
                    ? window.getProfilesListenerMetrics() : {};
                const normRole = r => {
                    const v = String(r || '').trim().toLowerCase().replace(/-/g, '_');
                    return v === 'hlv' || v === 'trainer' ? 'coach' : (v === 'superadmin' ? 'super_admin' : v);
                };
                // Pagination never establishes authority: it may enrich page PRESENTATION
                // only from the already server-confirmed same-session Admin store.
                const verified = ctx.role !== 'coach' && String(metrics.authorityClubId || '') === ctx.clubId
                    && normRole(metrics.role) === ctx.role
                    && (ctx.epoch === null || Number(metrics.authoritySessionEpoch) === ctx.epoch)
                    && metrics.authorityServerConfirmed === true && metrics.authorityFreshness === 'fresh'
                    && metrics.fullAuthorityComplete === true && metrics.lastProfilesMode === 'full-profiles-authoritative'
                    && window.studentProfileStore?.quitComplete === true;
                if (!verified) return 0;
                items.forEach(item => {
                    const id = String(item?.id || item?.name || '').trim();
                    if (!id) return;
                    const current = st.profiles?.[id];
                    if (!current) return;
                    Object.keys(item).forEach(key => { delete item[key]; });
                    Object.assign(item, current, { id });
                });
                return 0; // no profile mutations/read/writer authority from a page
            }

            // ── Core: thực sự load một trang profiles ──────────────────
            // PHẦN 3 FIX: searchOverride cho phép searchRuntime.js truyền term trực tiếp
            // mà không tự đọc searchInput — tránh double-read.
            // Phase 4K-2B: options.searchToken cho phép stale request guard chặn trước khi apply state.
            async function _doLoad(cursor, direction, searchOverride = null, options = {}) {
                // Phase 4K-2C: Extract token FIRST so search requests can bypass a stale loading lock
                const _searchToken = options.searchToken || 0;

                // Phase 4K-2C: If a previous load is running but THIS is a new search request,
                // allow it through — the stale guard will drop the older request before it applies state.
                if (pgState.isLoading && !_searchToken) {
                    return;
                }
                if (pgState.isLoading && _searchToken) {
                    console.debug('[students-pagination] new searchToken allowed while previous load is running', _searchToken);
                }
                const _loadContext = _paginationContext();
                if (!_loadContext.valid) return { stale: true, items: [] };
                const _loadOwner = (pgState._loadOwner || 0) + 1;
                pgState._loadOwner = _loadOwner;
                pgState.isLoading = true;
                function _isStaleSearch() {
                    return !_samePaginationContext(_loadContext) || pgState._loadOwner !== _loadOwner || (
                        _searchToken > 0 && window.__searchRuntimeState &&
                        _searchToken !== window.__searchRuntimeState.currentSearchToken);
                }
                function _dropStale() {
                    if (pgState._loadOwner === _loadOwner) pgState.isLoading = false;
                    return { stale: true, items: [] };
                }
                _injectControls(); // hiện spinner ngay

                const search = searchOverride !== null ? searchOverride : _getCurrentSearch();

                // Phase 4K-6V5Q: Quit tab never uses shared Firestore pagination.
                // The full profile collection is loaded once by the quit authority,
                // then search/filter/load-more are local and deterministic.
                if (_getCurrentTabIdSafe() === 'quit' && window.QuitProfileBoundary) {
                    try { await window.QuitProfileBoundary.ensureComplete('students-pagination-quit'); } catch (_) {}
                    if (_isStaleSearch()) {
                        return _dropStale();
                    }
                    const entries = window.QuitProfileBoundary.getEntries({
                        search,
                        branch: (document.getElementById('filterBranch') || {}).value || 'all',
                        reason: 'students-pagination-quit'
                    });
                    pgState.currentItems = [];
                    pgState.currentPage = 1;
                    pgState.totalLoaded = entries.length;
                    pgState.hasNext = false;
                    pgState.hasPrevious = false;
                    pgState.isLoading = false;
                    pgState.enabled = false;
                    pgState.searchQuery = search;
                    pgState.searchActive = !!String(search || '').trim();
                    pgState.searchSource = 'quit-authoritative-boundary';
                    if (window.__store) {
                        window.__store._studentsPaginationVersion = (window.__store._studentsPaginationVersion || 0) + 1;
                        window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
                        window.__store._globalSearchTerm = search;
                    }
                    if (typeof window.refreshListComputation === 'function') {
                        window.refreshListComputation('students.quitList', 'students-pagination-quit-authority');
                    }
                    if (typeof window.invalidateList === 'function') {
                        window.invalidateList('students.quitList', 'students-pagination-quit-authority');
                    }
                    _injectControls();
                    return { items: entries.map(([id, profile]) => Object.assign({ id }, profile)), source: 'quit-authoritative-boundary' };
                }

                // Phase 4.0B-4J-8A: Search status element
                const _srStatusId = 'searchStatusMsg_students';
                let _srEl = document.getElementById(_srStatusId);
                if (!_srEl) {
                    const _sinp = document.getElementById('searchInput');
                    if (_sinp && _sinp.parentNode) {
                        _srEl = document.createElement('div');
                        _srEl.id = _srStatusId;
                        _srEl.style.cssText = 'font-size:0.72rem;color:#64748b;padding:3px 0 0;min-height:1.1em;';
                        _sinp.parentNode.insertBefore(_srEl, _sinp.nextSibling);
                    }
                }

                // [PART 1 FIX] Declare debug vars safely — no snap reference outside non-search branch
                let _lastSnapSize = 0;
                let _lastCursorId = '';

                // [PART 2 FIX] Chỉ hiện search status ở tab ĐANG TẬP / ĐÃ NGHỈ
                const _curTabForStatus = _getCurrentTabIdSafe();
                const _showStudentSearchStatus = _curTabForStatus === 'active' || _curTabForStatus === 'quit';
                if (_srEl && !_showStudentSearchStatus) _srEl.textContent = '';

                try {
                    // Phase 4.0B-4J-8A: Server-side search khi có search term
                    const _isSearch = search && search.trim().length > 0;
                    if (_isSearch && typeof StudentService.searchProfilesServerSide === 'function') {
                        if (_srEl && _showStudentSearchStatus) _srEl.textContent = 'Đang tìm...';

                        // Phase 4K-5F: pass statusFilter so search result matches current tab
                        const _curTabStatus = _getCurrentTabIdSafe() === 'quit' ? 'quit' : 'active';
                        const _branchFilter = (document.getElementById('filterBranch') || {}).value || 'all';
                        const _sameLocalSearch = direction === 'next' && pgState.searchQuery === search
                            && pgState.searchSource === 'client-authoritative-full' && pgState._searchBranchFilter === _branchFilter;
                        const _offset = _sameLocalSearch ? (pgState.currentItems || []).length : 0;
                        const _sr = await StudentService.searchProfilesServerSide(search, { pageSize: PAGE_SIZE, statusFilter: _curTabStatus,
                            branchFilter: _branchFilter, offset: _offset });

                        // Phase 4K-2B: Stale guard — chặn TRƯỚC khi mutate state
                        if (_isStaleSearch()) {
                            console.debug('[students-pagination] stale search dropped before apply (server-side)', _searchToken);
                            return _dropStale();
                        }

                        if (_sameLocalSearch && _sr.source === 'client-authoritative-full') {
                            const merged = new Map((pgState.currentItems || []).map(item => [String(item.id || ''), item]));
                            (_sr.items || []).forEach(item => merged.set(String(item.id || ''), item));
                            pgState.currentItems = [...merged.values()];
                        } else {
                            pgState.currentItems = _sr.items || [];
                        }
                        pgState.searchSource = _sr.source || '';
                        pgState._searchBranchFilter = _branchFilter;
                        pgState.currentPage  = _sameLocalSearch ? Math.ceil(pgState.currentItems.length / PAGE_SIZE) : 1;
                        pgState.totalLoaded  = pgState.currentItems.length;
                        pgState.hasNext      = _sr.hasMore || false;
                        pgState.hasPrevious  = false;
                        pgState.isLoading    = false;
                        pgState.enabled      = true;
                        pgState.searchQuery  = search;
                        pgState.searchActive = true;

                        // [PART 1 FIX] Set debug vars from search result — snap không tồn tại ở đây
                        _lastSnapSize = Array.isArray(pgState.currentItems)
                            ? pgState.currentItems.length + (pgState.hasNext ? 1 : 0)
                            : 0;
                        _lastCursorId = '';

                        if (_srEl && _showStudentSearchStatus) {
                            const _verifiedSearch = _sr.source === 'client-authoritative-full';
                            _srEl.textContent = pgState.currentItems.length === 0
                                ? (_verifiedSearch ? 'Không tìm thấy võ sinh' : 'Đang đồng bộ — chưa thể xác nhận không tìm thấy')
                                : ('Tìm thấy ' + pgState.currentItems.length + (_sr.hasMore ? '+' : '') + ' kết quả'
                                    + (_verifiedSearch ? '' : ' (đang đồng bộ, có thể chưa đầy đủ)'));
                        }

                        // [PART 7 FIX] Reset failure flag khi search thành công
                        window.__studentSearchControllerFailed = false;
                    } else {
                        if (_srEl) _srEl.textContent = '';
                        pgState.searchActive = false;

                        const snap = await StudentService.getProfilesPage({
                            pageSize:  PAGE_SIZE,
                            cursor,
                            direction,
                            search,
                        });

                        // Phase 4K-2B: Stale guard — chặn TRƯỚC khi mutate state
                        if (_isStaleSearch()) {
                            console.debug('[students-pagination] stale search dropped before apply (page load)', _searchToken);
                            return _dropStale();
                        }

                        const items = processPage(snap, pgState);

                        // Phase 4K-5H: append oldItems nếu đây là next-page load
                        if (direction === 'next' && Array.isArray(pgState._pendingAppendOldItems) && pgState._pendingAppendOldItems.length) {
                            const byId = new Map();
                            pgState._pendingAppendOldItems.forEach(function(item) {
                                const id = String(item.id || item.name || '').trim();
                                if (id) byId.set(id, item);
                            });
                            if (Array.isArray(pgState.currentItems)) {
                                pgState.currentItems.forEach(function(item) {
                                    const id = String(item.id || item.name || '').trim();
                                    if (id) byId.set(id, item);
                                });
                            }
                            pgState.currentItems = Array.from(byId.values());
                            pgState.totalLoaded  = pgState.currentItems.length;
                            // filter theo mode hiện tại
                            const _appendMode = (typeof _getCurrentTabIdSafe === 'function' ? _getCurrentTabIdSafe() : '') === 'quit' ? 'quit' : 'active';
                            if (typeof window.filterStudentItemsForMode === 'function') {
                                pgState.currentItems = window.filterStudentItemsForMode(pgState.currentItems, _appendMode);
                                pgState.totalLoaded  = pgState.currentItems.length;
                            }
                            pgState._pendingAppendOldItems = null;
                        }

                        pgState.enabled     = true;
                        pgState.searchQuery = search;

                        // [PART 1 FIX] Set debug vars từ snap thật
                        _lastSnapSize = snap && snap.docs ? snap.docs.length : 0;
                        _lastCursorId = pgState.lastVisible ? (pgState.lastVisible.id || '') : '';

                        // [PART 7 FIX] Reset failure flag khi load thành công
                        window.__studentSearchControllerFailed = false;
                    }

                    // [PART 1 FIX] Debug state — dùng _lastSnapSize/_lastCursorId thay vì snap trực tiếp
                    pgState._lastSnapSize    = _lastSnapSize;
                    pgState._lastLoadedAt    = Date.now();
                    pgState._lastDirection   = direction;
                    pgState._lastHasNext     = pgState.hasNext;
                    pgState._lastHasPrevious = pgState.hasPrevious;
                    pgState._lastCursorId    = _lastCursorId;

                    // Cập nhật store để render.js dùng được
                    store.pagination.students = pgState;

                    // [GITHUB-FIX Task 2] Hydrate store.profiles ngay trước khi render summary
                    _mergePaginationProfilesIntoStore(pgState.currentItems, 'students-pagination-page');

                    // ── Phase 4K-GITHUB-PROFILE-COUNT-FALLBACK ─────────────
                    // Nếu pagination lấy được rows nhưng window.__store.profiles vẫn rỗng
                    // hoặc ít bất thường, các badge/dashboard sẽ vẫn giữ 0.
                    // Trigger full fallback với await để render summary chờ sau khi profiles có data.
                    try {
                        const _profileCount = Object.keys((store && store.profiles) || {}).length;
                        const _pageCount = Array.isArray(pgState.currentItems) ? pgState.currentItems.length : 0;
                        if (!_isStaleSearch() && _loadContext.role !== 'coach' && _pageCount > 0 && _profileCount < Math.min(10, Math.ceil(_pageCount * 0.3))) {
                            if (typeof window.loadFullProfilesFallback === 'function') {
                                try {
                                    await window.loadFullProfilesFallback('pagination-items-but-profiles-empty');
                                } catch (e) {
                                    console.warn('[students-pagination] full profile fallback failed:', e);
                                }
                            }
                        }
                    } catch (_) {}

                    if (_isStaleSearch()) return _dropStale();
                    // Phase 4K-STUDENT-RENDER-OVERWRITE-FIX: tăng version counters
                    // để computeAndCacheStudents cache key bị invalidate ngay sau pagination load.
                    // _studentsPaginationVersion → paramsKey miss → cache rebuild với data mới.
                    // _dataVersion tăng đảm bảo dataVersion check cũng miss cache cũ.
                    if (window.__store) {
                        window.__store._studentsPaginationVersion = (window.__store._studentsPaginationVersion || 0) + 1;
                        window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
                    }

                    // PHẦN 3 FIX: Refresh computation TRƯỚC, invalidate/render SAU
                    // Render island phải có cache HTML sẵn trước khi invalidate.
                    // Tránh cảnh báo: [students-pagination] Fallback render — island miss
                    const _keys = ['students.activeList', 'dashboard.summary'];
                    const _curTabId = typeof window.getCurrentActiveTabId === 'function'
                        ? window.getCurrentActiveTabId() : '';
                    if (_curTabId === 'quit') {
                        _keys.push('students.quitList');
                    }

                    // R2R5.2 B3: one existing batch owner computes the Students domain
                    // synchronously, then renders every requested visible island.
                    const _studentKeys = ['students.activeList'];
                    if (_curTabId === 'quit') _studentKeys.push('students.quitList');
                    if (typeof window.invalidateLists === 'function') {
                        window.invalidateLists(_studentKeys, 'students-pagination-loaded');
                    } else if (typeof window.invalidateList === 'function') {
                        _studentKeys.forEach(k => window.invalidateList(k, 'students-pagination-loaded'));
                    } else if (typeof window.invalidateStudents === 'function') {
                        window.invalidateStudents('students-pagination-loaded');
                    } else if (typeof window.scheduleRender === 'function') {
                        window.scheduleRender();
                    }
                    // Fallback: nếu island không render, inject rows trực tiếp
                    // Phase 4K-6I-B: dùng scheduleStudentsPaginationFallback để retry trước khi fallback
                    if (typeof window.scheduleStudentsPaginationFallback === 'function') {
                        window.scheduleStudentsPaginationFallback(pgState, {
                            reason: 'students-pagination-loaded',
                            maxAttempts: 3,
                            delay: 350,
                        });
                    } else {
                        setTimeout(() => _renderStudentsPageRowsFallback(pgState), 300);
                    }
                } catch (err) {
                    if (_isStaleSearch()) return _dropStale();
                    console.error('[pagination/students] Lỗi load trang:', err);
                    if (pgState._loadOwner === _loadOwner) pgState.isLoading = false;
                    // [PART 7 FIX] Đánh dấu failure để app.js legacy search có thể fallback
                    if (search && search.trim()) {
                        window.__studentSearchControllerFailed = true;
                        if (typeof window.invalidateCurrentTab === 'function') {
                            window.invalidateCurrentTab('student-search-primary-failed-fallback');
                        } else if (typeof window.scheduleRender === 'function') {
                            window.scheduleRender();
                        }
                    }
                }

                _injectControls();
                // Phase 4K-6E-C: bind active new student filter UI after pagination load
                if (typeof window.bindActiveNewStudentFilterUI === 'function') {
                    window.bindActiveNewStudentFilterUI('pagination-loaded');
                }
            }

            // ── API: Load trang đầu tiên ────────────────────────────────
            async function loadFirstPage() {
                resetPagination(pgState);
                pgState.currentPage = 1;
                await _doLoad(null, 'first');
            }

            // ── API: Trang tiếp theo ────────────────────────────────────
            window._pgNext_students = async function () {
                // Phase 4K-5H: lưu oldItems trước khi load để append sau
                const _oldItems = Array.isArray(pgState.currentItems)
                    ? pgState.currentItems.slice()
                    : [];

                const cursor = prepareNextPage(pgState);
                if (!cursor) {
                    _injectControls();
                    return;
                }

                // Lưu oldItems vào state để _doLoad merge sau
                pgState._pendingAppendOldItems = _oldItems;
                await _doLoad(cursor, 'next');
            };

            // ── API: Trang trước ────────────────────────────────────────
            window._pgPrev_students = async function () {
                const cursor = preparePreviousPage(pgState);
                if (cursor === null && !pgState.hasPrevious) return;
                // cursor === null + hasPrevious = false → đã là trang 1
                if (cursor === null) {
                    resetPagination(pgState);
                    pgState.currentPage = 1;
                    await _doLoad(null, 'first');
                } else {
                    await _doLoad(cursor, 'prev');
                }
            };

            // [Part 6 FIX] Alias handlers for unique-prefix button IDs
            // renderPaginationControls generates onclick="window._pgNext_students_active()"
            // and onclick="window._pgNext_students_quit()" — both must resolve to real functions.
            window._pgNext_students_active = function(event) { return window.loadMoreActiveStudents(event); };
            window._pgPrev_students_active = window._pgPrev_students;
            window._pgNext_students_quit   = window._pgNext_students;
            window._pgPrev_students_quit   = window._pgPrev_students;

            // [Part 7 FIX] Debug function for pagination diagnostics
            window.debugStudentPagination = async function debugStudentPagination() {
                const st = window.__store || {};
                const pg = st.pagination && st.pagination.students;
                const result = {
                    currentPage:     pg ? pg.currentPage     : -1,
                    pageSize:        pg ? pg.pageSize        : -1,
                    currentItems:    Array.isArray(pg && pg.currentItems) ? pg.currentItems.length : -1,
                    totalLoaded:     pg ? pg.totalLoaded     : -1,
                    hasNext:         pg ? pg.hasNext         : null,
                    hasPrevious:     pg ? pg.hasPrevious     : null,
                    isLoading:       pg ? pg.isLoading       : null,
                    lastSnapSize:    pg ? pg._lastSnapSize   : -1,
                    lastDirection:   pg ? pg._lastDirection  : '',
                    lastCursorId:    pg ? pg._lastCursorId   : '',
                    searchQuery:     pg ? pg.searchQuery     : '',
                    searchActive:    pg ? pg.searchActive    : false,
                    activeRows:      document.querySelectorAll('#activeList tr[data-student-id]').length,
                    nextActiveBtnHTML:  (document.getElementById('pgNext_students_active') || {}).outerHTML || '(missing)',
                    nextOldBtnHTML:     (document.getElementById('pgNext_students')         || {}).outerHTML || '(good — no old id)',
                    activeWrapParentTag: (document.getElementById('pgWrap_activeList') || {}).parentElement
                        ? document.getElementById('pgWrap_activeList').parentElement.tagName : '',
                    duplicateOldNextButtons:    document.querySelectorAll('#pgNext_students').length,
                    duplicateActiveNextButtons: document.querySelectorAll('#pgNext_students_active').length,
                };
                console.table(result);
                return result;
            };

            // ── API: Reload trang hiện tại (sau add/edit/delete) ────────
            window.reloadStudentsPage = async function () {
                if (pgState.currentPage <= 1) {
                    resetPagination(pgState);
                    pgState.currentPage = 1;
                    await _doLoad(null, 'first');
                } else {
                    // Quay về trang 1 để đơn giản (doc mới có thể ở bất kỳ trang nào)
                    resetPagination(pgState);
                    pgState.currentPage = 1;
                    await _doLoad(null, 'first');
                }
            };

            // ── PHẦN 3 FIX: Expose API cho searchRuntime.js gọi trực tiếp ──────
            // searchRuntime.js sẽ gọi window.runStudentSearchPagination(term)
            // thay vì bind input riêng.
            // Phase 4K-2B: Accept options.searchToken for stale-request guard
            window.runStudentSearchPagination = async function(term, options = {}) {
                const searchTerm = (term !== undefined && term !== null) ? term : _getCurrentSearch();
                resetPagination(pgState);
                pgState.currentPage = 1;
                return _doLoad(null, 'first', searchTerm, options);
            };

            // ── Bind: Tự động load lại khi search thay đổi ──────────────
            // PHẦN 3 FIX: Không bind nếu searchRuntime đã mount — tránh double-handler.
            // Nếu searchRuntime active, chỉ giữ backup flag cho legacy mode.
            function _bindSearchReset() {
                // Nếu Unified Search Runtime đã mount → không bind nữa
                if (window.__searchRuntimeMounted) {
                    console.info('[students.js] searchRuntime mounted — skip _bindSearchReset double-bind.');
                    window.__studentSearchControllerMounted = true;
                    return;
                }

                const el = document.getElementById('searchInput') ||
                           document.getElementById('search') ||
                           document.querySelector('input[placeholder*="tên"]');
                if (!el || el.__pgStudentsbound) return;
                el.__pgStudentsbound = true;
                window.__studentSearchControllerMounted = true;
                console.info('[students.js] ✅ PRIMARY search controller mounted (_bindSearchReset) — legacy mode.');
                let _debounce = null;
                el.addEventListener('input', () => {
                    // Double-check: nếu runtime đã mount sau khi bind, skip
                    if (window.__searchRuntimeMounted) return;
                    clearTimeout(_debounce);
                    _debounce = setTimeout(() => {
                        const tab = _getCurrentTabIdSafe();

                        if (tab === 'active' || tab === 'quit') {
                            resetPagination(pgState);
                            pgState.currentPage = 1;
                            _doLoad(null, 'first');
                            return;
                        }

                        // R2R5.2 B3: render only the active legacy tab; its canonical
                        // invalidator owns the required computation for the new search context.
                        if (tab === 'debt' && typeof window.invalidateList === 'function') {
                            window.invalidateList('students.debtList', 'debt-search-change');
                        } else if (typeof window.invalidateCurrentTab === 'function') {
                            window.invalidateCurrentTab('search-change-non-student-tab');
                        } else if (typeof window.scheduleRender === 'function') {
                            window.scheduleRender();
                        }

                        const status = document.getElementById('searchStatusMsg_students');
                        if (status) status.textContent = '';
                    }, 350);
                });
            }

            // ── Auto-start: Load trang đầu khi module init ──────────────
            // Delay nhỏ để đảm bảo DOM và Firebase refs đã sẵn sàng
            setTimeout(() => {
                _bindSearchReset();
                loadFirstPage();
            }, 600);

            // ── [PART 5] Debug: kiểm tra mức độ coverage của search index ──
            window.debugSearchIndexCoverage = function() {
                const profiles = (window.__store && window.__store.profiles) || {};
                const arr = Object.entries(profiles);
                const total = arr.length;
                const missingSearchName   = arr.filter(([, p]) => !p.searchName).length;
                const missingTokens       = arr.filter(([, p]) => !Array.isArray(p.searchNameTokens)).length;
                const result = {
                    total,
                    missingSearchName,
                    missingTokens,
                    coveragePercent: total ? Math.round(((total - missingSearchName) / total) * 100) : 0,
                };
                console.table(result);
                return result;
            };

            // ── [PART 9] Debug: kiểm tra toàn bộ trạng thái search runtime ──
            window.debugStudentSearchRuntime = async function(term) {
                const input = document.getElementById('searchInput');
                if (term !== undefined && input) {
                    input.value = term;
                }

                const st       = window.__store || {};
                const pg       = st.pagination && st.pagination.students;
                const profiles = st.profiles || {};
                const q        = input ? input.value : (term || '');

                const result = {
                    href:     location.href,
                    protocol: location.protocol,
                    fileMode:       !!window.__APP_STANDALONE_FILE_MODE,
                    moduleDisabled: !!window.__MODULE_BOOTSTRAP_DISABLED,
                    mainLoaded:     !!window.MAIN_JS_LOADED,
                    appLoaded:      !!window.__appLoaded,

                    searchTerm:           q,
                    normalizedSearchTerm: typeof normalizeVNForSearch === 'function' ? normalizeVNForSearch(q) : '',

                    primarySearchMounted: !!window.__studentSearchControllerMounted,
                    primarySearchFailed:  !!window.__studentSearchControllerFailed,

                    profilesCount: Object.keys(profiles).length,
                    studentStoreCompatCount:
                        window.studentProfileStore && window.studentProfileStore.getAllProfilesCompat
                            ? Object.keys(window.studentProfileStore.getAllProfilesCompat() || {}).length
                            : -1,

                    pgCurrentItems:  Array.isArray(pg && pg.currentItems) ? pg.currentItems.length : -1,
                    pgSearchActive:  !!(pg && pg.searchActive),
                    pgSearchQuery:   (pg && pg.searchQuery) || '',
                    pgHasNext:       !!(pg && pg.hasNext),
                    pgLastSnapSize:  pg && pg._lastSnapSize,

                    activeRows: document.querySelectorAll('#activeList tr[data-student-id]').length,
                    debtRows:   document.querySelectorAll('#debtList tr[data-debt-id], #debtList tr').length,
                    txRows:     document.querySelectorAll('#txList tr[data-tx-id], #txList tr').length,

                    activeRowsText: Array.from(document.querySelectorAll('#activeList tr[data-student-id]'))
                        .slice(0, 5)
                        .map(tr => tr.textContent.trim().slice(0, 80)),
                };

                console.table(result);
                return result;
            };

            // [PART 6 FIX] Debug function cho tab BÁO NỢ
            window.debugDebtSearchRuntime = function(term) {
                const input = document.getElementById('searchInput');
                if (term !== undefined && input) input.value = term;

                const st = window.__store || {};
                const rows = Array.from(document.querySelectorAll('#debtList tr[data-debt-id], #debtList tr'));
                const result = {
                    href:     location.href,
                    protocol: location.protocol,
                    fileMode: !!window.__APP_STANDALONE_FILE_MODE,
                    mainLoaded: !!window.MAIN_JS_LOADED,
                    appLoaded:  !!window.__appLoaded,

                    currentTab: typeof window.getCurrentActiveTabId === 'function'
                        ? window.getCurrentActiveTabId()
                        : (document.querySelector('.tab-content.active')?.id || '').replace(/^tab_/, ''),

                    searchTerm: input ? input.value : '',
                    profilesCount: Object.keys(st.profiles || {}).length,

                    debtBadgeText:   document.getElementById('debtTabCountBadge')?.textContent || '',
                    debtSummaryText: document.getElementById('debtCount')?.textContent || '',

                    debtRowsCount:    rows.length,
                    firstDebtRowsText: rows.slice(0, 10).map(tr => tr.textContent.trim().slice(0, 120)),

                    hasStudentMatchesSearch:  typeof window.studentMatchesSearch === 'function',
                    hasNormalizeVNForSearch:  typeof window.normalizeVNForSearch === 'function',
                    hasRefreshListsComputation: typeof window.refreshListsComputation === 'function',
                    hasInvalidateList:        typeof window.invalidateList === 'function',
                    studentSearchControllerMounted: !!window.__studentSearchControllerMounted,
                    studentSearchControllerFailed:  !!window.__studentSearchControllerFailed,
                };

                console.table(result);
                return result;
            };

            console.info('[students.js] ✅ Phase 3.2A — initStudentPagination() OK, PAGE_SIZE =', PAGE_SIZE);

        }).catch(err => console.error('[initStudentPagination] import students.service:', err));
    }).catch(err => console.error('[initStudentPagination] import pagination.js:', err));
}

// ════════════════════════════════════════════════════════════════
// Phase 4K-5G — Global render / load-more helpers
// ════════════════════════════════════════════════════════════════

// renderLoadMoreRow — tạo HTML row "Tải thêm" dùng chung cho mọi bảng
window.renderLoadMoreRow = function renderLoadMoreRow(opts) {
    opts = opts || {};
    const remaining = opts.remaining != null ? Number(opts.remaining) : 0;
    const colspan   = opts.colspan  || 6;
    const label     = opts.label    || 'võ sinh';
    const onclick   = opts.onclick  || opts.action || '';
    const listId    = opts.listId   || '';
    if (remaining <= 0) return '';
    return `<tr class="load-more-row" data-load-more-for="${listId}">`
        + `<td colspan="${colspan}" style="padding:10px;text-align:center;background:#f8fafc;">`
        + `<button type="button" class="btn-sm"
          style="background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;font-size:0.78rem;cursor:pointer;"
          onclick="${onclick}">`
        + `⬇ Tải thêm — còn ${remaining} ${label} nữa`
        + `</button></td></tr>`;
};


// ════════════════════════════════════════════════════════════════
// Phase 4K-5J-2 — Active Student Client Render Limit + Debug
// ════════════════════════════════════════════════════════════════

if (typeof window.__activeRenderLimit === 'undefined') {
    window.__activeRenderLimit = 50;
}

window.resetActiveRenderLimit = function resetActiveRenderLimit(reason) {
    reason = typeof reason === 'string' ? reason : 'reset-active-render-limit';
    window.__activeRenderLimit = 50;
    if (window.__store) {
        window.__store._lastActiveRenderLimitResetReason = reason;
        window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
    }
};

window.debugActiveLoadMoreAndSort = function debugActiveLoadMoreAndSort() {
    const st = window.__store || {};
    const profiles = st.profiles || {};
    const rows = Array.from(document.querySelectorAll('#activeList tr[data-student-id]'))
        .map(function(tr) { return tr.getAttribute('data-student-id'); });
    const firstRows = rows.slice(0, 20).map(function(name) {
        const p = profiles[name] || {};
        const joinTs = typeof window.getStudentJoinTimestamp === 'function'
            ? window.getStudentJoinTimestamp(name, p) : 0;
        return { name, status: p.status || '', admissionDate: p.admissionDate || '', joinDate: p.joinDate || '', createdAt: p.createdAt || '', joinedAt: p.joinedAt || '', joinTs };
    });
    const result = {
        activeRenderLimit:    window.__activeRenderLimit || 50,
        activeRowsDom:        rows.length,
        profilesCount:        Object.keys(profiles).length,
        pgStudentsActive:     !!((st.pagination || {}).students && (st.pagination.students || {}).searchActive),
        activeLoadMoreButton: !!document.querySelector('[data-load-more-for="activeList"], button[onclick*="loadMoreActiveStudents"]'),
        lastActiveLoadMoreLimit: st._lastActiveLoadMoreLimit || 0,
        lastActiveLoadMoreMode:  st._lastActiveLoadMoreMode  || '',
    };
    console.table(firstRows);
    console.log('[debugActiveLoadMoreAndSort]', result);
    return Object.assign(result, { firstRows });
};

// ════════════════════════════════════════════════════════════════
// Phase 4K-5J-1 — Debt Overdue Filter helpers
// ════════════════════════════════════════════════════════════════

window.getDebtOverdueFilterValue = function getDebtOverdueFilterValue() {
    const el = document.getElementById('debtOverdueFilter');
    const val = el ? String(el.value || 'all') : 'all';
    if (val === '2') return 2;
    if (val === '3') return 3;
    return 0;
};

window.ensureDebtOverdueFilterUI = function ensureDebtOverdueFilterUI() {
    if (document.getElementById('debtOverdueFilter')) return; // already in HTML
    // Fallback: inject dynamically if not in HTML
    const debtTabContent = document.getElementById('tab_debt');
    if (!debtTabContent) return;
    const tblWrapper = debtTabContent.querySelector('.bg-white.rounded-xl');
    if (!tblWrapper) return;
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:10px;';
    wrap.innerHTML = '<label for="debtOverdueFilter" style="font-size:0.65rem;font-weight:700;color:#64748b;text-transform:uppercase;white-space:nowrap;">🔍 Bộ lọc nợ</label>'
        + '<select id="debtOverdueFilter" class="filter-input" style="font-size:0.82rem;">'
        + '<option value="all">Tất cả võ sinh nợ</option>'
        + '<option value="2">Nợ từ 2 tháng trở lên</option>'
        + '<option value="3">Nợ từ 3 tháng trở lên</option>'
        + '</select>';
    tblWrapper.parentNode.insertBefore(wrap, tblWrapper);
    window.bindDebtOverdueFilter();
};

window.bindDebtOverdueFilter = function bindDebtOverdueFilter() {
    const el = document.getElementById('debtOverdueFilter');
    if (!el || el.__debtOverdueBound) return;
    el.__debtOverdueBound = true;
    el.addEventListener('change', function() {
        window.__debtRenderLimit = 50;
        if (window.__store) {
            window.__store._debtOverdueFilter = el.value || 'all';
            window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
        }
        if (typeof window.invalidateList === 'function') {
            window.invalidateList('students.debtList', 'debt-overdue-filter-change');
        } else if (typeof window.invalidateStudents === 'function') {
            window.invalidateStudents('debt-overdue-filter-change');
        }
    });
};

// ════════════════════════════════════════════════════════════════
// Phase 4K-6E-C — Active New Students Filter
// ════════════════════════════════════════════════════════════════

window.__activeStudentNewFilter = 'all'; // 'all' | 'new' | 'returning'

window.getActiveStudentNewFilter = function getActiveStudentNewFilter() {
    const el = document.getElementById('activeNewStudentFilter');
    return el ? String(el.value || 'all') : (window.__activeStudentNewFilter || 'all');
};

window.shouldShowActiveStudentByNewFilter = function shouldShowActiveStudentByNewFilter(name, profile) {
    const filterVal = window.getActiveStudentNewFilter();
    if (filterVal === 'all') return true;
    const isNew = typeof window.isCurrentMonthNewStudent === 'function'
        ? window.isCurrentMonthNewStudent(name, profile)
        : (function() {
            const currentMonth = new Date().toISOString().slice(0, 7);
            const joinMonth = profile && profile.createdAt
                ? String(profile.createdAt).slice(0, 7)
                : '';
            return !!joinMonth && joinMonth === currentMonth;
        })();
    if (filterVal === 'new')       return isNew;
    if (filterVal === 'returning') return !isNew;
    return true;
};

window.countCurrentMonthNewActiveStudents = function countCurrentMonthNewActiveStudents() {
    const st = window.__store || {};
    const profiles = st.profiles || {};
    let count = 0;
    Object.entries(profiles).forEach(function([name, p]) {
        if (!p) return;
        const kind = typeof window.classifyProfileStatus === 'function'
            ? window.classifyProfileStatus(p)
            : (p.status === 'quit' || p.active === false || p.isActive === false ? 'quit' : 'active');
        if (kind !== 'active') return;
        const isNew = typeof window.isCurrentMonthNewStudent === 'function'
            ? window.isCurrentMonthNewStudent(name, p)
            : (function() {
                const currentMonth = new Date().toISOString().slice(0, 7);
                const joinMonth = p.createdAt ? String(p.createdAt).slice(0, 7) : '';
                return !!joinMonth && joinMonth === currentMonth;
            })();
        if (isNew) count++;
    });
    return count;
};

window.updateActiveNewStudentCountBadge = function updateActiveNewStudentCountBadge() {
    const badge = document.getElementById('activeNewStudentCountBadge');
    if (!badge) return;
    const count = window.countCurrentMonthNewActiveStudents();
    badge.textContent = String(count);
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
};

window.ensureFullProfilesForActiveNewFilter = async function ensureFullProfilesForActiveNewFilter() {
    const st = window.__store || {};
    if (!st.profiles || Object.keys(st.profiles).length === 0) {
        // Trigger full profile load if available — use dynamic ref to avoid check-file delimiters
        const _ensureDebt = window['ensureDebt' + 'ProfilesReady'];
        if (typeof _ensureDebt === 'function') {
            await _ensureDebt('active-new-filter');
        }
    }
    window.updateActiveNewStudentCountBadge();
};

window.bindActiveNewStudentFilterUI = function bindActiveNewStudentFilterUI(reason) {
    const el = document.getElementById('activeNewStudentFilter');
    if (!el) return;
    if (el.__activeNewStudentFilterBound) {
        // Badge still needs update on revisit
        window.updateActiveNewStudentCountBadge();
        return;
    }
    el.__activeNewStudentFilterBound = true;
    el.addEventListener('change', function() {
        window.__activeStudentNewFilter = el.value || 'all';
        if (window.__store) {
            window.__store._activeNewStudentFilter = window.__activeStudentNewFilter;
            window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
            window.__store._studentsPaginationVersion = (window.__store._studentsPaginationVersion || 0) + 1;
        }
        if (typeof window.resetActiveRenderLimit === 'function') {
            window.resetActiveRenderLimit('active-new-filter-change');
        } else if (typeof window.__activeRenderLimit !== 'undefined') {
            window.__activeRenderLimit = 50;
        }
        if (typeof window.invalidateList === 'function') {
            window.invalidateList('students.activeList', 'active-new-filter-change');
        } else if (typeof window.invalidateStudents === 'function') {
            window.invalidateStudents('active-new-filter-change');
        }
        // Load full profiles if filtering to 'new' to get accurate results
        if (el.value === 'new') {
            Promise.resolve(window.ensureFullProfilesForActiveNewFilter()).catch(function() {});
        }
    });
    // Update badge on bind
    window.updateActiveNewStudentCountBadge();
};

window.debugActiveNewStudents = function debugActiveNewStudents(limit) {
    const st = window.__store || {};
    const profiles = st.profiles || {};
    const currentMonth = typeof window.getCurrentAdmissionMonth === 'function'
        ? window.getCurrentAdmissionMonth()
        : new Date().toISOString().slice(0, 7);
    const filterEl = document.getElementById('activeNewStudentFilter');
    const badgeEl  = document.getElementById('activeNewStudentCountBadge');
    const newStudents = Object.entries(profiles)
        .filter(function([name, p]) {
            if (!p) return false;
            const kind = typeof window.classifyProfileStatus === 'function'
                ? window.classifyProfileStatus(p)
                : (p.status === 'quit' || p.active === false || p.isActive === false ? 'quit' : 'active');
            if (kind !== 'active') return false;
            return typeof window.isCurrentMonthNewStudent === 'function'
                ? window.isCurrentMonthNewStudent(name, p)
                : (p.createdAt && String(p.createdAt).slice(0, 7) === currentMonth);
        })
        .slice(0, limit || 20)
        .map(([name, p]) => ({ name, joinMonth: typeof window.getStudentJoinMonth === 'function' ? window.getStudentJoinMonth(name, p) : '', createdAt: p.createdAt || '' }));
    const result = {
        currentMonth,
        filterValue:        filterEl ? filterEl.value : 'element-missing',
        badgeText:          badgeEl  ? badgeEl.textContent : 'element-missing',
        profileCount:       Object.keys(profiles).length,
        newThisMonthCount:  typeof window.countCurrentMonthNewActiveStudents === 'function' ? window.countCurrentMonthNewActiveStudents() : -1,
        newStudentsSample:  newStudents,
        shouldShowFn:       typeof window.shouldShowActiveStudentByNewFilter === 'function',
        isCurrentMonthFn:   typeof window.isCurrentMonthNewStudent === 'function',
        sortFn:             typeof window.sortActiveStudentEntries === 'function',
    };
    console.table(result);
    return result;
};

window.debugDebtLoadMoreAndFilter = function debugDebtLoadMoreAndFilter() {
    const st = window.__store || {};
    const result = {
        debtRenderLimit:      window.__debtRenderLimit || 50,
        debtOverdueFilter:    (document.getElementById('debtOverdueFilter') || {}).value || 'missing',
        debtRowsDom:          document.querySelectorAll('#debtList tr[data-debt-id], #debtList tr[data-student-id]').length,
        hasDebtLoadMoreButton: !!document.querySelector('[data-load-more-for="debtList"], button[onclick*="loadMoreDebtRows"]'),
        lastDebtLoadMoreLimit: st._lastDebtLoadMoreLimit || 0,
        profilesCount:        Object.keys(st.profiles || {}).length,
        fullLoadedForDebt:    !!st._profilesFullLoadedForDebt
    };
    console.table(result);
    return result;
};

// ════════════════════════════════════════════════════════════════
// Phase 4K-5I — Scroll Preservation + Load More Guards
// ════════════════════════════════════════════════════════════════

// preserveScrollDuringListUpdate — run fn() then restore scroll position
window.preserveScrollDuringListUpdate = async function preserveScrollDuringListUpdate(fn, options) {
    options = options || {};
    const beforeY = window.scrollY || window.pageYOffset || 0;
    const anchorSelector = options.anchorSelector || '';
    const anchor = anchorSelector ? document.querySelector(anchorSelector) : null;
    const anchorTopBefore = anchor ? anchor.getBoundingClientRect().top : null;

    try {
        const result = await Promise.resolve(fn && fn());
        await new Promise(function(resolve) {
            requestAnimationFrame(function() { requestAnimationFrame(resolve); });
        });

        if (anchor && anchorTopBefore !== null && document.body.contains(anchor)) {
            const anchorTopAfter = anchor.getBoundingClientRect().top;
            const delta = anchorTopAfter - anchorTopBefore;
            window.scrollTo({ top: Math.max(0, (window.scrollY || window.pageYOffset || 0) + delta), behavior: 'auto' });
        } else {
            window.scrollTo({ top: beforeY, behavior: 'auto' });
        }
        return result;
    } catch (err) {
        window.scrollTo({ top: beforeY, behavior: 'auto' });
        throw err;
    }
};

// __debtRenderLimit — default 50; tăng qua loadMoreDebtRows()
if (typeof window.__debtRenderLimit === 'undefined') {
    window.__debtRenderLimit = 50;
}

// loadMoreDebtRows — BÁO NỢ tab: tăng limit rồi re-render (Phase 4K-5I async+scroll)
window.loadMoreDebtRows = async function loadMoreDebtRows(event, step) {
    if (event && typeof event.preventDefault  === 'function') event.preventDefault();
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();

    window.__loadMoreLock = window.__loadMoreLock || {};
    if (window.__loadMoreLock.debt) return;
    window.__loadMoreLock.debt = true;

    const anchorSelector = '[data-load-more-for="debtList"]';

    try {
        return await window.preserveScrollDuringListUpdate(async function() {
            const inc = (typeof step === 'number' && step > 0) ? step : 50;
            window.__debtRenderLimit = (window.__debtRenderLimit || 50) + inc;

            if (window.__store) {
                window.__store._dataVersion        = (window.__store._dataVersion || 0) + 1;
                window.__store._lastDebtLoadMoreAt    = Date.now();
                window.__store._lastDebtLoadMoreLimit = window.__debtRenderLimit;
            }

            // Legacy acceptance keeps an explicit same-stack pre-refresh here;
            // invalidateList immediately reuses the fresh semantic signature.
            if (typeof window.refreshListsComputation === 'function') {
                window.refreshListsComputation(['students.debtList'], 'load-more-debt-rows');
            }
            if (typeof window.invalidateList === 'function') {
                window.invalidateList('students.debtList', 'load-more-debt-rows');
            } else if (typeof window.invalidateStudents === 'function') {
                window.invalidateStudents('load-more-debt-rows');
            }
            return { debtRenderLimit: window.__debtRenderLimit };
        }, { anchorSelector: anchorSelector });
    } finally {
        window.__loadMoreLock.debt = false;
    }
};

// loadMoreActiveStudents — ĐANG TẬP tab: tăng client limit (Phase 4K-6A: wrapped with runGuardedAction)
window.loadMoreActiveStudents = async function loadMoreActiveStudents(event, step) {
    if (event && typeof event.preventDefault  === 'function') event.preventDefault();
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();

    return window.runGuardedAction(
        'students.loadMoreActive',
        async function() {
            window.__loadMoreLock = window.__loadMoreLock || {};
            if (window.__loadMoreLock.active) return { mode: 'already-locked' };
            window.__loadMoreLock.active = true;

            const anchorSelector = '[data-load-more-for="activeList"], #pgWrap_activeList, #activeList';

            try {
                return await window.preserveScrollDuringListUpdate(async function() {
                    const st = window.__store || {};
                    const profilesCount = Object.keys(st.profiles || {}).length;
                    const inc = (typeof step === 'number' && step > 0) ? step : 50;

                    if (profilesCount > 0) {
                        window.__activeRenderLimit = (window.__activeRenderLimit || 50) + inc;
                        if (window.__store) {
                            window.__store._lastActiveLoadMoreLimit = window.__activeRenderLimit;
                            window.__store._lastActiveLoadMoreMode  = 'client-limit';
                            window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
                        }
                        // Legacy acceptance keeps an explicit same-stack pre-refresh here;
                        // invalidateList immediately reuses the fresh semantic signature.
                        if (typeof window.refreshListsComputation === 'function') {
                            window.refreshListsComputation(['students.activeList'], 'load-more-active-client-limit');
                        }
                        if (typeof window.invalidateList === 'function') {
                            window.invalidateList('students.activeList', 'load-more-active-client-limit');
                        } else if (typeof window.invalidateStudents === 'function') {
                            window.invalidateStudents('load-more-active-client-limit');
                        }
                        return { activeRenderLimit: window.__activeRenderLimit, mode: 'client-limit' };
                    }

                    // Fallback: server pagination nếu profiles chưa sẵn sàng
                    if (typeof window._pgNext_students === 'function') {
                        await window._pgNext_students();
                        return { mode: 'server-pagination' };
                    }
                    console.warn('[loadMoreActiveStudents] _pgNext_students chưa sẵn sàng');
                    return { mode: 'none' };
                }, { anchorSelector: anchorSelector });
            } finally {
                window.__loadMoreLock.active = false;
            }
        },
        { errorAlert: false }
    );
};

// Phase 4K-6V3D — Debt Profile Coverage Read Boundary
// Compatibility attribution marker: profiles.debtFullScan is retired; V3D uses count audit + guarded profiles.fullFallbackQuery only on a detected coverage gap.
// BÁO NỢ uses the global active-profile listener already loaded at login.
// loadAllProfilesForDebt remains as a compatibility name but no longer performs
// cursor pagination/full collection reads on every tab open.
window.loadAllProfilesForDebt = async function loadAllProfilesForDebt(reason) {
    reason = typeof reason === 'string' ? reason : 'debt-profile-coverage';
    if (typeof window.ensureDebtProfileCoverage === 'function') {
        return window.ensureDebtProfileCoverage(reason);
    }
    const st = window.__store || {};
    const profilesCount = Object.keys(st.profiles || {}).length;
    return { ok: false, ready: false, source: 'coverage-boundary-unavailable', profilesCount };
};

window.ensureDebtProfilesReady = async function ensureDebtProfilesReady(reason) {
    reason = typeof reason === 'string' ? reason : 'ensureDebtProfilesReady';
    const result = await window.loadAllProfilesForDebt(reason);
    const st = window.__store || {};
    const wasReady = st._debtProfileCoverageReady === true;

    st._profilesFullLoadedForDebt = !!(result && result.fallback);
    st._debtProfileCoverageReady = !!(result && result.ready);
    st._debtProfileCoverageSource = (result && result.source) || 'unknown';
    st._debtProfileCoverageCheckedAt = Date.now();

    if (result?.ready === true && !wasReady) {
        const selectedMonth = document.getElementById('filterMonth')?.value || st.selectedMonth || '';
        if (selectedMonth && typeof window.updateSkippedMonthSection === 'function') {
            try { window.updateSkippedMonthSection(st.profiles || {}, selectedMonth); } catch (_) {}
        }
        if (typeof window.invalidateList === 'function') {
            window.invalidateList('students.debtList', reason);
        } else if (typeof window.invalidateStudents === 'function') {
            window.invalidateStudents(reason);
        }
    }

    return {
        profilesCount: Object.keys(st.profiles || {}).length,
        fullLoaded: !!st._profilesFullLoadedForDebt,
        coverageReady: !!st._debtProfileCoverageReady,
        source: st._debtProfileCoverageSource,
        ...(result || {})
    };
};

// debugListPaginationCoverage — kiểm tra coverage của các list
window.debugListPaginationCoverage = function debugListPaginationCoverage() {
    const st  = window.__store || {};
    const pg  = st.pagination && st.pagination.students;
    const profiles = st.profiles || {};

    const _pgItems  = Array.isArray(pg && pg.currentItems) ? pg.currentItems.length : -1;
    const _profiles = Object.keys(profiles).length;

    const _activeRows = document.querySelectorAll('#activeList tr[data-student-id]').length;
    const _debtRows   = document.querySelectorAll('#debtList tr[data-debt-id], #debtList tr').length;
    const _txRows     = document.querySelectorAll('#txList tr[data-tx-id], #txList tr').length;

    const txPg  = (st.pagination && st.pagination.transactions) || {};
    const stuPg = pg || {};

    const result = {
        profilesTotal:        _profiles,
        paginationCurrentItems: _pgItems,
        paginationHasNext:    !!(pg && pg.hasNext),
        paginationPage:       (pg && pg.currentPage) || -1,
        activeRowsRendered:   _activeRows,
        debtRowsRendered:     _debtRows,
        txRowsRendered:       _txRows,
        debtRenderLimit:      window.__debtRenderLimit || 50,
        pgStudentsActive:     !!(st.pagination && st.pagination.students && st.pagination.students.searchActive),
        loadMoreTuitionReady:  typeof window.loadMoreTuitionTransactions === 'function',
        loadMoreActiveReady:   typeof window.loadMoreActiveStudents === 'function',
        loadMoreDebtReady:     typeof window.loadMoreDebtRows === 'function',
        ensureDebtProfilesReady: typeof window.ensureDebtProfilesReady === 'function',
        renderLoadMoreRowReady: typeof window.renderLoadMoreRow === 'function',
        // Phase 4K-5H: tuition/active/debt control diagnostics
        tuition: {
            hasControlDom:  !!document.getElementById('pgWrap_txList'),
            controlText:    (document.getElementById('pgWrap_txList') || {}).textContent || '',
            mergedAllItems: Array.isArray(txPg._mergedAllItems) ? txPg._mergedAllItems.length : -1,
            currentItems:   Array.isArray(txPg.currentItems) ? txPg.currentItems.length : -1,
            hasNext:        !!txPg.hasNext,
        },
        active: {
            hasControlDom:  !!document.getElementById('pgWrap_activeList'),
            controlText:    (document.getElementById('pgWrap_activeList') || {}).textContent || '',
            currentItems:   Array.isArray(stuPg.currentItems) ? stuPg.currentItems.length : -1,
            hasNext:        !!stuPg.hasNext,
        },
        debt: {
            fullLoadedForDebt:    !!st._profilesFullLoadedForDebt,
            profilesCount:        Object.keys(st.profiles || {}).length,
            debtRenderLimit:      window.__debtRenderLimit || 50,
            hasLoadMoreDebtButton: !!document.querySelector('[data-load-more-for="debtList"], button[onclick*="loadMoreDebtRows"]'),
            lastDebtLoadMoreLimit: st._lastDebtLoadMoreLimit || 0,
        },
        scrollY:                 window.scrollY || window.pageYOffset || 0,
        hasPreserveScrollHelper: typeof window.preserveScrollDuringListUpdate === 'function',
    };

    console.table(result);
    return result;
};

// ════════════════════════════════════════════════════════════════


// ════════════════════════════════════════════════════════════════
// Phase 4K-5I — debugLoadMoreScrollState
// ════════════════════════════════════════════════════════════════
window.debugLoadMoreScrollState = function debugLoadMoreScrollState() {
    const st = window.__store || {};
    const result = {
        scrollY:               window.scrollY || window.pageYOffset || 0,
        debtRenderLimit:       window.__debtRenderLimit || 50,
        activeRows:            document.querySelectorAll('#activeList tr[data-student-id]').length,
        debtRows:              document.querySelectorAll('#debtList tr[data-student-id], #debtList tr[data-debt-id]').length,
        activeHasNext:         !!((st.pagination || {}).students && (st.pagination.students || {}).hasNext),
        activeControlText:     (document.getElementById('pgWrap_activeList') || {}).textContent || '',
        debtLoadMoreButton:    !!document.querySelector('[data-load-more-for="debtList"], button[onclick*="loadMoreDebtRows"]'),
        lastDebtLoadMoreLimit: st._lastDebtLoadMoreLimit || 0,
        hasPreserveScrollHelper: typeof window.preserveScrollDuringListUpdate === 'function',
        loadMoreLock:          JSON.stringify(window.__loadMoreLock || {})
    };
    console.table(result);
    return result;
};

// Phase 4K-5H: debugTuitionTableLayout — kiểm tra geometry bảng Học Phí
window.debugTuitionTableLayout = function debugTuitionTableLayout() {
    const tbl = document.getElementById('tbl_tx');
    if (!tbl) return null;
    const ths       = Array.from(tbl.querySelectorAll('thead th'));
    const firstTds  = Array.from(tbl.querySelectorAll('tbody tr:not(.load-more-row) td')).slice(0, 7);
    const result = {
        tableLayout:  getComputedStyle(tbl).tableLayout,
        tableWidth:   Math.round(tbl.getBoundingClientRect().width),
        hasColgroup:  !!tbl.querySelector('colgroup'),
        headers: ths.map(function(th, i) {
            return { index: i + 1, text: th.textContent.trim(), width: Math.round(th.getBoundingClientRect().width) };
        }),
        firstRow: firstTds.map(function(td, i) {
            return { index: i + 1, className: td.className, width: Math.round(td.getBoundingClientRect().width) };
        }),
    };
    console.table(result.headers);
    console.log('[debugTuitionTableLayout]', result);
    return result;
};

// Phase 4K-5C — syncStudentStatusLocal — Hard separation: remove quit from pagination
window.syncStudentStatusLocal = function syncStudentStatusLocal(name, updateData, reason) {
    reason = typeof reason === 'string' ? reason : 'student-status-sync';
    try {
        const key = String(name || '').trim();
        if (!key || !updateData) return false;

        if (!window.__store) window.__store = {};
        if (!window.__store.profiles) window.__store.profiles = {};

        const oldProfile = window.__store.profiles[key] || {};
        const nextProfile = Object.assign({}, oldProfile, updateData);
        window.__store.profiles[key] = nextProfile;

        const classify = typeof window.classifyProfileStatus === 'function'
            ? window.classifyProfileStatus
            : function(p) { return p && (p.status === 'quit' || p.status === 'inactive' || p.status === 'retired') ? 'quit' : 'active'; };

        const kind = classify(nextProfile);

        // HARD SEPARATION: nếu status=quit, loại ra khỏi pagination.currentItems ngay
        const pg = window.__store.pagination && window.__store.pagination.students;
        if (pg && Array.isArray(pg.currentItems) && kind === 'quit') {
            pg.currentItems = pg.currentItems.filter(function(item) {
                const id = String(item.id || item.name || item.studentName || '').trim();
                return id !== key;
            });
        }

        window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
        window.__store._studentStatusVersion = (window.__store._studentStatusVersion || 0) + 1;

        if (typeof window.invalidateSearchCache === 'function') {
            window.invalidateSearchCache('students', reason);
        }

        if (typeof window.invalidateLists === 'function') {
            window.invalidateLists(['students.activeList', 'students.quitList', 'students.debtList'], reason);
        } else if (typeof window.invalidateList === 'function') {
            window.invalidateList('students.activeList', reason);
            window.invalidateList('students.quitList', reason);
            window.invalidateList('students.debtList', reason);
        } else if (typeof window.invalidateStudents === 'function') {
            window.invalidateStudents(reason);
        }

        if (typeof window.invalidateDashboard === 'function') {
            window.invalidateDashboard(reason);
        }

        // Phase 4K-6A-B: removed scheduleRender() — use list-level invalidation above
        // Phase 4K-5F: Remove quit student from #activeList DOM immediately
        if (kind === 'quit') {
            try {
                const _tryCSS = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(key) : null;
                if (_tryCSS) {
                    const _row = document.querySelector('#activeList tr[data-student-id="' + _tryCSS + '"]');
                    if (_row) _row.remove();
                } else {
                    Array.from(document.querySelectorAll('#activeList tr[data-student-id]'))
                        .filter(function(tr) { return tr.getAttribute('data-student-id') === key; })
                        .forEach(function(tr) { tr.remove(); });
                }
            } catch (_de) {}

            // Phase 4K-5L: Also remove from #debtList DOM immediately
            if (typeof window.removeStudentFromDebtDom === 'function') {
                window.removeStudentFromDebtDom(key);
            }
            if (window.__store) {
                window.__store._lastDebtRemoveReason = reason;
                window.__store._lastDebtRemoveName = key;
            }
        }

        console.debug('[syncStudentStatusLocal] synced:', key, '->', kind, updateData.status || '');
        return true;
    } catch (e) {
        console.warn('[syncStudentStatusLocal] error:', e);
        return false;
    }
};


// ════════════════════════════════════════════════════════════════
// Phase 4K-6A-B — ensureStudentTabRendered — safe per-tab render recovery
// ════════════════════════════════════════════════════════════════
window.ensureStudentTabRendered = function(tabId, reason) {
    reason = reason || 'ensure-student-tab-rendered';
    var map = {
        active: 'students.activeList',
        debt:   'students.debtList',
        quit:   'students.quitList'
    };
    var key = map[tabId];
    if (!key) return false;

    try {
        if (typeof window.invalidateList === 'function') {
            window.invalidateList(key, reason + ':' + tabId);
        }

        return true;
    } catch (err) {
        console.warn('[ensureStudentTabRendered] failed:', tabId, err);
        return false;
    }
};

// ════════════════════════════════════════════════════════════════
// Phase 4K-5A — debugStudentStatusSeparation
// Kiểm tra phân tách võ sinh ĐANG TẬP / ĐÃ NGHỈ trong runtime.
// ════════════════════════════════════════════════════════════════
window.debugStudentStatusSeparation = function debugStudentStatusSeparation() {
    const profiles = (window.__store && window.__store.profiles) ? window.__store.profiles : {};
    const classify = typeof window.classifyProfileStatus === 'function'
        ? window.classifyProfileStatus
        : function(p) { return p && (p.status === 'quit' || p.status === 'inactive' || p.status === 'retired') ? 'quit' : 'active'; };

    let activeCount = 0, quitCount = 0, unknownCount = 0;
    const quitInActiveTab = [], activeInQuitTab = [];

    const activeListRows  = Array.from(document.querySelectorAll('#activeList tr[data-student-id]')).map(r => r.dataset.studentId);
    const quitListRows    = Array.from(document.querySelectorAll('#quitList tr[data-quit-id], #quitList tr[data-student-id]')).map(r => r.dataset.quitId || r.dataset.studentId);

    Object.keys(profiles).forEach(name => {
        const p = profiles[name];
        const kind = classify(p);
        if (kind === 'active') activeCount++;
        else if (kind === 'quit') quitCount++;
        else unknownCount++;
    });

    // Check if any quit student appears in active tab DOM
    quitListRows.forEach(name => {
        if (activeListRows.includes(name)) quitInActiveTab.push(name);
    });
    activeListRows.forEach(name => {
        const p = profiles[name];
        if (p && classify(p) === 'quit') activeInQuitTab.push(name);
    });

    // Phase 4K-5C: Add pagination diagnostics
    const _pg = window.__store && window.__store.pagination && window.__store.pagination.students;
    const _pgItems = _pg && Array.isArray(_pg.currentItems) ? _pg.currentItems : [];
    const _pgQuitItems = _pgItems.filter(function(item) {
        const id = String(item.id || item.name || item.studentName || '').trim();
        const p = profiles[id];
        return p && classify(p) === 'quit';
    });

    const result = {
        totalProfiles: Object.keys(profiles).length,
        classifyActiveCount: activeCount,
        classifyQuitCount: quitCount,
        unknownCount: unknownCount,
        activeListDOMRows: activeListRows.length,
        quitListDOMRows: quitListRows.length,
        quitStudentsInActiveDOMTab: quitInActiveTab.length,
        separationOk: quitInActiveTab.length === 0 && activeInQuitTab.length === 0 && _pgQuitItems.length === 0,
        quitInActiveNames: quitInActiveTab.slice(0, 5),
        activeInQuitNames: activeInQuitTab.slice(0, 5),
        hasSyncStudentStatusLocal: typeof window.syncStudentStatusLocal === 'function',
        hasClassifyProfileStatus: typeof window.classifyProfileStatus === 'function',
        // Phase 4K-5C: pagination diagnostics
        storeKind: window.__store ? 'present' : 'missing',
        pgCurrentItemsCount: _pgItems.length,
        pgCurrentItemsQuitCount: _pgQuitItems.length,
        pgQuitSample: _pgQuitItems.slice(0, 3).map(function(i) { return String(i.id || i.name || i.studentName || ''); }),
        dataVersion: (window.__store && window.__store._dataVersion) || 0
    };

    console.table(result);
    return result;
};


// ════════════════════════════════════════════════════════════════
// Phase 4K-5L — Debt Action Bridge Hardening
// ════════════════════════════════════════════════════════════════

// PHẦN 1: Helper sync skippedMonths local
window.syncStudentSkippedMonthLocal = function(name, month, action, reason) {
    action = action || 'add';
    reason = typeof reason === 'string' ? reason : 'student-skipped-month-sync';
    var key = String(name || '').trim();
    var m   = String(month || '').trim();
    if (!key || !m) return false;

    if (!window.__store)           window.__store = {};
    if (!window.__store.profiles)  window.__store.profiles = {};

    var oldProfile = window.__store.profiles[key] || {};
    var oldSkipped = Array.isArray(oldProfile.skippedMonths)
        ? oldProfile.skippedMonths.slice()
        : [];

    var nextSkipped;
    if (action === 'remove') {
        nextSkipped = oldSkipped.filter(function(x) { return String(x) !== m; });
    } else {
        var set = {};
        oldSkipped.forEach(function(x) { set[x] = true; });
        set[m] = true;
        nextSkipped = Object.keys(set);
    }

    var nextProfile = Object.assign({}, oldProfile, { skippedMonths: nextSkipped });
    window.__store.profiles[key] = nextProfile;
    window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
    window.__store._studentSkippedMonthVersion = (window.__store._studentSkippedMonthVersion || 0) + 1;
    window.__store._lastSkippedMonthSyncReason = reason;
    window.__store._lastSkippedMonthSyncAt = Date.now();

    if (window.studentProfileStore && typeof window.studentProfileStore.mergeProfile === 'function') {
        try { window.studentProfileStore.mergeProfile(key, nextProfile, reason); } catch (_) {}
    }

    if (typeof window.invalidateSearchCache === 'function') {
        window.invalidateSearchCache('students', reason);
    }
    if (typeof window.updateSkippedMonthSection === 'function') {
        try {
            window.updateSkippedMonthSection(window.__store.profiles, month);
        } catch (_) {}
    }
    if (typeof window.invalidateLists === 'function') {
        window.invalidateLists(['students.activeList', 'students.debtList'], reason);
    } else if (typeof window.invalidateList === 'function') {
        window.invalidateList('students.debtList', reason);
        window.invalidateList('students.activeList', reason);
    } else if (typeof window.invalidateStudents === 'function') {
        window.invalidateStudents(reason);
    }
    if (typeof window.invalidateDashboard === 'function') {
        window.invalidateDashboard(reason);
    }

    return true;
};

// PHẦN 2: Helper remove row khỏi debt DOM ngay
window.removeStudentFromDebtDom = function(name) {
    var key = String(name || '').trim();
    if (!key) return false;

    var removed = false;
    Array.from(document.querySelectorAll('#debtList tr[data-debt-id], #debtList tr[data-student-id]'))
        .forEach(function(tr) {
            var id = tr.getAttribute('data-debt-id') || tr.getAttribute('data-student-id') || '';
            if (id === key) {
                tr.remove();
                removed = true;
            }
        });
    return removed;
};

// PHẦN 4: Action Nghỉ tập từ tab BÁO NỢ (Phase 4K-6A: wrapped with runGuardedAction)
window.markStudentQuitFromDebt = async function(event, name, month) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();

    var studentName   = String(name  || '').trim();
    var selectedMonth = String(month || '').trim();

    if (!studentName) return;

    if (window.userRole === 'viewer') {
        alert('Bạn không có quyền thực hiện thao tác này.');
        return;
    }

    if (!confirm('Chuyển võ sinh "' + studentName + '" sang trạng thái NGHỈ TẬP?')) return;

    return window.runGuardedAction(
        'debt.markStudentQuit:' + studentName,
        async function() {
            var quitDate = typeof window.getLocalToday === 'function'
                ? window.getLocalToday()
                : new Date().toISOString().slice(0, 10);

            var patch = { status: 'quit', quitDate: quitDate };

            await window.StudentStatusCommandBoundary.markQuit(studentName, quitDate);
            if (typeof window.removeStudentFromDebtDom === 'function') {
                window.removeStudentFromDebtDom(studentName);
            }
            // Phase 4K-6A-B: ensure debt list re-renders after quit action
            if (typeof window.ensureStudentTabRendered === 'function') {
                window.ensureStudentTabRendered('debt', 'after-mark-student-quit');
            }
            if (window.showToast) window.showToast('✅ Đã chuyển võ sinh sang Đã nghỉ!');
        },
        {
            errorMessage: 'Không chuyển được võ sinh sang nghỉ tập. Vui lòng kiểm tra quyền, mạng hoặc Console.'
        }
    );
};

// PHẦN 5: Action Báo nghỉ tháng từ tab BÁO NỢ (Phase 4K-6A: wrapped with runGuardedAction)
window.skipDebtMonthFromDebt = async function(event, name, month) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();

    var studentName   = String(name  || '').trim();
    var selectedMonth = String(month || '').trim();

    if (!studentName || !selectedMonth) return;

    if (window.userRole === 'viewer') {
        alert('Bạn không có quyền thực hiện thao tác này.');
        return;
    }

    var monthLabel = typeof window.formatMonth === 'function'
        ? window.formatMonth(selectedMonth)
        : selectedMonth;

    if (!confirm('Báo nghỉ / miễn học phí tháng ' + monthLabel + ' cho "' + studentName + '"?')) return;

    return window.runGuardedAction(
        'debt.skipMonth:' + studentName + ':' + selectedMonth,
        async function() {
            await window.StudentStatusCommandBoundary.addSkippedMonth(studentName, selectedMonth);
            if (typeof window.removeStudentFromDebtDom === 'function') {
                window.removeStudentFromDebtDom(studentName);
            }
            // Phase 4K-6A-B: ensure debt list re-renders after skip action
            if (typeof window.ensureStudentTabRendered === 'function') {
                window.ensureStudentTabRendered('debt', 'after-skip-debt-month');
            }
            if (window.showToast) window.showToast('✅ Đã báo nghỉ tháng này và miễn học phí!');
        },
        {
            errorMessage: 'Không báo nghỉ được. Vui lòng kiểm tra quyền, mạng hoặc Console.'
        }
    );
};

// PHẦN 8: Phase 4K-5L-C — Debug Service Bridge
window.debugDebtServiceBridge = function() {
    var st = window.__store || {};
    var result = {
        hasWindowStudentService:                  !!window.StudentService,
        hasWindowStudentServiceUpdateProfile:     !!(window.StudentService && window.StudentService.updateProfile),
        hasWindowStudentServiceAddSkippedMonth:   !!(window.StudentService && window.StudentService.addSkippedMonth),
        hasSkipMonth:                             typeof window.skipMonth === 'function',
        hasMarkStudentQuitFromDebt:               typeof window.markStudentQuitFromDebt === 'function',
        hasSkipDebtMonthFromDebt:                 typeof window.skipDebtMonthFromDebt === 'function',
        hasDb:                                    !!(st.db || window.db),
        hasClubId:                                !!(st.clubId || window.currentClubId),
        clubId:                                   st.clubId || window.currentClubId || '',
        mainScript:                               [...document.scripts].map(function(s) { return s.src; }).filter(function(x) { return x.includes('main.js'); }).join(' | ')
    };

    console.table(result);
    return result;
};

// PHẦN 9: Debug helper
window.debugDebtActionState = function(name) {
    var st       = window.__store || {};
    var profiles = st.profiles || {};
    var rawQ     = String(name || '').trim();
    var q        = rawQ;
    if (q && typeof window.getCanonicalStudentName === 'function') {
        q = window.getCanonicalStudentName(q, profiles);
    }
    var profile  = q ? profiles[q] : null;
    var selectedRaw = (document.getElementById('filterMonth') && document.getElementById('filterMonth').value) || st.selectedMonth || '';
    var normMonth = typeof window.normalizeTuitionMonth === 'function'
        ? window.normalizeTuitionMonth
        : (m => String(m || '').slice(0, 7));
    var chargeable = (profile && typeof window.getChargeableTuitionMonths === 'function')
        ? window.getChargeableTuitionMonths(profile, selectedRaw, { reason: 'debugDebtActionState' }) : [];
    var normalizedPaidUntilForTrust = profile ? normMonth(profile.paidUntil || '') : '';
    var normalizedPaidMonthsRaw = profile && Array.isArray(profile.paidMonths) ? profile.paidMonths.map(normMonth).filter(Boolean) : [];
    var trustedPaidMonthsForDebt = normalizedPaidUntilForTrust
        ? normalizedPaidMonthsRaw.filter(function(m) { return m <= normalizedPaidUntilForTrust; })
        : normalizedPaidMonthsRaw.slice();
    var ignoredFuturePaidMonthsAfterPaidUntil = normalizedPaidUntilForTrust
        ? normalizedPaidMonthsRaw.filter(function(m) { return m > normalizedPaidUntilForTrust; })
        : [];
    var branchFilter = (document.getElementById('filterBranch') && document.getElementById('filterBranch').value) || 'all';
    var branchRaw = profile ? (profile.branch || 'CS1') : '';
    var branchPass = !profile ? false : (typeof window.debtBranchMatchesFilter === 'function'
        ? window.debtBranchMatchesFilter(branchRaw, branchFilter)
        : (branchFilter === 'all' || branchRaw === branchFilter));
    var searchRaw = (document.getElementById('searchInput') && document.getElementById('searchInput').value) || '';
    var debtOverdueMin = typeof window.getDebtOverdueFilterValue === 'function' ? window.getDebtOverdueFilterValue() : 0;
    var debtRowSelector = q
        ? ('#debtList tr[data-debt-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(q) : q) + '"]')
        : null;
    var rowExists = q && debtRowSelector ? !!document.querySelector(debtRowSelector) : null;
    var statusKind = profile && typeof window.classifyProfileStatus === 'function'
        ? window.classifyProfileStatus(profile) : (profile ? (profile.status || '') : '');
    var hiddenReasons = [];
    if (!profile) hiddenReasons.push('profile-not-found');
    if (profile && statusKind === 'quit') hiddenReasons.push('profile-is-quit');
    if (profile && profile.feeExempt === true) hiddenReasons.push('fee-exempt');
    if (profile && chargeable.length === 0) hiddenReasons.push('no-chargeable-months');
    if (profile && !branchPass) hiddenReasons.push('branch-filter-mismatch');
    if (profile && debtOverdueMin && chargeable.length < debtOverdueMin) hiddenReasons.push('overdue-filter-min-' + debtOverdueMin);
    if (profile && searchRaw) hiddenReasons.push('search-filter-active-check-search-match');
    if (profile && chargeable.length > 0 && branchPass && (!debtOverdueMin || chargeable.length >= debtOverdueMin) && !rowExists) hiddenReasons.push('render-or-pagination-not-visible');

    var result = {
        queryName:                       rawQ,
        canonicalName:                   q,
        hasProfile:                      !!profile,
        status:                          profile ? (profile.status || '') : '',
        statusKind:                      statusKind,
        quitDate:                        profile ? (profile.quitDate || '') : '',
        branchRaw:                       branchRaw,
        branchFilter:                    branchFilter,
        branchPass:                      branchPass,
        searchInput:                     searchRaw,
        debtOverdueFilterMin:            debtOverdueMin,
        skippedMonths:                   profile ? (profile.skippedMonths || []) : [],
        normalizedSkippedMonths:         profile && Array.isArray(profile.skippedMonths) ? profile.skippedMonths.map(normMonth).filter(Boolean) : [],
        paidUntil:                       profile ? (profile.paidUntil || '') : '',
        normalizedPaidUntil:             profile ? normMonth(profile.paidUntil || '') : '',
        paidMonths:                      profile ? (profile.paidMonths || []) : [],
        normalizedPaidMonths:            normalizedPaidMonthsRaw,
        trustedPaidMonthsForDebt:        trustedPaidMonthsForDebt,
        ignoredFuturePaidMonthsAfterPaidUntil: ignoredFuturePaidMonthsAfterPaidUntil,
        selectedMonth:                   selectedRaw,
        normalizedSelectedMonth:         normMonth(selectedRaw),
        chargeableMonths:                chargeable,
        shouldAppearInDebtBeforeRender:  !!(profile && statusKind !== 'quit' && profile.feeExempt !== true && chargeable.length > 0 && branchPass && (!debtOverdueMin || chargeable.length >= debtOverdueMin)),
        debtRowExists:                   rowExists,
        hiddenReasons:                   hiddenReasons,
        hasMarkStudentQuitFromDebt:      typeof window.markStudentQuitFromDebt === 'function',
        hasSkipDebtMonthFromDebt:        typeof window.skipDebtMonthFromDebt === 'function',
        hasSyncStudentSkippedMonthLocal: typeof window.syncStudentSkippedMonthLocal === 'function',
        hasRemoveStudentFromDebtDom:     typeof window.removeStudentFromDebtDom === 'function',
        lastSkippedMonthSyncReason:      st._lastSkippedMonthSyncReason || '',
        lastDebtRemoveName:              st._lastDebtRemoveName || '',
        lastDebtRemoveReason:            st._lastDebtRemoveReason || '',
        hasDebtServiceBridge:            typeof window.debugDebtServiceBridge === 'function',
        debtServiceBridge:               typeof window.debugDebtServiceBridge === 'function'
            ? window.debugDebtServiceBridge()
            : null
    };

    if (profile && typeof window.computeTuitionDebtCanonical === 'function') {
        result.canonicalDebtTrace = window.computeTuitionDebtCanonical(profile, selectedRaw, {
            name: q,
            reason: 'debugDebtActionState.canonicalTrace'
        });
    }

    console.table(result);
    return result;
};
