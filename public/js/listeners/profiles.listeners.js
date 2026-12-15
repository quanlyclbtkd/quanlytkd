/**
 * js/listeners/profiles.listeners.js — Phase 3.7C
 * ────────────────────────────────────────────────────────────────
 * Active Profiles Listener + Lazy Quit Profiles + Split Hardening
 *
 * PHASE 3.7C UPGRADES (vs 3.7B):
 *   - Import status values từ profileStatusConfig.js (không hardcode)
 *   - Coverage guard: phát hiện active query trả về ít hơn mong đợi
 *   - Fallback loop guard: maxFallbackPerSession + fallbackInProgress
 *   - ensureAllProfilesForExport(): helper export/report cần full data
 *   - Cải thiện quitLoadingInProgress guard — không chạy parallel
 *   - Mở rộng metrics: coverageWarnings, fallbackGuard, exportCount...
 *
 * LISTENER KEYS:
 *   students:profiles:active:{clubId}:{role}:{branch?} — role-scoped active snapshot
 *   (quit dùng getDocs một lần — không có listener key)
 *
 * KHÔNG:
 *   - Mutate DOM
 *   - Gọi renderApp / scheduleRender trực tiếp
 *   - Đổi Firestore schema / status field
 *   - Ghi ngược database
 *
 * TODO Phase 3.8:
 *   - Pagination cho active profiles nếu > 1000 VS
 *   - Realtime cho quit nếu cần cập nhật liên tục
 * ────────────────────────────────────────────────────────────────
 */

import {
    setActiveProfiles,
    setQuitProfiles,
    syncLegacyAllProfiles,
    getProfileScaleMetrics,
    markActiveLoaded,
    markQuitLoaded,
    markQuitComplete,
    isQuitComplete,
    getQuitProfiles,
} from '../data/studentProfileStore.js';

import {
    getActiveQueryValues,
    getQuitQueryValues,
    getProfileStatusConfig,
    classifyProfileStatus,
} from '../data/profileStatusConfig.js';
import { getListenerMetrics } from '../utils/listeners.js';
import { requestExamPresentationRefresh } from "./exam.listeners.js?v=a9r18-r13a13r2-dashboard-new-member-quickpay-critical-path-20261215";

// ── Backward compat aliases (Phase 3.7B callers dùng tên cũ) ──────────────
export { getActiveQueryValues as getActiveStatusValues };
export { getQuitQueryValues   as getQuitStatusValues  };

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL STATE — Phase 3.7C (mở rộng từ 3.7B)
// ─────────────────────────────────────────────────────────────────────────────

const _state = {
    // ── Listener registry ─────────────────────────────────────────────────────
    activeListenerKey:      null,
    quitListenerKey:        null,      // getDocs — chưa có listener key

    // ── Active listener ───────────────────────────────────────────────────────
    activeListenerMounted:  false,
    activeSnapshotCount:    0,
    dashboardHydrationReconciled: false,
    activeQueryErrorCount:  0,
    activeListenerFailed: false,
    // D1C3B: Admin reuses this one listener slot as the complete current-club
    // profile authority. Coach keeps the existing scoped active query.
    authorityClubId:        '',
    fullAuthoritySnapshotSeen: false,
    fullAuthoritySnapshotCount: 0,
    fullAuthorityComplete:  false,
    // D1C3B3: evidence belongs to the existing listener owner, not the cache.
    authorityServerConfirmed: false,
    authorityFreshness: 'pending', // pending | fresh | stale
    authorityHasPendingWrites: false,
    authoritySnapshotVersion: 0,
    authoritySessionEpoch: null,
    activeOwnerUid: null,
    role:                   '',
    coachBranch:            '',
    coachBranchFallbackCount: 0,
    coachLegacyListenerKey: null,
    coachCanonicalActiveMap: {},
    coachLegacyActiveMap: {},
    // B6: metadata no-op evidence for each EXISTING Coach listener slot.
    coachPrimaryServerSeen: false,
    coachLegacyServerSeen: false,
    coachPrimaryFailed: false,
    coachLegacyFailed: false,
    // Session-only proof for queuing while offline, never full/fresh authority.
    coachRosterVerifiedInSession: false,

    // ── Quit load ─────────────────────────────────────────────────────────────
    quitLoaded:             false,
    quitLoadCount:          0,
    quitQueryErrorCount:    0,
    quitLoadLastReason:     '',
    /** Guard: prevent parallel quit load calls */
    quitLoadingInProgress:  false,
    /** Phase 4K-6V4B3: full authoritative reconciliation for Admin quit tab */
    quitCompletenessReconciled: false,
    quitAuthorityState:     'none', // none|loading|complete|dirty|error
    quitAuthorityDocsRead:  0,
    quitAuthorityError:     '',
    quitAuthorityClubId:    '',
    quitAuthorityLoadedAt:  0,
    quitAuthorityDirtyReason: '',
    /** Phase 4K-6V5S: context wait/recovery diagnostics (no console spam). */
    quitMissingContextCount: 0,
    quitContextRecoveryCount: 0,
    quitContextRetryCount: 0,
    quitContextRetryMax: 5,
    quitContextLastMissingAt: 0,
    quitContextLastRecoveredAt: 0,

    // ── Full fallback loop guard (Phase 3.7C) ─────────────────────────────────
    /** Đang chạy fallback → chặn concurrent call */
    fallbackInProgress:     false,
    /** Đã hoàn thành ít nhất 1 fallback */
    fallbackCompleted:      false,
    fallbackCount:          0,
    fullFallbackReason:     '',
    /** Tối đa số lần fallback / session — chặn loop */
    maxFallbackPerSession:  3,

    // ── Coverage guard (Phase 3.7C) ───────────────────────────────────────────
    /**
     * Flag: đã trigger fallback do coverage suspicious chưa.
     * Mỗi session chỉ cho phép 1 lần auto-fallback vì coverage.
     */
    hasTriggeredActiveCoverageFallback: false,
    activeCoverageWarnings:             0,
    suspiciousActiveCountEvents:        0,
    activeCoverageLastReason:           '',
    /**
     * Compat count được capture TRƯỚC khi active listener mount.
     * Làm baseline để phát hiện active query trả về ít bất thường.
     */
    previousCompatCount:    0,
    /** Active count ở snapshot trước */
    previousActiveCount:    -1,

    // ── Mode ──────────────────────────────────────────────────────────────────
    /**
     * 'none'         — chưa khởi tạo
     * 'active-split' — active-only listener + lazy quit
     * 'full-fallback'— full profiles load (fallback khi query lỗi)
     */
    lastProfilesMode:       'none',

    // ── Export helpers ────────────────────────────────────────────────────────
    exportEnsureAllProfilesCount: 0,
};

/** Context: lưu từ mountActiveProfilesListener, dùng cho lazy quit + fallback */
let _ctx = null;
// Existing listener lifecycle epoch: disposed callbacks cannot mutate a later owner.
let _activeMountGeneration = 0;
let _quitAuthorityPromise = null;
let _quitContextRetryArmed = false;
let _quitContextRetryTimer = null;
let _quitContextRetryHandlers = [];
let _profilesReconnectTimer = null;
let _profilesReconnectPhase = 'idle';
let _profilesReconnectAttempts = 0;
let _profilesReconnectLastAt = -Infinity;
let _profilesReconnectEventsBound = false;
const PROFILE_SERVER_RESUME_MS = 3500;
const PROFILE_RECONNECT_DEADLINE_MS = 12000;
const PROFILE_RECONNECT_COOLDOWN_MS = 30000;

function _clearProfilesReconnectTimer() {
    clearTimeout(_profilesReconnectTimer);
    _profilesReconnectTimer = null;
}

function _profilesReconnectState(phase) {
    _profilesReconnectPhase = phase;
    _updateWindowMetrics();
    window.invalidateByDomain?.('debt', 'profiles-reconnect-' + phase);
}

function _profilesReconnectOwner() {
    return _ctx && _state.role === 'admin'
        && _state.authorityClubId === _ctx.clubId && _state.activeListenerKey
        && _currentVerifiedOwnerMatches(_ctx, _state.authoritySessionEpoch, _state.activeOwnerUid);
}

function _waitingForFirstProfilesSnapshot() {
    return _profilesReconnectOwner() && !_state.authorityServerConfirmed && _state.authorityFreshness === 'pending';
}

function _canReconnectNow(manual = false) {
    return _profilesReconnectOwner() && !_state.authorityHasPendingWrites && window.navigator?.onLine !== false
        && window.document?.visibilityState !== 'hidden' && (
            (_state.authorityServerConfirmed && _state.authorityFreshness === 'stale')
            || (manual && _waitingForFirstProfilesSnapshot() && ['first-timeout','first-error'].includes(_profilesReconnectPhase))
        );
}

function _watchProfilesServer(generation) {
    _profilesReconnectTimer = setTimeout(() => {
        _profilesReconnectTimer = null;
        if (generation !== _activeMountGeneration || !_profilesReconnectOwner()) return;
        if (_waitingForFirstProfilesSnapshot()) _profilesReconnectState('first-timeout');
        else if (_state.authorityFreshness === 'stale') _profilesReconnectState('retry-required');
    }, PROFILE_RECONNECT_DEADLINE_MS);
}

export function retryProfilesAuthority(reason = 'manual') {
    const manual = reason === 'manual';
    if (!_canReconnectNow(manual) || ['reconnecting','cleanup-blocked'].includes(_profilesReconnectPhase)) return false;
    const first = _waitingForFirstProfilesSnapshot();
    const key = _state.activeListenerKey;
    if (typeof window.hasListener !== 'function' || typeof window.removeListener !== 'function') return false;
    _clearProfilesReconnectTimer();
    const now = performance.now();
    if (now - _profilesReconnectLastAt < (manual ? PROFILE_SERVER_RESUME_MS : PROFILE_RECONNECT_COOLDOWN_MS)) {
        _profilesReconnectState(first ? 'first-timeout' : 'retry-required');
        return false;
    }
    _profilesReconnectLastAt = now;
    _profilesReconnectAttempts++;
    _profilesReconnectState('reconnecting');
    ++_activeMountGeneration; // Invalidate queued callbacks before disposing the old slot.
    const failures = getListenerMetrics().unsubscribeErrors;
    if (window.hasListener(key)) window.removeListener(key, 'profiles-reconnect:' + reason);
    if (window.hasListener(key) || getListenerMetrics().unsubscribeErrors !== failures) {
        _profilesReconnectState('cleanup-blocked');
        return false;
    }
    if (!mountActiveProfilesListener({ ..._ctx, reason: 'profiles-reconnect:' + reason })) {
        _profilesReconnectState(first ? 'first-error' : 'retry-required');
        return false;
    }
    if (_profilesReconnectPhase === 'reconnecting') _watchProfilesServer(_activeMountGeneration);
    return true;
}

function _scheduleProfilesReconnect() {
    if (!_canReconnectNow() || _profilesReconnectTimer || _profilesReconnectPhase !== 'idle') return;
    const generation = _activeMountGeneration;
    _profilesReconnectTimer = setTimeout(() => {
        _profilesReconnectTimer = null;
        if (generation === _activeMountGeneration) retryProfilesAuthority('server-resume-timeout');
    }, PROFILE_SERVER_RESUME_MS);
}

function _currentVerifiedOwnerMatches(context, capturedEpoch, capturedUid) {
    const auth = window.__verifiedAuthContextState;
    const st = window.__store || {};
    const expectedClub = String(context?.clubId || '').trim();
    const expectedRole = _normalizeRole(context?.role || '');
    if (!expectedClub || !expectedRole) return false;
    if (auth) {
        if (auth.ready !== true || Number(auth.generation) !== Number(capturedEpoch)) return false;
        if (capturedUid !== undefined && String(auth.uid || '') !== String(capturedUid || '')) return false;
        if ((_normalizeRole(auth.role) !== 'super_admin' && String(auth.clubId || '') !== expectedClub)
            || _normalizeRole(auth.role) !== expectedRole) return false;
    }
    const stClub = String(st.clubId || st.currentClubId || '').trim();
    if (stClub && stClub !== expectedClub) return false;
    for (const candidate of [st.userRole, window.userRole]) {
        if (candidate && _normalizeRole(candidate) !== expectedRole) return false;
    }
    if (expectedRole === 'coach') {
        const expectedBranch = _coachBranch(context);
        if (auth && (auth.branchSelectionPending === true ||
            (Object.prototype.hasOwnProperty.call(auth,'allowedBranches') && (!Array.isArray(auth.allowedBranches) || !auth.allowedBranches.includes(expectedBranch))))) return false;
        for (const value of [auth?.coachBranch, st.coachBranch, window.coachBranch]) {
            if (value && _normalizeBranchForAuthority(value) !== expectedBranch) return false;
        }
    }
    return true;
}
// Reconcile the first accepted server-authoritative member snapshot per owner.
// Cache callbacks cannot consume this latch; this is Dashboard evidence, not data authority.
function _reconcileInitialDashboardMembers(activeCount) {
    if (_state.dashboardHydrationReconciled || typeof window._moduleDashboard?.reconcileHydrationEvidence !== 'function') return false;
    window._moduleDashboard.reconcileHydrationEvidence({
        domain: 'members',
        reason: 'full-profiles-authoritative-initial-hydration',
        evidence: { activeCount, activeAvailable: true, coverageComplete: true },
    });
    _state.dashboardHydrationReconciled = true;
    return true;
}

function _normalizeBranchForAuthority(branch) {
    const v = String(branch || '').trim();
    return /^(Mặc định|mac dinh|default)$/i.test(v) ? 'CS1' : v;
}

function _normalizeRole(value) {
    const role = String(value || '').trim().toLowerCase().replace(/-/g, '_');
    return role === 'hlv' ? 'coach' : (role === 'superadmin' ? 'super_admin' : role);
}

function _contextRole(context = _ctx) {
    return _normalizeRole((context && context.role) || _state.role || window.userRole || window.__store?.userRole || '');
}

function _isCoachContext(context = _ctx) {
    return _contextRole(context) === 'coach';
}

function _coachBranch(context = _ctx) {
    const raw = (context && context.coachBranch) || _state.coachBranch || window.coachBranch || window.__store?.coachBranch || '';
    if (window.BranchIdentity?.normalize) return window.BranchIdentity.normalize(raw, { fallback: '' });
    const value = String(raw || '').trim();
    return /^(Mặc định|mac dinh|default)$/i.test(value) ? 'CS1' : value;
}

function _coachBranchAliases(context = _ctx) {
    const branch = _coachBranch(context);
    if (window.BranchIdentity?.aliases) return window.BranchIdentity.aliases(branch);
    return branch === 'CS1' ? ['CS1', 'Mặc định'] : (branch ? [branch] : []);
}

function _mergedCoachActiveMap() {
    return Object.assign({}, _state.coachLegacyActiveMap || {}, _state.coachCanonicalActiveMap || {});
}

// R1: server freshness proves coverage ONLY for the existing branch-only slots.
// CS1 requires BOTH primary and legacy alias server evidence in this owner.
function _coachRosterReadiness() {
    if (_state.role !== 'coach') return 'not-applicable';
    if (_state.activeListenerFailed || _state.coachPrimaryFailed || _state.coachLegacyFailed) return 'error';
    if (_state.coachPrimaryServerSeen &&
        (_normalizeBranchForAuthority(_state.coachBranch) !== 'CS1' || _state.coachLegacyServerSeen)) return 'verified';
    if (_state.fallbackCompleted || _state.activeSnapshotCount || _state.coachLegacyServerSeen) return 'provisional';
    return 'pending';
}

// The SAME owner publishes one current branch roster; a one-shot fallback may
// supply provisional display data but cannot be unioned with verified realtime.
function _publishCoachRealtimeRoster(reason) {
    if (_coachRosterReadiness() !== 'verified') return false;
    _state.coachRosterVerifiedInSession = true;
    const active = _mergedCoachActiveMap(); // primary ID wins over alias ID
    setActiveProfiles(active, 'coach-branch-authoritative:' + reason);
    _syncLegacy();
    _state.activeListenerMounted = true;
    _state.lastProfilesMode = 'coach-branch-realtime';
    _state.fallbackCompleted = false; // discard one-shot source, never resurrect it
    markActiveLoaded(true);
    _invalidateAll('coach-branch-realtime:' + reason);
    _updateWindowMetrics();
    return true;
}

// Phase 4K-6V5S: recover the profile context from the canonical runtime bridge.
// V5R stored context only when mountActiveProfilesListener() ran. If the user
// opened Đã nghỉ before that mount completed, ensureQuitAuthority() repeatedly
// returned false and the renderer invalidated itself forever. The resolver below
// never adds a read; it only reuses already-created db/profRef/clubId references.
function _resolveProfilesContext(contextOverride) {
    const explicit = (contextOverride && typeof contextOverride === 'object') ? contextOverride : {};
    const store = window.__store || {};
    let appContext = {};
    try {
        appContext = (typeof window.getAppContext === 'function')
            ? (window.getAppContext('quit-authority-context-recovery') || {})
            : {};
    } catch (_) {}

    const base = Object.assign({}, appContext || {}, _ctx || {}, explicit);
    const clubId = String(
        base.clubId || base.currentClubId ||
        store.currentClubId || store.clubId ||
        window.currentClubId || ''
    ).trim();
    const db = base.db || store.db || appContext.db || window.db || window._db || null;
    let profRef = base.profRef || store.profRef || appContext.profRef || null;

    if (!profRef && db && clubId) {
        try {
            const fbCollection = (window._fb_init || {}).collection;
            if (typeof fbCollection === 'function') {
                profRef = fbCollection(db, 'clubs', clubId, 'profiles');
            }
        } catch (_) {}
    }

    return Object.assign({}, base, {
        db,
        clubId,
        currentClubId: clubId,
        profRef,
        role: base.role || store.userRole || window.userRole || '',
        coachBranch: base.coachBranch || store.coachBranch || window.coachBranch || '',
    });
}

function _hasQuitContext(context) {
    return !!(context && context.profRef && String(context.clubId || '').trim());
}

function _quitDebugEnabled() {
    try {
        return window.__QUIT_AUTHORITY_DEBUG === true || localStorage.getItem('quitAuthorityDebug') === '1';
    } catch (_) {
        return window.__QUIT_AUTHORITY_DEBUG === true;
    }
}

function _clearQuitContextRetry() {
    _quitContextRetryArmed = false;
    if (_quitContextRetryTimer) clearTimeout(_quitContextRetryTimer);
    _quitContextRetryTimer = null;
    try {
        _quitContextRetryHandlers.forEach(([name, fn]) => window.removeEventListener(name, fn));
    } catch (_) {}
    _quitContextRetryHandlers = [];
}

function _armQuitContextRetry(reason) {
    if (_quitContextRetryArmed) return;
    if (_state.quitContextRetryCount >= _state.quitContextRetryMax) return;

    const activeTab = typeof window.getCurrentActiveTabId === 'function'
        ? window.getCurrentActiveTabId()
        : '';
    if (activeTab && activeTab !== 'quit') return;

    _quitContextRetryArmed = true;
    _state.quitContextRetryCount++;
    const delay = Math.min(8000, 400 * Math.pow(2, Math.max(0, _state.quitContextRetryCount - 1)));

    const retry = () => {
        _clearQuitContextRetry();
        const recovered = _resolveProfilesContext();
        if (_hasQuitContext(recovered)) {
            _ctx = recovered;
            _state.quitContextRecoveryCount++;
            _state.quitContextLastRecoveredAt = Date.now();
            _state.quitContextRetryCount = 0;
            loadQuitProfilesIfNeeded('quit-context-recovered:' + (reason || 'unknown'), recovered)
                .then(ok => {
                    if (ok === true && typeof window.renderQuitList === 'function' && window.getCurrentActiveTabId?.() === 'quit') {
                        window.renderQuitList({ reason: 'quit-context-recovered' });
                    }
                })
                .catch(() => {});
            return;
        }
        _armQuitContextRetry(reason);
    };

    try {
        ['app:context-ready', 'app:db-ready'].forEach(name => {
            window.addEventListener(name, retry, { once: true });
            _quitContextRetryHandlers.push([name, retry]);
        });
    } catch (_) {}
    _quitContextRetryTimer = setTimeout(retry, delay);
}

// ─────────────────────────────────────────────────────────────────────────────
// PRIVATE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sync allProfiles closure trong app.js qua window bridge.
 * @private
 */
function _syncLegacy() {
    if (typeof window._syncAllProfilesLegacy === 'function') {
        window._syncAllProfilesLegacy();
    }
}

/**
 * Invalidate students + dashboard + attendance + tuition + debt render.
 *
 * Phase 4K-DATA-HYDRATION: Thêm tuition + debt + finance — đảm bảo Học Phí (0) /
 * Báo Nợ (0) tự cập nhật khi profiles hydrate về sau login.
 * @private
 */
function _invalidateAll(reason, options = {}) {
    if (_isCoachContext()) {
        if (typeof window.invalidateByDomain === 'function') window.invalidateByDomain('attendance', reason);
        return { studentsRefreshAccepted: false };
    }
    // R2R5.1-SYNC: a tracked local mutation whose changed fields cannot affect
    // Students/Debt presentation must not trigger an unrelated heavy Students pass.
    // Untracked/external snapshots remain conservative and keep the old full route.
    const syncPlan = options?.syncPlan || null;
    const refreshStudents = !syncPlan?.tracked || syncPlan.affectsDebt === true;
    let studentsRefreshAccepted = false;
    if (refreshStudents) {
        if (typeof window.invalidateLists === 'function') {
            window.invalidateLists([
                'students.activeList',
                'students.debtList',
                'students.quitList',
            ], reason);
            studentsRefreshAccepted = true;
        } else if (typeof window.invalidateStudents === 'function') {
            window.invalidateStudents(reason);
            studentsRefreshAccepted = true;
        }
        if (typeof window.invalidateDashboard === 'function') window.invalidateDashboard(reason);
    }
    if (typeof window.invalidateByDomain  === 'function') {
        window.invalidateByDomain('attendance', reason);
        // Tuition compatibility route retained. Debt is already refreshed above
        // by the canonical students.debtList owner; do not schedule it twice.
        window.invalidateByDomain('tuition',    reason);
    }
    // Finance tab (Học Phí) — tính lại tóm tắt doanh thu + báo nợ khi profiles thay đổi
    if (typeof window.invalidateFinance === 'function') window.invalidateFinance(reason);
    // students.activeList — cập nhật counter "Đang Tập (N)" (fallback nếu invalidateLists không có)
    if (typeof window.invalidateList === 'function' && typeof window.invalidateLists !== 'function') {
        window.invalidateList('students.activeList', reason);
    }
    return { studentsRefreshAccepted };
}

/**
 * R2R5.2B — Profile server authority → existing Exam presentation owner.
 * This is presentation routing only: no Firestore read/listener/write and no
 * Exam business calculation. requestExamPresentationRefresh() itself enforces
 * canonical active-tab authority and coalesces tab-entry/hydration work.
 * @private
 */
function _routeExamFromProfileAuthority(reason, clubId) {
    if (_isCoachContext()) return { accepted: false, reason: 'coach-no-exam' };
    return requestExamPresentationRefresh(reason || 'profiles-server-fresh', {
        clubId: String(clubId || _state.authorityClubId || ''),
        sessionEpoch: _state.authoritySessionEpoch,
        ownerUid: String(_state.activeOwnerUid || ''),
        version: _state.authoritySnapshotVersion,
        freshness: _state.authorityFreshness,
        pendingWrites: _state.authorityHasPendingWrites,
    });
}

/**
 * Cập nhật window.__profileScaleMetrics — Phase 3.7C version.
 * @private
 */
function _updateWindowMetrics() {
    if (!window.__profileScaleMetrics) return;
    const storeM = (typeof window.getProfileScaleMetrics === 'function')
        ? window.getProfileScaleMetrics()
        : getProfileScaleMetrics();
    const cfg = getProfileStatusConfig();

    Object.assign(window.__profileScaleMetrics, storeM, {
        // Listener
        activeListenerKey:                  _state.activeListenerKey,
        activeListenerKey:                  _state.activeListenerKey,
        activeListenerMounted:              _state.activeListenerMounted,
        activeListenerFailed:               _state.activeListenerFailed,
        activeSnapshotCount:                _state.activeSnapshotCount,
        activeQueryErrorCount:              _state.activeQueryErrorCount,
        authorityClubId:                    _state.authorityClubId,
        fullAuthoritySnapshotSeen:          _state.fullAuthoritySnapshotSeen,
        fullAuthoritySnapshotCount:         _state.fullAuthoritySnapshotCount,
        fullAuthorityComplete:              _state.fullAuthorityComplete,
        authorityServerConfirmed:           _state.authorityServerConfirmed,
        authorityFreshness:                 _state.authorityFreshness,
        authorityReconnectPhase:            _profilesReconnectPhase,
        authorityReconnectAttempts:         _profilesReconnectAttempts,
        authorityHasPendingWrites:          _state.authorityHasPendingWrites,
        authoritySnapshotVersion:           _state.authoritySnapshotVersion,
        authoritySessionEpoch:              _state.authoritySessionEpoch,
        role:                               _state.role,
        coachBranch:                        _state.coachBranch,
        coachRosterCoverage:                _state.role === 'coach' ? (_coachRosterReadiness() === 'verified' ? 'branch-server-verified' : 'branch-pending') : 'not-applicable',
        coachRosterReadiness:               _coachRosterReadiness(),
        coachBranchFallbackCount:           _state.coachBranchFallbackCount,
        // Quit
        quitLoaded:                         _state.quitLoaded,
        quitLoadCount:                      _state.quitLoadCount,
        quitQueryErrorCount:                _state.quitQueryErrorCount,
        quitLoadInProgress:                 _state.quitLoadingInProgress,
        quitLoadLastReason:                 _state.quitLoadLastReason,
        quitCompletenessReconciled:          _state.quitCompletenessReconciled,
        quitAuthorityState:                  _state.quitAuthorityState,
        quitAuthorityDocsRead:               _state.quitAuthorityDocsRead,
        quitAuthorityError:                  _state.quitAuthorityError,
        quitAuthorityClubId:                 _state.quitAuthorityClubId,
        quitAuthorityLoadedAt:               _state.quitAuthorityLoadedAt,
        quitAuthorityDirtyReason:             _state.quitAuthorityDirtyReason,
        quitMissingContextCount:              _state.quitMissingContextCount,
        quitContextRecoveryCount:             _state.quitContextRecoveryCount,
        quitContextRetryCount:                _state.quitContextRetryCount,
        quitContextLastMissingAt:              _state.quitContextLastMissingAt,
        quitContextLastRecoveredAt:            _state.quitContextLastRecoveredAt,
        // Fallback guard
        fallbackInProgress:                 _state.fallbackInProgress,
        fallbackCompleted:                  _state.fallbackCompleted,
        fallbackCount:                      _state.fallbackCount,
        fullProfilesFallbackCount:          _state.fallbackCount,
        fullProfilesFallbackReason:         _state.fullFallbackReason,
        fallbackMaxPerSession:              _state.maxFallbackPerSession,
        lastFallbackReason:                 _state.fullFallbackReason,
        lastSyncReason:                     _state.lastSyncReason,
        // Coverage guard
        activeCoverageWarnings:             _state.activeCoverageWarnings,
        activeCoverageFallbackTriggered:    _state.hasTriggeredActiveCoverageFallback,
        activeCoverageLastReason:           _state.activeCoverageLastReason,
        suspiciousActiveCountEvents:        _state.suspiciousActiveCountEvents,
        previousActiveCount:                _state.previousActiveCount,
        previousCompatCount:                _state.previousCompatCount,
        // Mode + config
        lastProfilesMode:                   _state.lastProfilesMode,
        activeQueryValues:                  cfg.activeQueryValues,
        quitQueryValues:                    cfg.quitQueryValues,
        statusConfig:                       cfg,
        // Export
        exportEnsureAllProfilesCount:       _state.exportEnsureAllProfilesCount,
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// COVERAGE GUARD (Phase 3.7C)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Kiểm tra xem activeCount có nghi ngờ là thiếu dữ liệu không.
 *
 * Điều kiện suspicious:
 *   A. activeCount === 0 VÀ previousCompatCount > 5
 *      (CLB đã có dữ liệu, active query trả về rỗng bất thường)
 *   B. activeCount < previousCompatCount * 0.3 VÀ previousCompatCount > 10
 *      (Mất > 70% profiles so với compat count trước)
 *   C. previousActiveCount >= 10 VÀ activeCount < previousActiveCount * 0.3
 *      (Drop đột ngột so với snapshot trước)
 *
 * Chỉ trigger fallback TỐI ĐA 1 LẦN mỗi session.
 * Chỉ check 2 snapshot đầu tiên.
 *
 * @param {number} activeCount
 * @private
 */
function _checkActiveProfileCoverage(activeCount) {
    // Coach query is intentionally branch-scoped; full-club baselines/pagination are invalid.
    if (_isCoachContext()) {
        _state.previousActiveCount = activeCount;
        return;
    }
    // Chỉ kiểm tra 2 snapshot đầu
    if (_state.activeSnapshotCount > 2) return;

    // Đã trigger fallback rồi → bỏ qua
    if (_state.hasTriggeredActiveCoverageFallback) return;

    const prevCompat = _state.previousCompatCount;
    const prevActive = _state.previousActiveCount;

    let suspicious = false;
    let reason     = '';

    // Case A: active query rỗng nhưng CLB đã có dữ liệu
    if (activeCount === 0 && prevCompat > 5) {
        suspicious = true;
        reason     = 'active=0,prevCompat=' + prevCompat;
    }

    // Case B: quá ít so với compat count
    if (!suspicious && prevCompat > 10 && activeCount < prevCompat * 0.3) {
        suspicious = true;
        reason     = 'active=' + activeCount + '<30%ofCompat=' + prevCompat;
    }

    // Case C: drop đột ngột so với snapshot trước
    if (!suspicious && prevActive >= 10 && activeCount < prevActive * 0.3) {
        suspicious = true;
        reason     = 'active=' + activeCount + '<30%ofPrev=' + prevActive;
    }

    // Case D: GitHub/runtime pagination đã đọc được danh sách nhưng active query
    // trả về quá ít. Thường xảy ra với data legacy thiếu/khác field status.
    // Pagination đọc collection theo __name__, còn active listener query where(status in ...).
    const pgCount = (window.__store && window.__store.pagination &&
        window.__store.pagination.students &&
        Array.isArray(window.__store.pagination.students.currentItems))
        ? window.__store.pagination.students.currentItems.length : 0;
    if (!suspicious && pgCount >= 10 && activeCount < Math.ceil(pgCount * 0.3)) {
        suspicious = true;
        reason     = 'active=' + activeCount + '<30%ofPaginationPage=' + pgCount;
    }

    if (suspicious) {
        _state.activeCoverageWarnings++;
        _state.suspiciousActiveCountEvents++;
        _state.activeCoverageLastReason = reason;

        console.warn(
            '[ProfilesCoverage] Active query có thể thiếu dữ liệu —',
            { activeCount, prevCompat, prevActive, reason }
        );

        // Trigger fallback 1 lần duy nhất / session
        _state.hasTriggeredActiveCoverageFallback = true;
        loadFullProfilesFallback('coverage-suspicious:' + reason);
    }

    // Cập nhật previousActiveCount cho snapshot tiếp
    _state.previousActiveCount = activeCount;
}

// ─────────────────────────────────────────────────────────────────────────────
// MOUNT ACTIVE PROFILES LISTENER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Canonical profiles listener.
 * Admin: ONE full current-club profRef onSnapshot, classified locally.
 * Coach: existing branch + active-status scoped query.
 *
 * Phase 3.7C:
 *   - Dùng config từ profileStatusConfig.js (không hardcode values)
 *   - Capture previousCompatCount làm baseline cho coverage guard
 *   - Support single-value query ('==') tự động
 *
 * @param {{ db, clubId, profRef, currentClubId, reason }} context
 */
export function mountActiveProfilesListener(context) {
    if (!context || !context.profRef || !context.clubId) {
        console.warn('[ProfilesListener] mountActiveProfilesListener: thiếu context — blocked');
        if (context && context.profRef && _normalizeRole(context.role || window.userRole) !== 'coach') {
            loadFullProfilesFallback('missing-context-partial');
        }
        return false;
    }

    _ctx = _resolveProfilesContext(context);
    const { profRef, clubId } = _ctx;
    context = _ctx;
    const isCoach = _isCoachContext(context);
    const coachBranch = _coachBranch(context);

    if (isCoach && (!coachBranch || window.RoleReadBoundary?.hasCoachBranch?.(coachBranch) === false)) {
        console.error('[ProfilesListener] Coach missing branch — fail closed, no profiles query');
        setActiveProfiles({}, 'coach-missing-branch');
        setQuitProfiles({}, 'coach-missing-branch');
        _syncLegacy();
        _state.lastProfilesMode = 'coach-missing-branch';
        _updateWindowMetrics();
        return false;
    }

    const key = isCoach
        ? 'students:profiles:active:' + clubId + ':coach:' + coachBranch
        : 'students:profiles:active:' + clubId + ':admin';

    // D1C3B1: duplicate mount is idempotent. Preserve pending/complete authority
    // state and let the already-registered listener deliver its own snapshot.
    // Registry key is not an auth identity; same key + changed UID/epoch must re-own.
    const sameVerifiedListenerOwner = _state.activeListenerKey === key &&
        _currentVerifiedOwnerMatches(context, _state.authoritySessionEpoch, _state.activeOwnerUid) &&
        _normalizeRole(_state.role) === _contextRole(context) &&
        _normalizeBranchForAuthority(_state.coachBranch) === _normalizeBranchForAuthority(coachBranch);
    if (sameVerifiedListenerOwner && _profilesReconnectPhase === 'cleanup-blocked') return false;
    if (!isCoach && !_profilesReconnectEventsBound) {
        _profilesReconnectEventsBound = true;
        window.addEventListener?.('online', _scheduleProfilesReconnect);
        window.document?.addEventListener?.('visibilitychange', _scheduleProfilesReconnect);
    }
    // B6 L01: idempotence requires the complete expected topology, not just
    // the primary key. Reuse the SAME owner/generation to repair only a missing
    // existing slot; never reset a healthy subscription or its active map.
    let primaryRegistered = typeof window.hasListener === 'function' && window.hasListener(key);
    const legacyKey = isCoach && coachBranch === 'CS1' ? key + ':legacy-primary' : null;
    let legacyRegistered = !legacyKey || (typeof window.hasListener === 'function' && window.hasListener(legacyKey));
    const repairSameOwnerSlot = sameVerifiedListenerOwner && (!primaryRegistered || !legacyRegistered);
    if (primaryRegistered && sameVerifiedListenerOwner && legacyRegistered && window.hasListener(key)) {
        _state.activeListenerKey = key;
        _state.activeListenerMounted = true;
        _state.role = _contextRole(context);
        _state.coachBranch = coachBranch;
        _updateWindowMetrics();
        return true;
    }
    if ((primaryRegistered && !sameVerifiedListenerOwner) ||
        (_state.activeListenerKey && _state.activeListenerKey !== key &&
            typeof window.hasListener === 'function' && window.hasListener(_state.activeListenerKey))) {
        const unsubscribeErrorsBefore = getListenerMetrics().unsubscribeErrors;
        resetProfilesListeners('verified-owner-changed-on-same-key');
        // A thrown unsubscribe can remove the registry key while the physical
        // subscription remains alive. A second SDK listener would overlap it.
        if (getListenerMetrics().unsubscribeErrors !== unsubscribeErrorsBefore) {
            console.error('[ProfilesListener] owner takeover blocked: unsubscribe failed');
            return false;
        }
        // Fail closed if cleanup couldn't remove old owner. No parallel readers.
        if (typeof window.hasListener === 'function' &&
            (window.hasListener(key) || (legacyKey && window.hasListener(legacyKey)))) return false;
        setActiveProfiles({}, 'verified-owner-changed');
        setQuitProfiles({}, 'verified-owner-changed');
        _syncLegacy();
        _ctx = _resolveProfilesContext(context);
        primaryRegistered = typeof window.hasListener === 'function' && window.hasListener(key);
        legacyRegistered = !legacyKey || (typeof window.hasListener === 'function' && window.hasListener(legacyKey));
    }

    const mountGeneration = repairSameOwnerSlot ? _activeMountGeneration : ++_activeMountGeneration;
    const capturedAuthEpoch = window.__verifiedAuthContextState?.generation ?? null;
    const capturedAuthUid = window.__verifiedAuthContextState?.uid ?? null;
    _state.authoritySessionEpoch = capturedAuthEpoch;
    _state.activeOwnerUid = capturedAuthUid;
    if (!repairSameOwnerSlot) {
        _state.dashboardHydrationReconciled = false;
        _clearQuitContextRetry();
        _state.quitContextRetryCount = 0;
        _state.coachCanonicalActiveMap = {};
        _state.coachLegacyActiveMap = {};
        _state.coachRosterVerifiedInSession = false;
        _state.coachPrimaryServerSeen = false;
        _state.coachLegacyServerSeen = false;
        _state.coachPrimaryFailed = false;
        _state.coachLegacyFailed = false;
        _state.activeListenerFailed = false;
    }
    _state.role = _contextRole(context);
    _state.coachBranch = coachBranch;
    // Restored slots have a fresh first snapshot even if the sibling is healthy.
    // Do not let the old slot's metadata latch skip that initial delivery.
    if (repairSameOwnerSlot && !primaryRegistered) {
        _state.activeListenerFailed = false;
        _state.coachRosterVerifiedInSession = false;
        _state.coachPrimaryServerSeen = false;
        _state.coachCanonicalActiveMap = {};
        _state.coachPrimaryFailed = false;
    }
    if (repairSameOwnerSlot && !legacyRegistered) {
        _state.coachRosterVerifiedInSession = false;
        _state.coachLegacyServerSeen = false;
        _state.coachLegacyActiveMap = {};
        _state.coachLegacyFailed = false;
    }
    if (repairSameOwnerSlot && isCoach) _invalidateAll('coach-listener-slot-repair-pending');
    if (!isCoach && !repairSameOwnerSlot) {
        _state.authorityClubId = clubId;
        _state.fullAuthoritySnapshotSeen = false;
        _state.fullAuthoritySnapshotCount = 0;
        _state.fullAuthorityComplete = false;
        _state.authorityServerConfirmed = false;
        _state.authorityFreshness = 'pending';
        _state.authorityHasPendingWrites = false;
        _state.authoritySnapshotVersion = 0;
        markQuitComplete(false);
    }

    // V5U6G: Admin emergency full-profile fallback and the normal active-module
    // owner are mutually exclusive. The fallback must be removed BEFORE the
    // active listener is created, so there is no overlap window on recovery.
    if (!isCoach) {
        const emergencyFallbackKey = 'global:profiles:' + clubId;
        if (typeof window.hasListener === 'function' && window.hasListener(emergencyFallbackKey)) {
            if (typeof window.removeListener !== 'function') {
                console.error('[ProfilesAuthority] Cannot takeover emergency fallback without listener cleanup API — fail closed');
                if (typeof window.recordRuntimeError === 'function') {
                    window.recordRuntimeError('profiles.fallback-takeover', new Error('listener-cleanup-api-unavailable'), {
                        classification: 'profile-fallback-takeover-blocked', clubId,
                    });
                }
                return false;
            }
            window.removeListener(emergencyFallbackKey, 'profiles-active-module-takeover');
            if (window.hasListener(emergencyFallbackKey)) {
                console.error('[ProfilesAuthority] Emergency fallback cleanup verification failed — active mount blocked');
                if (typeof window.recordRuntimeError === 'function') {
                    window.recordRuntimeError('profiles.fallback-takeover', new Error('fallback-cleanup-verification-failed'), {
                        classification: 'profile-fallback-takeover-blocked', clubId,
                    });
                }
                return false;
            }
            console.info('[ProfilesAuthority] emergency-full-fallback → active-module takeover completed');
        }
    }

    _state.activeListenerKey = key;

    // [Phase 3.7C] Capture baseline compat count TRƯỚC khi mount
    if (window.studentProfileStore && typeof window.studentProfileStore.getAllProfilesCompat === 'function') {
        const compat = window.studentProfileStore.getAllProfilesCompat();
        _state.previousCompatCount = compat ? Object.keys(compat).length : 0;
    } else if (window.__profileScaleMetrics) {
        _state.previousCompatCount = window.__profileScaleMetrics.allProfilesCompatCount || 0;
    }

    // ── Firebase SDK ──────────────────────────────────────────────────────────
    const fb = window._fb_init || {};
    const { query: fbQuery, where: fbWhere, onSnapshot: fbOnSnapshot } = fb;

    if (!fbOnSnapshot || (isCoach && (!fbQuery || !fbWhere))) {
        console.warn('[ProfilesListener] Firebase SDK chưa sẵn — fallback');
        if (isCoach) loadCoachBranchProfilesFallback('sdk-not-ready');
        else loadFullProfilesFallback('sdk-not-ready');
        return false;
    }

    if (!window.safeRegisterSnapshot) {
        console.warn('[ProfilesListener] safeRegisterSnapshot chưa sẵn — fallback');
        if (isCoach) loadCoachBranchProfilesFallback('no-safeRegisterSnapshot');
        else loadFullProfilesFallback('no-safeRegisterSnapshot');
        return false;
    }

    // Coach uses existing branch slots; local classifier handles legacy statuses.

    if (!primaryRegistered) window.safeRegisterSnapshot(
        key,
        () => {
            let activeQuery;
            try {
                if (isCoach) {
                    activeQuery = fbQuery(profRef, fbWhere('branch', '==', coachBranch));
                } else {
                    activeQuery = profRef;
                }
            } catch (qErr) {
                console.warn('[ProfilesListener] Build query lỗi:', qErr.message, '— fallback');
                setTimeout(() => {
                    // Existing deferred fallback must remain owned by the caller
                    // even if verified authentication changes before this tick.
                    if (_state.activeListenerKey !== key ||
                        mountGeneration !== _activeMountGeneration ||
                        !_currentVerifiedOwnerMatches(context, capturedAuthEpoch, capturedAuthUid)) return;
                    if (isCoach) loadCoachBranchProfilesFallback('query-build-error');
                    else loadFullProfilesFallback('query-build-error');
                }, 0);
                return () => {};
            }

            const unsub = fbOnSnapshot(
                activeQuery,
                { includeMetadataChanges: true },
                (snap) => {
                    // An old/disposed snapshot may not replace the current club authority.
                    if (_ctx?.clubId !== clubId || _state.activeListenerKey !== key || mountGeneration !== _activeMountGeneration || !_currentVerifiedOwnerMatches(context, capturedAuthEpoch, capturedAuthUid)) return;
                    if (isCoach) {
                        _state.coachPrimaryFailed = false;
                        _state.activeListenerFailed = _state.coachLegacyFailed;
                    } else _state.activeListenerFailed = false;
                    _state.activeSnapshotCount++;
                    if (typeof window.recordFirestoreSnapshotAttribution === 'function') {
                        window.recordFirestoreSnapshotAttribution('profiles.activeListener', snap, {
                            initial: _state.activeSnapshotCount === 1,
                            reason: isCoach ? 'coach-branch-only-query' : 'full-profiles-authoritative'
                        });
                    }
                    if (window.markListenerSnapshot) window.markListenerSnapshot(key);

                    // B6 P01/P02: already-server-verified, unchanged metadata
                    // must not traverse 1,500 documents or invalidate Attendance.
                    // First snapshot and cache/pending→server transitions still run.
                    const stableServerEvent = snap?.metadata?.fromCache === false &&
                        snap?.metadata?.hasPendingWrites === false;
                    const noDocumentChanges = typeof snap?.docChanges === 'function' &&
                        snap.docChanges().length === 0;
                    if (stableServerEvent && noDocumentChanges &&
                        (isCoach ? _state.coachPrimaryServerSeen :
                            (_state.authorityServerConfirmed && _state.authorityFreshness === 'fresh' &&
                             _state.dashboardHydrationReconciled))) {
                        _updateWindowMetrics();
                        return;
                    }
                    if (isCoach) _state.coachPrimaryServerSeen = stableServerEvent;
                    // A network-only metadata demotion may reuse the last-good
                    // roster for local queuing. Changed/pending data cannot.
                    if (isCoach && !stableServerEvent &&
                        (!noDocumentChanges || snap?.metadata?.hasPendingWrites !== false)) {
                        _state.coachRosterVerifiedInSession = false;
                    }

                    let snapshotMap = {};
                    snap.forEach(d => {
                        const id = d.id.trim();
                        if (id) snapshotMap[id] = d.data();
                    });
                    if (isCoach) {
                        // No status prefilter in Firestore: classify EACH in-branch
                        // profile using the existing canonical status contract.
                        const activeMap = {};
                        for (const [id, profile] of Object.entries(snapshotMap)) {
                            if (classifyProfileStatus(profile) === 'active') activeMap[id] = profile;
                        }
                        _state.coachCanonicalActiveMap = activeMap;
                        // A cache/pending callback may demote verified freshness,
                        // but must never replace the last-good canonical roster.
                        if (!_publishCoachRealtimeRoster('primary-snapshot')) {
                            if (_coachRosterReadiness() !== 'verified') _updateWindowMetrics();
                        }
                        return;
                    }

                    // D1C3B3: metadata is required evidence. A cached or pending-write
                    // snapshot may support offline display elsewhere, but it cannot
                    // promote Debt/Quit/Dashboard totals to server-verified.
                    const metadata = snap?.metadata;
                    const serverVerified = metadata?.fromCache === false && metadata?.hasPendingWrites === false;
                    const wasVerified = _state.authorityServerConfirmed === true;
                    const previousFreshness = _state.authorityFreshness;
                    const hadPendingWrites = _state.authorityHasPendingWrites;
                    _state.authorityHasPendingWrites = metadata?.hasPendingWrites === true;
                    if (!serverVerified) {
                        _state.authorityFreshness = wasVerified ? 'stale' : 'pending';
                        _updateWindowMetrics();
                        if (wasVerified && (previousFreshness !== _state.authorityFreshness || hadPendingWrites !== _state.authorityHasPendingWrites)) {
                            _routeExamFromProfileAuthority('profiles-snapshot-unverified', clubId);
                        }
                        if (!_state.authorityHasPendingWrites) _scheduleProfilesReconnect();
                        try { window.DebtProfileReadBoundary?.markActiveSyncStage?.('profilePendingSnapshotAt', { clubId }); } catch (_) {}
                        if (typeof window.invalidateByDomain === 'function') window.invalidateByDomain('debt', 'profiles-snapshot-unverified');
                        if (typeof window.invalidateDashboard === 'function') window.invalidateDashboard('profiles-snapshot-unverified');
                        return;
                    }
                    // Metadata-only server acknowledgement: promote pending cache once;
                    // after confirmation no redundant complete-store sync/render.
                    const changes = typeof snap.docChanges === 'function' ? snap.docChanges() : null;
                    if (wasVerified && _state.authorityFreshness === 'fresh' && changes && changes.length === 0) {
                        _state.authorityHasPendingWrites = false;
                        if (!_state.dashboardHydrationReconciled) {
                            _reconcileInitialDashboardMembers(Object.values(snapshotMap).filter(p => classifyProfileStatus(p) === 'active').length);
                        }
                        _updateWindowMetrics();
                        return;
                    }
                    _state.authorityServerConfirmed = true;
                    _clearProfilesReconnectTimer();
                    _profilesReconnectPhase = 'idle';
                    _state.authorityFreshness = 'fresh';
                    _state.authorityHasPendingWrites = false;
                    _state.authoritySnapshotVersion++;

                    // D1C3B Admin authority: this full snapshot is the sole input that
                    // replaces all profile buckets. A later partial status snapshot can
                    // no longer overwrite the canonical active set because Admin no
                    // longer owns a status-filtered profile listener.
                    const previousFullMap = { ...((window.__store && window.__store.profiles) || window.allProfiles || {}) };
                    const fullMap = snapshotMap;
                    let activeCount = 0;
                    Object.values(fullMap).forEach(profile => {
                        if (classifyProfileStatus(profile) === 'active') activeCount++;
                    });
                    syncLegacyAllProfiles(fullMap, 'full-profiles:admin-authority', { complete: true });

                    // R13-A12: member-event history is read-only from the existing full
                    // Profiles authority. If a live mutation moves a join/quit date,
                    // dirty both the previous and next history months without creating
                    // any profile read. Finance proof remains independent.
                    if (changes && changes.length > 0 && typeof window._moduleDashboard?.markStatsDirty === 'function') {
                        const selectedMonth = String(window.__store?.selectedMonth || document.getElementById('filterMonth')?.value || '').slice(0, 7);
                        const historyMonths = typeof window.getRecentMonths === 'function' && /^\d{4}-\d{2}$/.test(selectedMonth)
                            ? new Set(window.getRecentMonths(selectedMonth, 6)) : null;
                        const affectedMemberMonths = new Set();
                        for (const change of changes) {
                            if (!change || !change.doc) continue;
                            const id = String(change.doc.id || '').trim();
                            const previous = previousFullMap[id] || null;
                            const next = change.type === 'removed' ? null : (change.doc.data() || null);
                            for (const profile of [previous, next]) {
                                if (!profile) continue;
                                const joinMonth = typeof window.getStudentJoinMonth === 'function'
                                    ? window.getStudentJoinMonth(id, profile) : '';
                                const quitMonth = typeof window.getStudentQuitMonth === 'function'
                                    ? window.getStudentQuitMonth(profile) : '';
                                if (joinMonth && (!historyMonths || historyMonths.has(joinMonth))) affectedMemberMonths.add(joinMonth);
                                if (quitMonth && (!historyMonths || historyMonths.has(quitMonth))) affectedMemberMonths.add(quitMonth);
                            }
                        }
                        affectedMemberMonths.forEach(month => {
                            window._moduleDashboard.markStatsDirty(month, 'profiles-member-history-mutation', 'members');
                        });
                    }
                    markActiveLoaded(true);
                    markQuitLoaded(true);
                    markQuitComplete(true);
                    _syncLegacy();

                    _state.authorityClubId = clubId;
                    _state.fullAuthoritySnapshotSeen = true;
                    _state.fullAuthoritySnapshotCount = Number(snap.size || Object.keys(fullMap).length || 0);
                    _state.fullAuthorityComplete = true;
                    _state.quitLoaded = true;
                    _state.quitCompletenessReconciled = true;
                    _state.quitAuthorityState = 'complete';
                    _state.quitAuthorityClubId = clubId;
                    _state.quitAuthorityLoadedAt = Date.now();
                    _state.quitAuthorityDirtyReason = '';
                    _state.activeListenerMounted = true;
                    _state.lastProfilesMode      = 'full-profiles-authoritative';

                    // R2R5.2B: the old invalidateByDomain('exam') route is not a
                    // supported Exam presentation handler. Route only confirmed
                    // profile authority to the existing Exam presentation owner;
                    // hidden Exam remains zero-DOM-work and tab-entry renders RAM.
                    _routeExamFromProfileAuthority('full-profiles-authoritative-snapshot', clubId);
                    window.syncClubStatsCache?.schedule?.('profiles-server-confirmed');

                    // Initial snapshot is complete even when the club has zero profiles.
                    if (!isCoach && _state.activeSnapshotCount === 1 && !_state.dashboardHydrationReconciled &&
                        typeof window._moduleDashboard?.reconcileHydrationEvidence === 'function') {
                        // Server-first Admin snapshot: canonical complete even at zero.
                        window._moduleDashboard.reconcileHydrationEvidence({
                            domain: 'members',
                            reason: 'full-profiles-authoritative-initial-hydration',
                            evidence: { activeCount, activeAvailable: true, coverageComplete: true },
                        });
                        _state.dashboardHydrationReconciled = true;
                    } else if (!isCoach && _state.activeSnapshotCount > 1 && !_state.dashboardHydrationReconciled) {
                        // Cache→server metadata-only delivery can be callback #2 or later.
                        _reconcileInitialDashboardMembers(activeCount);
                    } else if (!isCoach && _state.activeSnapshotCount > 1 && _state.dashboardHydrationReconciled && typeof snap.docChanges === 'function') {
                        const dashboardProfileChanges = snap.docChanges().filter(change =>
                            change && (change.type === 'added' || change.type === 'modified' || change.type === 'removed')
                        );
                        if (dashboardProfileChanges.length > 0 && typeof window._moduleDashboard?.markStatsDirty === 'function') {
                            window._moduleDashboard.markStatsDirty('', 'profiles-live-mutation', 'members');
                        }
                    }

                    _updateWindowMetrics();
                    let _syncPlan = null;
                    try {
                        _syncPlan = window.DebtProfileReadBoundary?.markActiveSyncStage?.('profileServerFreshAt', { clubId }) || null;
                        if (_syncPlan?.affectsDebt) {
                            window.DebtProfileReadBoundary?.markActiveSyncStage?.('debtRefreshRequestedAt', { clubId, onlyDebt: true });
                        } else if (_syncPlan?.tracked) {
                            window.DebtProfileReadBoundary?.clearFreshSyncOperations?.({ clubId });
                        }
                    } catch (_) {}
                    const _invalidateResult = _invalidateAll('full-profiles-authoritative-snapshot', { syncPlan: _syncPlan });
                    if (_syncPlan?.affectsDebt && _invalidateResult?.studentsRefreshAccepted) {
                        try {
                            window.DebtProfileReadBoundary?.acceptDebtRefreshOperations?.(_syncPlan.operationIds, { clubId });
                        } catch (_) {}
                    }
                    if (!isCoach && typeof window.scheduleAutomaticDebtProfileCoverage === 'function') {
                        window.scheduleAutomaticDebtProfileCoverage('full-profiles-authoritative-snapshot');
                    }
                },
                (err) => {
                    if (_ctx?.clubId !== clubId || _state.activeListenerKey !== key ||
                        mountGeneration !== _activeMountGeneration ||
                        !_currentVerifiedOwnerMatches(context, capturedAuthEpoch, capturedAuthUid)) return;
                    _state.activeListenerFailed = true;
                    _state.activeQueryErrorCount++;
                    console.warn('[ProfilesListener] Active query lỗi:', err.code || err.message);
                    if (isCoach) {
                        _state.coachRosterVerifiedInSession = false;
                        _state.coachPrimaryServerSeen = false;
                        _state.coachPrimaryFailed = true;
                        _invalidateAll('coach-branch-primary-error');
                        _updateWindowMetrics();
                        if (err?.code === 'permission-denied') window.invalidateCoachBranchAuthority?.(err.code);
                        if (err?.code !== 'permission-denied') loadCoachBranchProfilesFallback('active-query-error:' + (err.code || 'unknown'));
                    } else if (_waitingForFirstProfilesSnapshot()) {
                        _clearProfilesReconnectTimer();
                        _profilesReconnectState(err?.code?.split('/').at(-1) === 'permission-denied' ? 'first-denied' : 'first-error');
                    } else loadFullProfilesFallback('active-query-error:' + (err.code || 'unknown'));
                }
            );

            return unsub;
        },
        {
            owner:  'students',
            scope:  'global',
            tabId:  null,
            reason: context.reason || 'active-profiles-mount-3.7C',
        }
    );

    // Phase 4K-6V4B: CS1 also reads the legacy primary-branch value `Mặc định`.
    // A separate listener avoids combining two Firestore `in` filters
    // (`status in [...]` + `branch in [...]`), which is not portable across SDK/index versions.
    if (isCoach && coachBranch === 'CS1') {
        const legacyKey = key + ':legacy-primary';
        _state.coachLegacyListenerKey = legacyKey;
        if (!legacyRegistered) window.safeRegisterSnapshot(
            legacyKey,
            () => {
                const legacyQuery = fbQuery(profRef, fbWhere('branch', '==', 'Mặc định'));
                return fbOnSnapshot(
                    legacyQuery,
                    { includeMetadataChanges: true },
                    (snap) => {
                        // D1C3B4: a queued callback from a disposed CS1 legacy listener
                        // cannot revive profiles from an earlier club, uid or auth epoch.
                        if (_ctx?.clubId !== clubId ||
                            _state.activeListenerKey !== key || _state.coachLegacyListenerKey !== legacyKey ||
                            mountGeneration !== _activeMountGeneration || _state.role !== 'coach' ||
                            _normalizeBranchForAuthority(_state.coachBranch) !== _normalizeBranchForAuthority(coachBranch) ||
                            !_currentVerifiedOwnerMatches(context, capturedAuthEpoch, capturedAuthUid)) return;
                        if (typeof window.recordFirestoreSnapshotAttribution === 'function') {
                            window.recordFirestoreSnapshotAttribution('profiles.activeLegacyPrimaryListener', snap, {
                                initial: true,
                                reason: 'legacy-primary-branch-compat'
                            });
                        }
                        if (window.markListenerSnapshot) window.markListenerSnapshot(legacyKey);
                        const stableServerEvent = snap?.metadata?.fromCache === false &&
                            snap?.metadata?.hasPendingWrites === false;
                        if (stableServerEvent && _state.coachLegacyServerSeen &&
                            typeof snap?.docChanges === 'function' && snap.docChanges().length === 0) {
                            _updateWindowMetrics();
                            return;
                        }
                        _state.coachLegacyFailed = false;
                        _state.activeListenerFailed = _state.coachPrimaryFailed;
                        _state.coachLegacyServerSeen = stableServerEvent;
                        if (!stableServerEvent &&
                            (snap?.metadata?.hasPendingWrites !== false ||
                             typeof snap?.docChanges !== 'function' || snap.docChanges().length !== 0)) {
                            _state.coachRosterVerifiedInSession = false;
                        }
                        const legacyMap = {};
                        snap.forEach(d => {
                            const id = d.id.trim();
                            if (!id) return;
                            const profile = d.data();
                            if (classifyProfileStatus(profile) === 'active') legacyMap[id] = profile;
                        });
                        _state.coachLegacyActiveMap = legacyMap;
                        if (!_publishCoachRealtimeRoster('legacy-alias-snapshot')) _updateWindowMetrics();
                    },
                    (err) => {
                        // The context object may be rebuilt by an idempotent
                        // mount. Use the same verified owner predicate as data.
                        if (_ctx?.clubId !== clubId || _state.activeListenerKey !== key ||
                            _state.coachLegacyListenerKey !== legacyKey || mountGeneration !== _activeMountGeneration ||
                            _state.role !== 'coach' ||
                            _normalizeBranchForAuthority(_state.coachBranch) !== _normalizeBranchForAuthority(coachBranch) ||
                            !_currentVerifiedOwnerMatches(context, capturedAuthEpoch, capturedAuthUid)) return;
                        _state.activeQueryErrorCount++;
                        _state.coachLegacyServerSeen = false;
                        _state.coachRosterVerifiedInSession = false;
                        _state.coachLegacyFailed = true;
                        _state.activeListenerFailed = true;
                        _invalidateAll('coach-branch-alias-error');
                        _updateWindowMetrics();
                        console.warn('[ProfilesListener] Legacy primary branch query failed:', err.code || err.message);
                        if(err?.code==='permission-denied')window.invalidateCoachBranchAuthority?.(err.code);
                    }
                );
            },
            {
                owner: 'students',
                scope: 'global',
                tabId: null,
                reason: 'coach-legacy-primary-branch-compat-4K-6V4B',
            }
        );
    }
    const mounted = window.hasListener?.(key) === true;
    if (mounted && _profilesReconnectPhase === 'idle' && !_profilesReconnectTimer && _waitingForFirstProfilesSnapshot()) {
        _watchProfilesServer(mountGeneration);
    }
    return mounted && (!legacyKey || window.hasListener(legacyKey));
}

// ─────────────────────────────────────────────────────────────────────────────
// CLEANUP ACTIVE LISTENER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Xóa active profiles listener.
 * @param {string} [reason]
 */
export function cleanupActiveProfilesListener(reason) {
    _clearProfilesReconnectTimer();
    if (_state.activeListenerKey && window.removeListener) {
        window.removeListener(_state.activeListenerKey, reason || 'cleanup-active-profiles');
    }
    if (_state.coachLegacyListenerKey && window.removeListener) {
        window.removeListener(_state.coachLegacyListenerKey, reason || 'cleanup-coach-legacy-primary-profiles');
    }
    _state.activeListenerMounted = false;
    _state.activeListenerKey     = null;
    _state.coachLegacyListenerKey = null;
    _state.coachCanonicalActiveMap = {};
    _state.coachLegacyActiveMap = {};
    _state.coachRosterVerifiedInSession = false;
    _state.coachPrimaryServerSeen = false;
    _state.coachLegacyServerSeen = false;
    _state.coachPrimaryFailed = false;
    _state.coachLegacyFailed = false;
}

// ─────────────────────────────────────────────────────────────────────────────
// LAZY LOAD QUIT PROFILES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Load quit profiles một lần khi cần (getDocs, không realtime).
 *
 * Phase 3.7C:
 *   - quitLoadingInProgress guard — tránh parallel load
 *   - Sau thành công → sync + invalidate quit list
 *   - Lỗi → full fallback (với fallback loop guard)
 *
 * @param {string} [reason]
 * @param {{ profRef?, db?, clubId? }} [contextOverride]
 * @returns {Promise<void>}
 */
export async function loadQuitProfilesIfNeeded(reason, contextOverride, options = {}) {
    const ctx = _resolveProfilesContext(contextOverride);
    if (_hasQuitContext(ctx) && (!_ctx || !_hasQuitContext(_ctx))) {
        _ctx = ctx;
        _state.quitContextRecoveryCount++;
        _state.quitContextLastRecoveredAt = Date.now();
        _state.quitContextRetryCount = 0;
        _clearQuitContextRetry();
    }
    if (_isCoachContext(ctx)) {
        window.RoleReadBoundary?.canMount?.('profiles.quit', { reason: reason || 'quit-authority' });
        return false;
    }

    const clubId = String((ctx && ctx.clubId) || window.__store?.clubId || '').trim();
    const forceRefresh = options.force === true;
    const sameClub = !!clubId && _state.quitAuthorityClubId === clubId;
    const dirty = _state.quitAuthorityState === 'dirty' ||
        _state.quitAuthorityState === 'error' ||
        !!_state.quitAuthorityDirtyReason;

    // D1C3B: Admin's full realtime snapshot already classified quitProfiles from
    // the same authoritative input. Never pay a second full getDocs for Quit.
    if (
        clubId &&
        _state.fullAuthoritySnapshotSeen === true &&
        _state.fullAuthorityComplete === true &&
        _state.authorityClubId === clubId &&
        _state.authorityServerConfirmed === true &&
        _state.authorityFreshness === 'fresh' &&
        isQuitComplete() === true
    ) {
        _state.quitLoaded = true;
        _state.quitCompletenessReconciled = true;
        _state.quitAuthorityState = 'complete';
        _state.quitAuthorityClubId = clubId;
        _state.quitAuthorityDirtyReason = '';
        _updateWindowMetrics();
        return true;
    }

    // D1C3B3: while the Admin full-profile owner is pending (including cache
    // snapshots), Quit must wait for that SAME owner. Never start a parallel
    // full getDocs just because the initial snapshot was not server-confirmed.
    if ((_state.activeListenerKey && !_state.activeListenerFailed) || _state.fallbackInProgress) {
        _state.quitAuthorityState = _state.authorityFreshness === 'stale' ? 'stale' : 'loading';
        _updateWindowMetrics();
        return false;
    }
    // H8R2 D: completeness/mutation state is the primary invalidation authority.
    // Re-opening the tab or merely waiting 60 seconds MUST NOT trigger another
    // full profiles getDocs. Retry remains allowed after error/incomplete/dirty
    // state or an explicit force request.
    if (!forceRefresh && sameClub && !dirty && _state.quitCompletenessReconciled && isQuitComplete()) return true;
    if (_quitAuthorityPromise) return _quitAuthorityPromise;

    if (!_hasQuitContext(ctx)) {
        _state.quitMissingContextCount++;
        _state.quitContextLastMissingAt = Date.now();
        _state.quitAuthorityState = 'waiting-context';
        _state.quitAuthorityError = 'missing-context';
        _state.quitLoadLastReason = reason || '';
        _updateWindowMetrics();
        _armQuitContextRetry(reason || 'quit-authority');
        if (_quitDebugEnabled()) {
            console.debug('[ProfilesListener] Quit authority waiting for runtime context', {
                reason: reason || '',
                hasClubId: !!clubId,
                hasProfRef: !!ctx?.profRef,
                retryCount: _state.quitContextRetryCount,
            });
        }
        return false;
    }
    const fb = window._fb_init || {};
    const fbGetDocs = fb.getDocs;
    if (!fbGetDocs) {
        console.warn('[ProfilesListener] Quit authority getDocs unavailable');
        return false;
    }

    if (_state.quitAuthorityClubId && _state.quitAuthorityClubId !== clubId) {
        setQuitProfiles({}, 'quit-authority-club-switch', { complete: false });
        markQuitLoaded(false);
        markQuitComplete(false);
        _state.quitCompletenessReconciled = false;
    }

    _state.quitLoadingInProgress = true;
    _state.quitAuthorityState = 'loading';
    _state.quitLoadLastReason = reason || '';
    _state.quitAuthorityError = '';
    markQuitComplete(false);

    const quitAuthEpoch = window.__verifiedAuthContextState?.generation ?? null;
    _quitAuthorityPromise = (async () => {
        try {
            // Single authoritative flow: one full collection snapshot, once/session,
            // then local classification. This replaces the old fan-out of many
            // status/boolean/date queries that could each miss a legacy schema.
            const snap = await fbGetDocs(ctx.profRef);
            if (!_currentVerifiedOwnerMatches(ctx, quitAuthEpoch)
                || snap?.metadata?.fromCache !== false || snap?.metadata?.hasPendingWrites !== false) {
                _state.quitLoadingInProgress = false;
                _state.quitAuthorityState = 'pending-server-confirmation';
                _state.quitAuthorityError = 'cached-or-stale-quit-snapshot';
                markQuitComplete(false);
                _updateWindowMetrics();
                return false;
            }
            const fullMap = {};
            snap.forEach(d => {
                const id = String(d.id || '').trim();
                if (id) fullMap[id] = d.data();
            });

            // Full snapshot is the only input allowed to replace all profile buckets.
            syncLegacyAllProfiles(fullMap, 'quit-authoritative:' + (reason || 'tab-open'), { complete: true });
            const quitMap = {};
            Object.entries(fullMap).forEach(([id, data]) => {
                if (classifyProfileStatus(data) === 'quit') quitMap[id] = data;
            });
            setQuitProfiles(quitMap, 'quit-authoritative:' + (reason || 'tab-open'), { complete: true });
            markQuitLoaded(true);
            markQuitComplete(true);

            _state.quitLoaded = true;
            _state.quitCompletenessReconciled = true;
            _state.quitLoadingInProgress = false;
            _state.quitAuthorityState = 'complete';
            _state.quitAuthorityClubId = clubId;
            _state.quitAuthorityLoadedAt = Date.now();
            _state.quitAuthorityDirtyReason = '';
            _state.quitAuthorityDocsRead = snap.size || 0;
            _state.quitLoadCount++;
            _state.lastProfilesMode = 'active-split+quit-authoritative';

            if (typeof window.recordFirestoreReadAttribution === 'function') {
                window.recordFirestoreReadAttribution('profiles.quitAuthoritativeQuery', snap.size || 0, {
                    initial: true,
                    reason: reason || 'quit-authoritative',
                    queryCount: 1,
                    quitCount: Object.keys(quitMap).length,
                });
            }

            _syncLegacy();
            if (window.__store) {
                window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
                window.__store._quitAuthorityVersion = (window.__store._quitAuthorityVersion || 0) + 1;
                window.__store._lastProfileHydrateReason = 'quit-authoritative';
                // Shared pagination belongs to Active/Search and must not become
                // the source for Đã nghỉ after authority is ready.
                const pg = window.__store.pagination && window.__store.pagination.students;
                if (pg && window.getCurrentActiveTabId?.() === 'quit') {
                    pg.searchActive = false;
                    pg.searchQuery = '';
                    pg.currentItems = [];
                    pg.totalLoaded = 0;
                    pg.hasNext = false;
                    pg.hasPrevious = false;
                }
            }
            if (typeof window.invalidateSearchCacheForCurrentTab === 'function') {
                window.invalidateSearchCacheForCurrentTab('quit-authoritative-loaded');
            }
            if (typeof window.refreshListComputation === 'function') {
                window.refreshListComputation('students.quitList', 'quit-authoritative-loaded');
            }
            if (typeof window.invalidateList === 'function') {
                window.invalidateList('students.quitList', 'quit-authoritative-loaded');
            } else if (typeof window.invalidateStudents === 'function') {
                window.invalidateStudents('quit-authoritative-loaded');
            }
            _updateWindowMetrics();
            return true;
        } catch (err) {
            _state.quitLoadingInProgress = false;
            _state.quitAuthorityState = 'error';
            _state.quitAuthorityError = err?.code || err?.message || String(err);
            _state.quitAuthorityDirtyReason = 'authority-error';
            _state.quitQueryErrorCount++;
            markQuitComplete(false);
            console.error('[ProfilesListener] Quit authoritative full snapshot failed:', _state.quitAuthorityError);
            _updateWindowMetrics();
            return false;
        } finally {
            _quitAuthorityPromise = null;
        }
    })();

    return _quitAuthorityPromise;
}

export async function ensureQuitProfilesComplete(reason, options = {}) {
    return loadQuitProfilesIfNeeded(reason || 'ensure-quit-complete', null, options);
}

export function isQuitProfilesComplete() {
    const currentClubId = String((_ctx && _ctx.clubId) || window.__store?.clubId || '').trim();
    return !!currentClubId &&
        _state.quitAuthorityClubId === currentClubId &&
        _state.quitCompletenessReconciled === true &&
        _state.quitAuthorityState === 'complete' &&
        _state.authorityServerConfirmed === true &&
        _state.authorityFreshness === 'fresh' &&
        isQuitComplete() === true;
}


/**
 * H8R2.1 R4 — local-only invalidation for the EXISTING Quit authority.
 * Called by the canonical profile mutation owner when a mutation touches a
 * profile that was/is quit. ZERO Firestore read/write/listener is performed.
 */
export function markQuitAuthorityDirty(reason = 'canonical-quit-profile-mutation') {
    if (_isCoachContext(_ctx)) return false;
    const clubId = String((_ctx && _ctx.clubId) || window.__store?.clubId || '').trim();

    // D1C3B: under the Admin full realtime authority, the canonical mutation owner
    // already merges the updated profile into studentProfileStore immediately and
    // the one full listener will confirm it. Do not demote completeness and trigger
    // a second full getDocs just because membership/status changed locally.
    if (
        clubId &&
        _state.fullAuthoritySnapshotSeen === true &&
        _state.fullAuthorityComplete === true &&
        _state.authorityClubId === clubId &&
        isQuitComplete() === true
    ) {
        _state.quitLoaded = true;
        _state.quitCompletenessReconciled = true;
        _state.quitAuthorityState = 'complete';
        _state.quitAuthorityClubId = clubId;
        _state.quitAuthorityDirtyReason = '';
        _updateWindowMetrics();
        return true;
    }

    _state.quitCompletenessReconciled = false;
    _state.quitAuthorityState = 'dirty';
    _state.quitAuthorityDirtyReason = String(reason || 'canonical-quit-profile-mutation');
    markQuitComplete(false);
    _updateWindowMetrics();
    return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// CLEANUP QUIT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reset quit state.
 * Chuẩn bị sẵn cho Phase 3.8 nếu chuyển sang realtime quit.
 * @param {string} [reason]
 */
export function cleanupQuitProfilesListener(reason) {
    if (_state.quitListenerKey && window.removeListener) {
        window.removeListener(_state.quitListenerKey, reason || 'cleanup-quit-profiles');
    }
    _state.quitListenerKey       = null;
    _state.quitLoaded            = false;
    _state.quitLoadingInProgress = false;
    _state.quitCompletenessReconciled = false;
    _state.quitAuthorityState = 'none';
    _state.quitAuthorityDocsRead = 0;
    _state.quitAuthorityError = '';
    _state.quitAuthorityClubId = '';
    _state.quitAuthorityLoadedAt = 0;
    _state.quitAuthorityDirtyReason = '';
    _quitAuthorityPromise = null;
    markQuitComplete(false);
}

// ─────────────────────────────────────────────────────────────────────────────
// COACH BRANCH-SAFE FALLBACK — never reads the full club collection
// ─────────────────────────────────────────────────────────────────────────────

export async function loadCoachBranchProfilesFallback(reason) {
    const ctx = _ctx;
    const branch = _coachBranch(ctx);
    if (!_isCoachContext(ctx) || !ctx || !ctx.profRef || !branch) {
        console.warn('[ProfilesFallback] Coach branch fallback blocked — missing safe context:', reason);
        return false;
    }
    if (_coachRosterReadiness() === 'verified' ||
        _state.fallbackInProgress || _state.fallbackCount >= _state.maxFallbackPerSession) return false;

    const fb = window._fb_init || {};
    const { query: fbQuery, where: fbWhere, getDocs: fbGetDocs } = fb;
    if (!fbQuery || !fbWhere || !fbGetDocs) return false;

    const fallbackMountGeneration = _activeMountGeneration;
    const fallbackListenerKey = _state.activeListenerKey;
    const fallbackAuthEpoch = window.__verifiedAuthContextState?.generation ?? null;
    const fallbackAuthUid = window.__verifiedAuthContextState?.uid ?? null;
    const isCurrentCoachFallback = () => _ctx?.clubId === ctx.clubId &&
        _activeMountGeneration === fallbackMountGeneration &&
        _state.activeListenerKey === fallbackListenerKey &&
        _normalizeRole(_state.role) === 'coach' &&
        _normalizeBranchForAuthority(_state.coachBranch) === _normalizeBranchForAuthority(branch) &&
        _currentVerifiedOwnerMatches(ctx, fallbackAuthEpoch, fallbackAuthUid);
    if (!isCurrentCoachFallback()) return false;
    _state.fallbackInProgress = true;
    try {
        const aliases = _coachBranchAliases(ctx);
        // R2: reuse ONLY a healthy, same-generation, physically mounted slot.
        // ServerSeen alone is insufficient after listener error/dispose/reconnect.
        const slotHealthy = (alias) => {
            const primary = alias === branch;
            const key = primary ? _state.activeListenerKey : _state.coachLegacyListenerKey;
            return !!key && (typeof window.hasListener === 'function' && window.hasListener(key)) &&
                (primary ? (_state.coachPrimaryServerSeen && !_state.coachPrimaryFailed)
                         : (_state.coachLegacyServerSeen && !_state.coachLegacyFailed));
        };
        const missingAliases = aliases.filter(alias => !slotHealthy(alias));
        if (!missingAliases.length) return false; // all healthy slots: no emergency read
        const snapshots = await Promise.all(missingAliases.map(alias =>
            fbGetDocs(fbQuery(ctx.profRef, fbWhere('branch', '==', alias)))
        ));
        if (!isCurrentCoachFallback() || _coachRosterReadiness() === 'verified') return false;
        // If a reused slot turned stale while awaiting, this request did NOT read
        // that alias. Reject the result instead of publishing a mixed-epoch union.
        if (aliases.some(alias => !missingAliases.includes(alias) && !slotHealthy(alias))) return false;
        // Cache/pending results cannot act as complete even for provisional read.
        if (snapshots.some(snap => snap?.metadata?.fromCache !== false || snap?.metadata?.hasPendingWrites !== false)) {
            _state.fallbackCount++;
            _state.fullFallbackReason = 'coach-branch-unverified:' + reason;
            _updateWindowMetrics();
            return false;
        }
        const docsRead = snapshots.reduce((sum, snap) => sum + (snap.size || 0), 0);
        if (typeof window.recordFirestoreReadAttribution === 'function') {
            window.recordFirestoreReadAttribution('profiles.coachBranchFallbackQuery', docsRead, {
                initial: true,
                reason: reason || 'coach-branch-fallback',
                branch,
                aliases
            });
        }
        const activeMap = {};
        // Read the latest live map at COMMIT time, never freeze it at getDocs start.
        // The primary slot wins duplicate document IDs as in existing realtime.
        for (const alias of aliases.slice().reverse()) {
            if (slotHealthy(alias)) {
                const slotMap = alias === branch ? _state.coachCanonicalActiveMap : _state.coachLegacyActiveMap;
                Object.assign(activeMap, slotMap || {});
            } else {
                const index = missingAliases.indexOf(alias);
                if (index < 0) return false;
                snapshots[index].forEach(d => {
                    const id = d.id.trim();
                    if (!id) return;
                    const data = d.data();
                    if (classifyProfileStatus(data) === 'active') activeMap[id] = data;
                });
            }
        }
        if (!isCurrentCoachFallback() || _coachRosterReadiness() === 'verified') return false;
        setActiveProfiles(activeMap, 'coach-branch-fallback:' + reason);
        setQuitProfiles({}, 'coach-branch-fallback:no-quit-data');
        _syncLegacy();
        _state.fallbackCompleted = true;
        _state.fallbackCount++;
        _state.coachBranchFallbackCount++;
        _state.fullFallbackReason = 'coach-branch-only:' + reason;
        _state.lastProfilesMode = 'coach-branch-fallback';
        _state.activeListenerMounted = true;
        markActiveLoaded(true);
        _invalidateAll('coach-branch-fallback');
        _updateWindowMetrics();
        return true;
    } catch (err) {
        if (!isCurrentCoachFallback()) return false;
        _state.fallbackCount++;
        _state.fullFallbackReason = 'coach-branch-error:' + reason;
        console.error('[ProfilesFallback] Coach branch load failed:', err.code || err.message);
        _updateWindowMetrics();
        return false;
    } finally {
        // The previous session must not clear the new session's in-flight flag.
        if (isCurrentCoachFallback()) _state.fallbackInProgress = false;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// FULL PROFILES FALLBACK — với loop guard (Phase 3.7C)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Load toàn bộ profiles một lần (getDocs, không realtime).
 *
 * Phase 3.7C — Loop Guard:
 *   - fallbackInProgress:  chặn concurrent calls
 *   - fallbackCount >= maxFallbackPerSession: dừng tuyệt đối (default max=3)
 *   - Sau thành công: fallbackCompleted=true, quitLoaded=true
 *
 * @param {string} reason
 * @returns {Promise<boolean>}
 */
export async function loadFullProfilesFallback(reason) {
    if (_isCoachContext()) {
        window.RoleReadBoundary?.canMount?.('profiles.full-fallback', { reason: reason || 'full-fallback' });
        return loadCoachBranchProfilesFallback('redirected-from-full:' + (reason || 'unknown'));
    }
    // ── [Phase 3.7C] Loop guard ────────────────────────────────────────────
    if (_state.fallbackInProgress) {
        console.debug('[ProfilesFallback] Đang chạy — skip:', reason);
        return false;
    }

    if (_state.fallbackCount >= _state.maxFallbackPerSession) {
        console.warn(
            '[ProfilesFallback] Đạt maxFallbackPerSession (' + _state.maxFallbackPerSession + ') — stop. Reason:', reason
        );
        return false;
    }

    const ctx = _ctx;
    if (!ctx || !ctx.profRef) {
        console.warn('[ProfilesFallback] Thiếu context — skip. Reason:', reason);
        return false;
    }

    const clubId = String(ctx.clubId || window.__store?.clubId || '').trim();
    if (
        clubId &&
        _state.fullAuthoritySnapshotSeen === true &&
        _state.fullAuthorityComplete === true &&
        _state.authorityClubId === clubId
    ) {
        return true;
    }

    // First-snapshot errors and timeouts belong to the existing listener's retry action.
    // Opening Debt or a report cannot replace that slot with a one-shot read.
    if (_waitingForFirstProfilesSnapshot()
        && ['first-error','first-denied','first-timeout','cleanup-blocked'].includes(_profilesReconnectPhase)) return false;
    if (_state.activeListenerKey && !_state.activeListenerFailed) {
        return false;
    }

    // Emergency one-shot fallback and normal realtime authority are exclusive.
    // The failed owner must be removed AND its absence proven before getDocs.
    if (_state.activeListenerKey) {
        if (typeof window.hasListener !== 'function' || typeof window.removeListener !== 'function') {
            console.error('[ProfilesFallback] Listener cleanup/verification API unavailable — fallback blocked');
            return false;
        }
        if (window.hasListener(_state.activeListenerKey)) {
            window.removeListener(_state.activeListenerKey, 'full-fallback-takeover:' + (reason || 'unknown'));
            if (window.hasListener(_state.activeListenerKey)) {
                console.error('[ProfilesFallback] Active authority cleanup verification failed — fallback blocked');
                return false;
            }
        }
        ++_activeMountGeneration; // discard callbacks from disposed owner
        _state.activeListenerMounted = false;
        _state.fullAuthoritySnapshotSeen = false;
        _state.fullAuthorityComplete = false;
    }

    const fb = window._fb_init || {};
    const { getDocs: fbGetDocs } = fb;
    if (!fbGetDocs) {
        console.error('[ProfilesFallback] getDocs không sẵn');
        return false;
    }

    console.warn('[ProfilesFallback] Loading full profiles —', reason);
    _state.fallbackInProgress = true;
    const fallbackContext = ctx;
    const fallbackEpoch = window.__verifiedAuthContextState?.generation ?? null;
    const isCurrentFallbackContext = () => _ctx === fallbackContext
        && _currentVerifiedOwnerMatches(fallbackContext, fallbackEpoch)
        && String(window.__store?.clubId || window.__store?.currentClubId || '') === clubId
        && (!window.__store?.currentClubId || String(window.__store.currentClubId) === clubId)
        && _normalizeRole(window.userRole || window.__store?.userRole || fallbackContext.role) === _normalizeRole(fallbackContext.role)
        && !_isCoachContext();
    const recoverRealtimeOwner = () => {
        if (_ctx !== fallbackContext) return false;
        // Fail closed during recovery, including when the SDK/registry is missing
        // or the bounded recovery budget has been exhausted. A one-shot scan
        // must not masquerade as permanent realtime coverage.
        _state.fullAuthoritySnapshotSeen = false;
        _state.fullAuthorityComplete = false;
        _state.lastProfilesMode = 'full-fallback-awaiting-realtime';
        _updateWindowMetrics();
        if (isCurrentFallbackContext() && _state.fallbackCount < _state.maxFallbackPerSession) {
            return mountActiveProfilesListener({ ...fallbackContext, reason: 'full-fallback-realtime-recovery' }) === true;
        }
        return false;
    };

    try {
        const snap    = await fbGetDocs(ctx.profRef);
        if (!isCurrentFallbackContext()) {
            _state.fallbackInProgress = false;
            return false; // logout/club/role switch occurred during one-shot read
        }
        if (typeof window.recordFirestoreReadAttribution === 'function') {
            window.recordFirestoreReadAttribution('profiles.fullFallbackQuery', snap.size || 0, {
                initial: true,
                reason: reason || 'full-fallback'
            });
        }
        // A getDocs response can be served entirely by offline persistence.
        // Cache-only one-shot results must never become full profile authority.
        if (snap?.metadata?.fromCache !== false || snap?.metadata?.hasPendingWrites !== false) {
            _state.fallbackInProgress = false;
            _state.fallbackCount++;
            _state.authorityFreshness = _state.authorityServerConfirmed ? 'stale' : 'pending';
            recoverRealtimeOwner();
            return false;
        }
        const fullMap = {};
        snap.forEach(d => {
            const id = d.id.trim();
            if (id) fullMap[id] = d.data();
        });

        // One complete-store mutation from the full snapshot. Avoid separate
        // setActive/setQuit version bumps that could create competing authority.
        const _fallbackActive = {};
        const _fallbackQuit   = {};
        Object.entries(fullMap).forEach(([_fId, _fData]) => {
            const _fKind = classifyProfileStatus(_fData);
            if (_fKind === 'quit') _fallbackQuit[_fId] = _fData;
            else _fallbackActive[_fId] = _fData;
        });
        syncLegacyAllProfiles(fullMap, 'full-fallback:' + reason, { complete: true });

        _syncLegacy();

        _state.fallbackInProgress    = false;
        _state.fallbackCompleted     = true;
        _state.fallbackCount++;
        _state.fullFallbackReason    = reason;
        _state.lastProfilesMode      = 'full-fallback';
        _state.authorityClubId       = clubId;
        _state.fullAuthoritySnapshotSeen = true;
        _state.fullAuthoritySnapshotCount = Number(snap.size || Object.keys(fullMap).length || 0);
        _state.fullAuthorityComplete = true;
        _state.authorityServerConfirmed = true;
        _state.authorityFreshness = 'fresh';
        _state.authorityHasPendingWrites = false;
        _state.authoritySnapshotVersion++;
        _state.authoritySessionEpoch = fallbackEpoch;
        _state.quitLoaded            = true;
        _state.quitLoadingInProgress = false;
        // This is a one-shot emergency full read, not a mounted realtime listener.
        _state.activeListenerMounted = false;
        // [Phase 3.7C+A] Explicit store state sync — safety layer on top of syncLegacyAllProfiles
        markActiveLoaded(true);
        markQuitLoaded(true);
        markQuitComplete(true);
        _state.quitCompletenessReconciled = true;
        _state.quitAuthorityState = 'complete';
        _state.quitAuthorityClubId = String(ctx.clubId || window.__store?.clubId || '').trim();
        _state.quitAuthorityLoadedAt = Date.now();
        _state.quitAuthorityDirtyReason = '';
        _state.quitAuthorityDocsRead = snap.size || 0;

        // R2R5.2B: emergency full server authority follows the same presentation
        // route as realtime authority. Cache-only fallback returned above and can
        // never call this path.
        _routeExamFromProfileAuthority('full-profiles-fallback', clubId);

        // V5U6C2: if the initial status query needed its existing full fallback,
        // replace the provisional zero/incomplete hydration evidence with the
        // complete classified active set. This remains RAM-only for Dashboard.
        if (
            !_isCoachContext() &&
            _state.activeSnapshotCount <= 1 &&
            /active-zero|active-query-error/.test(String(reason || '')) &&
            typeof window._moduleDashboard?.reconcileHydrationEvidence === 'function'
        ) {
            window._moduleDashboard.reconcileHydrationEvidence({
                domain: 'members',
                reason: 'active-profiles-initial-fallback-hydration',
                evidence: {
                    activeCount: Object.keys(_fallbackActive).length,
                    activeAvailable: true,
                    coverageComplete: true,
                },
            });
        }

        // [GITHUB-FIX Task 4] Bump _dataVersion + refreshListsComputation sau fallback
        if (window.__store) {
            window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
            window.__store._lastProfileHydrateReason = reason || 'full-profiles-fallback';
        }

        // Phase 4K-2B: Tab-aware invalidation — chỉ refresh đúng tab đang mở, không flush toàn hệ thống.
        // Chỉ dùng _invalidateAll() khi reason chứa 'initial-login' hoặc không xác định được tab.
        {
            const _tab = typeof window.getCurrentActiveTabId === 'function'
                ? window.getCurrentActiveTabId()
                : '';

            let _keys = [];
            if (_tab === 'active')         _keys = ['students.activeList'];
            else if (_tab === 'debt')      _keys = ['students.debtList'];
            else if (_tab === 'quit')      _keys = ['students.quitList'];
            else if (_tab === 'tx')        _keys = ['tx.txList'];
            else if (_tab === 'inventory') _keys = ['inventory.inventoryList', 'inventory.uniformTxList'];
            else if (_tab === 'dashboard') _keys = ['dashboard.summary'];
            else                           _keys = ['students.activeList', 'students.debtList', 'students.quitList'];

            if (typeof window.invalidateLists === 'function') {
                window.invalidateLists(_keys, 'full-profiles-fallback-tab-aware');
            } else if (typeof window.invalidateList === 'function') {
                _keys.forEach(k => window.invalidateList(k, 'full-profiles-fallback-tab-aware'));
            } else if (typeof window.invalidateCurrentTab === 'function') {
                window.invalidateCurrentTab('full-profiles-fallback-tab-aware');
            } else {
                // Last-resort: only if we cannot determine tab, flush all
                _invalidateAll('full-profiles-fallback');
            }
        }

        // Phase 4K-2: Chỉ invalidate search cache của tab hiện tại — không clear toàn bộ.
        if (typeof window.invalidateSearchCacheForCurrentTab === 'function') {
            window.invalidateSearchCacheForCurrentTab('full-profiles-fallback');
        } else if (typeof window.clearSearchRuntimeCache === 'function') {
            window.clearSearchRuntimeCache('full-profiles-fallback');
        }

        _updateWindowMetrics();
        recoverRealtimeOwner();
        return true;

    } catch (err) {
        _state.fallbackInProgress = false;
        _state.fallbackCount++;
        _state.fullFallbackReason = reason + ':error';
        console.error('[ProfilesFallback] Full load thất bại:', err.message || err.code);
        _updateWindowMetrics();
        recoverRealtimeOwner();
        return false;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// ENSURE ALL PROFILES FOR EXPORT (Phase 3.7C)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Đảm bảo toàn bộ profiles (active + quit) đã loaded trước khi export/report.
 *
 * Flow:
 *   1. Nếu quitLoaded → return true (đủ data)
 *   2. Thử loadQuitProfilesIfNeeded()
 *   3. Nếu vẫn thiếu → loadFullProfilesFallback()
 *   4. Return boolean — có data hay không
 *
 * KHÔNG đổi format export. KHÔNG đổi business logic. KHÔNG DOM.
 *
 * @param {string} [reason]
 * @returns {Promise<boolean>}
 */
export async function ensureAllProfilesForExport(reason) {
    if (_isCoachContext()) {
        window.RoleReadBoundary?.canMount?.('profiles.export-all', { reason: reason || 'export' });
        return false;
    }
    _state.exportEnsureAllProfilesCount++;
    const tag = reason || 'export';

    if (isQuitProfilesComplete()) return true;

    // V5Q: ensure a single authoritative full snapshot for export/report.
    try {
        await ensureQuitProfilesComplete(tag + ':quit');
    } catch (_e) {
        // tiếp tục xuống full fallback
    }

    if (isQuitProfilesComplete()) return true;

    // Fallback full nếu authoritative quit load thất bại
    const ok = await loadFullProfilesFallback(tag + ':full');
    _updateWindowMetrics();
    return ok || isQuitProfilesComplete();
}

// ─────────────────────────────────────────────────────────────────────────────
// isQuitProfilesLoaded
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {boolean} */
export function isQuitProfilesLoaded() {
    return _state.quitLoaded;
}

// ─────────────────────────────────────────────────────────────────────────────
// RESET ALL (Phase 3.7C — reset _state fields mới)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reset toàn bộ state. Gọi khi logout / club-switch.
 * @param {string} [reason]
 */
export function resetProfilesListeners(reason) {
    ++_activeMountGeneration;
    _clearProfilesReconnectTimer();
    _profilesReconnectPhase = 'idle';
    _profilesReconnectAttempts = 0;
    _profilesReconnectLastAt = -Infinity;
    cleanupActiveProfilesListener(reason || 'reset');
    cleanupQuitProfilesListener(reason   || 'reset');

    // Listener
    _state.activeListenerMounted   = false;
    _state.activeSnapshotCount     = 0;
    _state.dashboardHydrationReconciled = false;
    _state.activeQueryErrorCount   = 0;
    _state.activeListenerFailed = false;
    _state.activeListenerFailed = false;
    _state.authorityClubId         = '';
    _state.fullAuthoritySnapshotSeen = false;
    _state.fullAuthoritySnapshotCount = 0;
    _state.fullAuthorityComplete  = false;
    _state.authorityServerConfirmed = false;
    _state.authorityFreshness = 'pending';
    _state.authorityHasPendingWrites = false;
    _state.authoritySnapshotVersion = 0;
    _state.authoritySessionEpoch = null;
    _state.activeOwnerUid = null;
    _state.role                    = '';
    _state.coachBranch             = '';
    _state.coachBranchFallbackCount = 0;
    _state.coachLegacyListenerKey = null;
    _state.coachCanonicalActiveMap = {};
    _state.coachLegacyActiveMap = {};
    _state.coachRosterVerifiedInSession = false;
    _state.coachPrimaryServerSeen = false;
    _state.coachLegacyServerSeen = false;
    _state.coachPrimaryFailed = false;
    _state.coachLegacyFailed = false;

    // Quit
    _state.quitLoaded              = false;
    _state.quitLoadCount           = 0;
    _state.quitQueryErrorCount     = 0;
    _state.quitLoadLastReason      = '';
    _state.quitLoadingInProgress   = false;
    _state.quitCompletenessReconciled = false;
    _state.quitAuthorityState      = 'none';
    _state.quitAuthorityDocsRead   = 0;
    _state.quitAuthorityError      = '';
    _state.quitAuthorityClubId     = '';
    _state.quitAuthorityLoadedAt   = 0;
    _state.quitAuthorityDirtyReason = '';
    _state.quitMissingContextCount = 0;
    _state.quitContextRecoveryCount = 0;
    _state.quitContextRetryCount = 0;
    _state.quitContextLastMissingAt = 0;
    _state.quitContextLastRecoveredAt = 0;
    _quitAuthorityPromise          = null;
    _clearQuitContextRetry();
    markQuitComplete(false);

    // Fallback guard
    _state.fallbackInProgress      = false;
    _state.fallbackCompleted       = false;
    _state.fallbackCount           = 0;
    _state.fullFallbackReason      = '';

    // Coverage guard
    _state.hasTriggeredActiveCoverageFallback = false;
    _state.activeCoverageWarnings  = 0;
    _state.suspiciousActiveCountEvents = 0;
    _state.activeCoverageLastReason = '';
    _state.previousCompatCount     = 0;
    _state.previousActiveCount     = -1;

    // Mode + export
    _state.lastProfilesMode        = 'none';
    _state.exportEnsureAllProfilesCount = 0;

    _ctx = null;
    _updateWindowMetrics();
    console.debug('[ProfilesListener] reset —', reason || 'no reason');
}

// ─────────────────────────────────────────────────────────────────────────────
// METRICS GETTER (Phase 3.7C — đầy đủ)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Metrics đầy đủ — merge store metrics + listener state + coverage guard.
 * @returns {object}
 */
export function getProfilesListenerMetrics() {
    const storeM = (typeof window.getProfileScaleMetrics === 'function')
        ? window.getProfileScaleMetrics()
        : getProfileScaleMetrics();
    const cfg = getProfileStatusConfig();

    return {
        // Listener
        // Scoped listener context; this does not grant full-club authority.
        // Coach owns a branch roster, so authorityClubId stays Admin-only.
        clubId:                            String(_ctx?.clubId || ''),
        activeListenerMounted:              _state.activeListenerMounted,
        activeSnapshotCount:                _state.activeSnapshotCount,
        activeQueryErrorCount:              _state.activeQueryErrorCount,
        authorityClubId:                    _state.authorityClubId,
        fullAuthoritySnapshotSeen:          _state.fullAuthoritySnapshotSeen,
        fullAuthoritySnapshotCount:         _state.fullAuthoritySnapshotCount,
        fullAuthorityComplete:              _state.fullAuthorityComplete,
        authorityServerConfirmed:           _state.authorityServerConfirmed,
        authorityFreshness:                 _state.authorityFreshness,
        authorityReconnectPhase:            _profilesReconnectPhase,
        authorityReconnectAttempts:         _profilesReconnectAttempts,
        authorityHasPendingWrites:          _state.authorityHasPendingWrites,
        authoritySnapshotVersion:           _state.authoritySnapshotVersion,
        authoritySessionEpoch:              _state.authoritySessionEpoch,
        // R2: read-only identity of existing physical Coach roster owner for
        // Attendance write guard; not a new auth/store authority.
        activeOwnerUid:                     _state.activeOwnerUid,
        activeListenerKey:                  _state.activeListenerKey,
        coachLegacyListenerKey:             _state.coachLegacyListenerKey,
        coachPrimaryServerSeen:             _state.coachPrimaryServerSeen,
        coachLegacyServerSeen:              _state.coachLegacyServerSeen,
        coachPrimaryFailed:                 _state.coachPrimaryFailed,
        coachLegacyFailed:                  _state.coachLegacyFailed,
        coachOfflineRosterReady:            _state.coachRosterVerifiedInSession === true,
        role:                               _state.role,
        coachBranch:                        _state.coachBranch,
        coachBranchFallbackCount:           _state.coachBranchFallbackCount,
        coachRosterReadiness:               _coachRosterReadiness(),
        coachRosterCoverage:                _state.role === 'coach' ? (_coachRosterReadiness() === 'verified' ? 'branch-server-verified' : 'branch-pending') : 'not-applicable',
        // Quit
        quitLoaded:                         _state.quitLoaded,
        quitLoadCount:                      _state.quitLoadCount,
        quitQueryErrorCount:                _state.quitQueryErrorCount,
        quitLoadInProgress:                 _state.quitLoadingInProgress,
        quitLoadLastReason:                 _state.quitLoadLastReason,
        quitCompletenessReconciled:          _state.quitCompletenessReconciled,
        quitAuthorityState:                  _state.quitAuthorityState,
        quitAuthorityDocsRead:               _state.quitAuthorityDocsRead,
        quitAuthorityError:                  _state.quitAuthorityError,
        quitAuthorityClubId:                 _state.quitAuthorityClubId,
        quitAuthorityLoadedAt:               _state.quitAuthorityLoadedAt,
        quitAuthorityDirtyReason:             _state.quitAuthorityDirtyReason,
        quitMissingContextCount:              _state.quitMissingContextCount,
        quitContextRecoveryCount:             _state.quitContextRecoveryCount,
        quitContextRetryCount:                _state.quitContextRetryCount,
        quitContextLastMissingAt:              _state.quitContextLastMissingAt,
        quitContextLastRecoveredAt:            _state.quitContextLastRecoveredAt,
        // Fallback guard
        fallbackInProgress:                 _state.fallbackInProgress,
        fallbackCompleted:                  _state.fallbackCompleted,
        fallbackCount:                      _state.fallbackCount,
        fullProfilesFallbackCount:          _state.fallbackCount,
        fullProfilesFallbackReason:         _state.fullFallbackReason,
        fallbackMaxPerSession:              _state.maxFallbackPerSession,
        // Coverage guard
        activeCoverageWarnings:             _state.activeCoverageWarnings,
        activeCoverageFallbackTriggered:    _state.hasTriggeredActiveCoverageFallback,
        activeCoverageLastReason:           _state.activeCoverageLastReason,
        suspiciousActiveCountEvents:        _state.suspiciousActiveCountEvents,
        previousActiveCount:                _state.previousActiveCount,
        previousCompatCount:                _state.previousCompatCount,
        // Mode + config
        lastProfilesMode:                   _state.lastProfilesMode,
        activeQueryValues:                  cfg.activeQueryValues,
        quitQueryValues:                    cfg.quitQueryValues,
        statusConfig:                       cfg,
        // Export
        exportEnsureAllProfilesCount:       _state.exportEnsureAllProfilesCount,
        // Store metrics
        ...storeM,
    };
}
