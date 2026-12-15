// js/core/clubStatsAutoCache.js
// Phase 4K-6I-F — Admin-side automatic SuperAdmin stats cache sync
// Purpose:
// - SuperAdmin must NOT aggregate/count all club subcollections on login.
// - Each Admin client already has profiles/transactions for its own club in memory.
// - This module computes lightweight cached summary fields and writes them to clubs/{clubId}.
// - SuperAdmin then reads O(1) club root cache fields without runAggregationQuery storms.

import { getFinancialBookingMonth } from "./examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { buildDashboardMemberHistory, computeMonthlyFinanceHistory } from "../utils/monthlyHelpers.js?v=a9r18-r13a13r2-dashboard-new-member-quickpay-critical-path-20261215";

const FINANCE_CACHE_PROOF = 'server-count-and-rows-v1';
function hasVerifiedFinanceCacheCoverage(coverage, month) {
  return coverage?.month === month && coverage.financeComplete === true
    && coverage.financialProof === FINANCE_CACHE_PROOF && !coverage.integrityReview;
}
const BOOTSTRAP_ATTEMPTS = 8;
const BOOTSTRAP_DELAY_MS = 3500;
const REVIEW_RETRY_DELAY_MS = 1000;
const FINANCE_AUTO_VERIFY_REASON = 'finance-server-complete-auto-verification';

let _started = false;
let _timer = null;
let _lastSyncAt = 0;
let _lastFingerprint = '';
let _lastMemberWrite = null;
let _bootstrap = null;
let _lastResult = null;
let _syncInFlight = null;
let _autoVerifyFlight = null;
let _autoVerifyCoverageKey = '';
const _autoVerifyMetrics = { triggerCount:0, active:0, peak:0, lastTrigger:'', lastKey:'', lastResult:null };

function _nowVNDate() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}

function getCurrentMonthVN() {
  return _nowVNDate().toISOString().slice(0, 7);
}

function _statsDocId(monthKey) {
  return String(monthKey || getCurrentMonthVN()).replace('-', '_');
}

function _ctx(reason = 'club-stats-auto-cache') {
  return typeof window.getAppContext === 'function' ? (window.getAppContext(reason) || {}) : {};
}

function _isSuperAdminRuntime() {
  try {
    if (typeof window.isSuperAdminRole === 'function' && window.isSuperAdminRole()) return true;
    const st = window.__store || {};
    if (st.currentUser && st.currentUser.isSuperAdmin) return true;
    const role = String(window.userRole || st.userRole || st.role || '').toLowerCase();
    return role === 'super_admin' || role === 'superadmin' || role === 'root';
  } catch (_) {
    return false;
  }
}

function _clubId() {
  const c = _ctx('club-stats-club-id');
  return c.clubId || c.currentClubId || (window.__store && (window.__store.clubId || window.__store.currentClubId)) || window.currentClubId || '';
}

function _profilesMap() {
  const st = window.__store || {};
  return st.profiles || window.allProfiles || {};
}

function _transactionsArray() {
  const st = window.__store || {};
  return Array.isArray(st.transactions) ? st.transactions :
         Array.isArray(st.allTransactions) ? st.allTransactions :
         Array.isArray(window.allTransactions) ? window.allTransactions : [];
}

function _authorityPolicy() {
  return window.ProductionAuthorityPolicy || null;
}

function _clientStatsWriterAllowed() {
  const policy = _authorityPolicy();
  return !!(policy && policy.mode === 'client-only' && policy.statsWriter === 'client');
}

function _transactionFinanceCoverage(monthKey, clubId, projection = window.FinanceService?.getCurrentMonthProjection?.({month:monthKey})) {
  const coverage = window.__store?.transactionCoverage;
  const sameClub = !!coverage && String(coverage.clubId || '') === String(clubId || '');
  const sameMonth = !!coverage && String(coverage.month || '') === String(monthKey || '');
  const proof = sameClub && sameMonth && projection;
  const financeComplete = proof?.complete === true && proof.context?.clubId === clubId;
  return {
    month: monthKey,
    financeComplete,
    coverageStamp: financeComplete ? proof.coverageStamp : '',
    transactionReadMode: String(coverage?.readMode || 'unknown'),
    transactionHitLimit: coverage?.hitLimit === true,
    transactionObservedCount: Math.max(0, Number(coverage?.mergedCount) || 0),
    transactionSourceCounts: coverage?.sourceCounts && typeof coverage.sourceCounts === 'object'
      ? { ...coverage.sourceCounts }
      : {},
    transactionLimit: Math.max(0, Number(coverage?.limit) || 0),
    sameClub,
    sameMonth,
    checkedAt: Date.now(),
  };
}

function _confirmedMembers(context, count) {
  const m = window.getProfilesListenerMetrics?.();
  return !!context && m?.fullAuthorityComplete === true && m.authorityServerConfirmed === true
    && m.authorityFreshness === 'fresh' && m.authorityHasPendingWrites === false
    && m.fullAuthoritySnapshotCount === count && m.authorityClubId === context.clubId
    && m.activeOwnerUid === context.uid && m.authoritySessionEpoch === context.generation ? m : null;
}

function _normalizeStatus(p) {
  if (!p || typeof p !== 'object') return 'unknown';
  if (typeof window.classifyProfileStatus === 'function') {
    try { return window.classifyProfileStatus(p); } catch (_) {}
  }
  const s = String(p.status || p.studentStatus || '').toLowerCase().trim();
  if (s === 'quit' || s === 'nghi' || s === 'nghỉ' || s === 'inactive' || p.active === false || p.isActive === false) return 'quit';
  if (s === 'trial') return 'trial';
  return 'active';
}

function _isExpenseTx(tx) {
  const type = String(tx?.type || tx?.kind || tx?.category || '').toLowerCase();
  return type.includes('chi') || type.includes('expense') || tx?.isExpense === true || tx?.direction === 'expense';
}

function _isIncomeTx(tx) {
  if (!tx || typeof tx !== 'object') return false;
  const amount = Number(tx.amount || tx.total || tx.value || 0);
  if (!Number.isFinite(amount) || amount <= 0) return false;
  if (_isExpenseTx(tx)) return false;
  const type = String(tx.type || '').toLowerCase();
  // Known income types in this app are usually tuition, exam fee, inventory/uniform, admission, other income.
  if (!type) return true;
  if (type.includes('thu') || type.includes('học phí') || type.includes('hoc phi') || type.includes('thi') || type.includes('võ') || type.includes('vo') || type.includes('admission') || type.includes('income')) return true;
  // Fallback: positive non-expense transaction counts as income for SuperAdmin current month summary.
  return true;
}

function _monthlyFinance(txs, monthKey) {
  let monthlyIncome = 0;
  let monthlyExpense = 0;
  let monthlyTxCount = 0;
  for (const tx of txs) {
    if (tx?.financialIntegrityR14 || getFinancialBookingMonth(tx) !== monthKey) continue;
    monthlyTxCount++;
    const amt = Number(tx.amount || tx.total || tx.value || 0);
    if (!Number.isFinite(amt)) continue;
    if (_isExpenseTx(tx)) monthlyExpense += Math.abs(amt);
    else if (_isIncomeTx(tx)) monthlyIncome += amt;
  }
  return { monthlyIncome, monthlyExpense, monthlyTxCount };
}

function computeClubStatsCache(monthKey = getCurrentMonthVN()) {
  const profiles = _profilesMap();
  const txs = _transactionsArray();
  const profileEntries = Object.entries(profiles || {});
  const context = _financeContext(monthKey);
  const memberProof = _confirmedMembers(context, profileEntries.length);
  const coverage = window.getInventoryHistoryPaginationState?.();
  const inventoryProof = coverage?.countEvidence;
  const inventoryCount = context && !coverage?.stale && inventoryProof?.status === 'server-confirmed'
    && inventoryProof.clubId === context.clubId
    && inventoryProof.uid === context.uid && inventoryProof.generation === context.generation
    && inventoryProof.sessionEpoch === context.sessionEpoch && inventoryProof.authGeneration === context.authGeneration
    && Number.isSafeInteger(inventoryProof.count) && inventoryProof.count >= 0 ? inventoryProof.count : null;
  let activeCount = 0;
  let trialCount = 0;
  let quitCount = 0;
  for (const [, p] of profileEntries) {
    const st = _normalizeStatus(p);
    if (st === 'quit') quitCount++;
    else if (st === 'trial') { trialCount++; activeCount++; }
    else activeCount++;
  }
  const memberHistory = buildDashboardMemberHistory({ profiles, months:[monthKey], classifyStatus:_normalizeStatus });
  const monthMemberHistory = memberHistory.months?.[monthKey] || {
    newMembers:0, quitMembers:0, newComplete:false, quitComplete:false,
  };

  const monthProjection = window.FinanceService?.getCurrentMonthProjection?.({month:monthKey});
  const transactionCoverage = _transactionFinanceCoverage(monthKey, _clubId(), monthProjection);
  const proofRows = transactionCoverage.financeComplete ? monthProjection.rows : [];
  const { monthlyIncome, monthlyExpense, monthlyTxCount } = transactionCoverage.financeComplete
    ? _monthlyFinance(proofRows, monthKey) : { monthlyIncome:null, monthlyExpense:null, monthlyTxCount:null };
  const allocation = transactionCoverage.financeComplete
    ? computeMonthlyFinanceHistory(proofRows,[monthKey])[monthKey] : null;
  return {
    month: monthKey,
    statsDocId: _statsDocId(monthKey),
    activeCount,
    trialCount,
    quitCount,
    monthlyNewMembers: Number(monthMemberHistory.newMembers || 0),
    monthlyQuitMembers: Number(monthMemberHistory.quitMembers || 0),
    monthlyNewMembersComplete: monthMemberHistory.newComplete === true,
    monthlyQuitMembersComplete: monthMemberHistory.quitComplete === true,
    undatedJoinProfiles: Number(memberHistory.undatedJoinProfiles || 0),
    undatedQuitProfiles: Number(memberHistory.undatedQuitProfiles || 0),
    profileCount: profileEntries.length,
    txCount: txs.length,
    inventoryCount,
    inventoryCountCheckedAt: inventoryCount === null ? null : inventoryProof.checkedAt,
    memberSnapshotVersion: memberProof?.authoritySnapshotVersion ?? null,
    membersKnown: !!memberProof,
    monthlyIncome,
    monthlyExpense,
    monthlyProfit: transactionCoverage.financeComplete ? monthlyIncome - monthlyExpense : null,
    monthlyTxCount,
    transactionCoverage,
    financialAllocation: allocation,
    financeComplete: transactionCoverage.financeComplete,
    source: 'admin-client-auto-cache',
    computedAt: Date.now(),
    ready: transactionCoverage.financeComplete || !!memberProof || inventoryCount !== null,
  };
}

// Inserted into the existing clubStatsAutoCache owner; no independent writer.
let _pendingRequiredState = null;
let _pendingReviewState = null;
let _financeTransition = null;
let _publishedFinancialScope = '';
let _pendingInvalidation = null;
let _observedRootPublication = null;
let _observedMonthPublication = null;
let _confirmedReceipts = null;
let _integrityReview = null;
let _unsuccessfulRecovery = null;
let _verifiedRecovery = null;
const _hydratedFinanceScopes = new Set();

function _financeContext(month) {
  const auth = window.__verifiedAuthContextState || {}, c = _ctx('finance-cache-authority');
  const clubId = String(_clubId() || '');
  if (auth.ready !== true || !auth.uid || !['admin', 'owner'].includes(String(auth.role || '')) ||
      String(auth.clubId || '') !== clubId || !_clientStatsWriterAllowed() ||
      window.RoleReadBoundary?.canMount?.('club.stats-cache', { reason: 'finance-cache-authority' }) === false) return null;
  return { uid: auth.uid, role: auth.role, clubId, month: String(month || getCurrentMonthVN()),
    generation: auth.generation, sessionEpoch: auth.sessionEpoch, authGeneration: auth.authGeneration,
    db: c.db || window.__store?.db };
}
function _financeIdentity(c) {
  return c ? JSON.stringify([c.uid,c.role,c.clubId,c.month,c.generation,c.sessionEpoch,c.authGeneration]) : '';
}
function _financeContextCurrent(c) {
  const current = c && _financeContext(c.month);
  return !!current && current.db === c.db && _financeIdentity(c) === _financeIdentity(current) && _financeSelectedMonth() === c.month;
}
function _financeSelectedMonth() {
  return String(window.__store?._activeTxListenerMonth || window.__store?.transactionCoverage?.month || '');
}
function _financeScope(c, mode) { return _financeIdentity(c) + '|' + String(mode || 'unknown'); }
function _financeProjection(context) {
  const st = window.__store, coverage = st?.transactionCoverage;
  if (!coverage?.pageEvidence?.epoch || coverage.clubId !== context.clubId || coverage.month !== context.month
      || coverage.readMode !== st._activeTxReadMode || coverage.pageEvidence?.epoch !== st._activeTxProjectionEpoch) return null;
  const revision = Object.values(coverage.pageEvidence.meta || {}).map(source => source?.revision || 0).join('.');
  return { epoch: st._activeTxProjectionEpoch, mode: coverage.readMode, revision };
}
function _sameFinanceOwner(left, right) {
  return !!left && !!right && left.db === right.db
    && _financeIdentity({ ...left, month:right.month }) === _financeIdentity(right);
}

function _hasPublicationWitness(cover, month) {
  return hasVerifiedFinanceCacheCoverage(cover, month) && cover.transactionReadMode === 'canonical'
    && typeof cover.financialMonthStamp === 'string' && !!cover.financialMonthStamp
    && typeof cover.financialPublicationId === 'string'
    && /^[a-f0-9-]{36}$/.test(cover.financialPublicationId)
    && typeof cover.financialReceiptDigest === 'string' && /^[a-f0-9]{64}$/.test(cover.financialReceiptDigest);
}

function _matchesPublication(cover, target, month) {
  return _hasPublicationWitness(cover, month) && cover.financialPublicationId === target.financialPublicationId
    && cover.financialReceiptDigest === target.financialReceiptDigest
    && cover.financialMonthStamp === target.financialMonthStamp;
}

async function _digestReceipts(signatures) {
  const ordered = [...signatures].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ordered)));
  return Array.from(new Uint8Array(bytes), octet => octet.toString(16).padStart(2, '0')).join('');
}

// Both inputs come from existing Firestore owners. Cache and pending snapshots never select a publication.
function observeFinancePublication(clubId, db, snap, month = '') {
  const context = _financeContext(month);
  if (!context || context.clubId !== clubId || context.db !== db
      || snap.metadata?.fromCache !== false || snap.metadata?.hasPendingWrites !== false) return;
  const coverage = snap.data()?.cacheCoverage || null;
  if (month) {
    if (_financeContextCurrent(context)) _observedMonthPublication = { context, coverage };
  } else {
    _observedRootPublication = { context, coverage };
  }
}

function getObservedRootCoverage(clubId, month) {
  const context = _financeContext(month), root = _observedRootPublication;
  return context?.clubId === clubId && _sameFinanceOwner(root?.context, context) && root.coverage?.month === month
    ? root.coverage : null;
}

function _observedPublication(context) {
  const root = getObservedRootCoverage(context.clubId, context.month);
  if (root) return root;
  return _sameFinanceOwner(_observedMonthPublication?.context, context)
    && _observedMonthPublication.context.month === context.month ? _observedMonthPublication.coverage : null;
}

function _observeConfirmedReceipts(context, projection, coverage, snapshot) {
  if (projection.mode !== 'canonical' || !snapshot) return;
  const previous = _confirmedReceipts;
  const same = _sameFinanceOwner(previous?.context, context) && previous.context.month === context.month
    && previous.projection.epoch === projection.epoch;
  if (!snapshot.trusted) {
    if (same && snapshot.fromCache && !snapshot.pending) previous.changes.clear();
    else if (same && snapshot.pending) {
      for (const [id, type] of snapshot.changes) {
        if (previous.changes.size >= 2 * coverage.limit) { previous.changes.clear(); break; }
        previous.changes.set(id, type);
      }
    }
    return;
  }

  const rows = coverage.pageEvidence.rows.canonical;
  if (same && previous.rows === rows && !previous.changes.size && !snapshot.changes.length) return;
  const current = window.FinanceService?.getReceiptSignatures?.(rows);
  if (!current) { _confirmedReceipts = null; return; }
  if (!same) {
    _confirmedReceipts = { context, projection, rows, current, changes:new Map() };
    return;
  }

  // A native document delta, or confirmation of a pending delta, must explain
  // the whole change from the last confirmed set. A short unexplained page is not a deletion.
  const changes = new Map([...previous.changes, ...snapshot.changes]);
  const before = previous.current;
  const removed = [...before.keys()].filter(id => !current.has(id));
  const addedOrEdited = [...current].filter(([id, signature]) => before.get(id) !== signature);
  if ([...removed, ...addedOrEdited.map(([id]) => id)].some(id => window.FinanceService?.isReceiptEditPending?.(id))) {
    // An optimistic edit can remove a receipt from a query without reporting pending writes.
    previous.changes = changes;
    return;
  }
  previous.changes.clear();
  if (removed.some(id => changes.get(id) !== 'removed')
      || addedOrEdited.some(([id]) => !['added','modified'].includes(changes.get(id)))) return;
  _confirmedReceipts = { context, projection, rows, current, changes:new Map() };
  if (!removed.length && !addedOrEdited.length) return;
  const target = _observedPublication(context);
  if (!_hasPublicationWitness(target, context.month)) return;
  const receiptId = addedOrEdited[0]?.[0] || removed[0];
  _enqueueClubStatsState({kind:'invalidate', context, projection, target, before, receiptId, reason:'confirmed-receipt-change'});
}

function notifyReceiptEditAcknowledged() {
  const coverage = window.__store?.transactionCoverage;
  if (coverage?.pageEvidence?.meta?.canonical?.trusted !== true) return;
  notifyFinanceCoverage(coverage, {trusted:true, changes:[]});
}

function _sameFinanceProjection(left, right) {
  return !!left && !!right && left.epoch === right.epoch && left.mode === right.mode;
}
function _reviewCurrent(review, context, projection) {
  return !!review && _financeIdentity(review.context) === _financeIdentity(context)
    && _sameFinanceProjection(review.projection, projection);
}
function _transitionCurrent(t) {
  return !!t && _financeTransition === t && _financeContextCurrent(t.context) &&
    _financeSelectedMonth() === t.context.month && (!t.targetEpoch ||
      (window.__store?._activeTxProjectionEpoch === t.targetEpoch && window.__store?._activeTxReadMode === t.toMode));
}
function _deferredFinanceBarrier() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
function _markFinanceTransitionDirty(t) {
  if (!t.dirtyMarked && typeof window._moduleDashboard?.markStatsDirty === 'function') {
    window._moduleDashboard.markStatsDirty(t.context.month, 'finance-authority-transition', 'finance');
    t.dirtyMarked = true;
  }
}
function _replaceFinanceTransition(t) {
  if (_financeTransition && _financeTransition !== t) {
    _financeTransition.barrier.resolve({ ok: false, stale: true, reason: 'DROP_STALE' });
  }
  if (t) {
    _hydratedFinanceScopes.delete(_financeScope(t.context, t.fromMode));
    _hydratedFinanceScopes.delete(_financeScope(t.context, t.toMode));
  }
  _financeTransition = t;
}
function _newFinanceTransition(context, fromMode, toMode) {
  return { context, fromMode, toMode, sourceEpoch: window.__store?._activeTxProjectionEpoch,
    targetEpoch: null, phase: 'barrier', barrierAck: false, ready: false, completeQueued: false,
    barrier: _deferredFinanceBarrier(), dirtyMarked: false };
}
function _queueFinanceComplete(t) {
  if (!_transitionCurrent(t) || !t.barrierAck || !t.ready || t.completeQueued || t.phase === 'complete') return;
  t.completeQueued = true;
  _enqueueClubStatsState({ kind: 'complete', token: t, context: t.context, reason: 'finance-target-server-complete' });
}
function _acceptFinanceBarrier(t, result) {
  t.barrierAck = result.ok === true;
  if (result.ok) _publishedFinancialScope = '';
  if (_transitionCurrent(t)) {
    t.phase = result.ok ? 'waiting-target' : 'failed';
    t.barrier.resolve({ ...result, isCurrent: () => _transitionCurrent(t) && t.barrierAck });
    if (result.ok) _queueFinanceComplete(t);
  } else {
    t.barrier.resolve({ ok: false, stale: true, reason: 'DROP_STALE' });
    const next = _financeTransition;
    // Same authority rehydration may adopt an already-sent incomplete ACK.
    // It has its own token/epoch; no old COMPLETE or local result is adopted.
    if (next?.inheritedBarrier === t && _transitionCurrent(next)) _acceptFinanceBarrier(next, result);
  }
}
function _enqueueClubStatsState(request) {
  const pending = _pendingRequiredState;
  if (request.verifyFinance) {
    if (pending?.completion && pending.kind === request.kind && pending.token === request.token
        && pending.context.db === request.context.db && _financeIdentity(pending.context) === _financeIdentity(request.context)) {
      return pending.completion.promise;
    }
    let settle;
    const promise = new Promise(resolve => { settle = resolve; });
    request.completion = { promise, settle };
  }
  if (request.kind === 'review') _pendingReviewState = request;
  else if (request.kind === 'invalidate') {
    if (_pendingInvalidation?.target.financialPublicationId !== request.target.financialPublicationId) _pendingInvalidation = request;
  }
  else if (request.kind === 'regular' && pending && (pending.kind !== 'regular'
      || (pending.verifyFinance && !request.verifyFinance))) {
    request.completion?.settle({ok:false,skipped:true,reason:'finance-transition-pending'});
  } else {
    pending?.completion?.settle({ok:false,skipped:true,reason:'finance-request-superseded'});
    _pendingRequiredState = request;
  }
  if (_syncInFlight) return request.completion?.promise || _syncInFlight;
  let resolveFlight;
  _syncInFlight = new Promise(r => { resolveFlight = r; });
  const flight = _syncInFlight;
  (async () => {
    while (_pendingReviewState || _pendingInvalidation || _pendingRequiredState) {
      const req = _pendingReviewState || _pendingInvalidation || _pendingRequiredState;
      if (req.kind === 'review') _pendingReviewState = null;
      else if (req.kind === 'invalidate') _pendingInvalidation = null;
      else _pendingRequiredState = null;
      let result;
      if (!_financeContextCurrent(req.context) || (req.token && !_transitionCurrent(req.token))) {
        result = { ok: false, stale: true, reason: 'DROP_STALE' };
      } else {
        try { result = await _writeClubStatsState(req); }
        catch (error) { result = { ok: false, reason: error?.code || error?.message || 'cache-write-failed' }; }
      }
      _lastResult = result;
      // A scheduled member-only no-op may run next on this same owner. The
      // Dashboard button still receives the result of its own verification.
      req.completion?.settle(result);
      if (req.kind === 'review' && _integrityReview === req.review) {
        req.review.status = result.ok ? 'acknowledged' : 'failed';
        if (!result.ok) req.review.retryAfter = Date.now() + REVIEW_RETRY_DELAY_MS;
      }
      if (req.kind === 'barrier') _acceptFinanceBarrier(req.token, result);
      if (req.kind === 'complete') {
        req.token.completeQueued = false;
        if (_transitionCurrent(req.token) && result.ok) {
          req.token.phase = 'complete';
          _markFinanceTransitionDirty(req.token);
          window.invalidateDashboard?.('finance-authority-complete');
        }
      }
    }
    // Clear synchronously with the final queue check: no finally/microtask gap
    // may swallow a request which joined the previous flight.
    _syncInFlight = null; resolveFlight(_lastResult);
  })().catch(error => {
    const failure={ok:false,reason:error?.message || 'cache-queue-failed'};
    request.completion?.settle(failure);
    _pendingRequiredState?.completion?.settle(failure);
    _syncInFlight = null;
    resolveFlight(failure);
  });
  return request.completion?.promise || flight;
}
function beginFinanceTransition(input = {}) {
  const context = _financeContext(input.month), fromMode = String(input.fromMode || ''), toMode = String(input.toMode || '');
  if (!context || (input.clubId && input.clubId !== context.clubId) || !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(context.month) ||
      !['legacy','canonical'].includes(fromMode) || !['legacy','canonical'].includes(toMode)) {
    return Promise.resolve({ ok: false, reason: 'finance-transition-context-unverified' });
  }
  if (fromMode === toMode) return Promise.resolve({ ok: true, skipped: true, reason: 'same-authority-mode' });
  const old = _financeTransition;
  if (old && _financeContextCurrent(old.context) && _financeIdentity(old.context) === _financeIdentity(context) &&
      old.fromMode === fromMode && old.toMode === toMode && !['complete','failed'].includes(old.phase)) return old.barrier.promise;
  const t = _newFinanceTransition(context, fromMode, toMode);
  _replaceFinanceTransition(t); _markFinanceTransitionDirty(t);
  _enqueueClubStatsState({ kind: 'barrier', token: t, context, reason: 'finance-authority-transition' });
  return t.barrier.promise;
}
function bindFinanceContext(input = {}) {
  const context = _financeContext(input.month);
  if (!context || (input.clubId && input.clubId !== context.clubId)) return { ready: false, wait: Promise.resolve({ ok: false, reason: 'finance-context-unverified' }) };
  let t = _financeTransition;
  const sameScope = t && _financeIdentity(t.context) === _financeIdentity(context);
  if (sameScope && (t.phase === 'failed' || (t.phase === 'complete' && t.toMode === input.toMode))) {
    _replaceFinanceTransition(null); t = null;
  }
  if (t && sameScope && (t.toMode === input.toMode || t.barrierAck) && t.phase !== 'failed') {
    if ((t.targetEpoch && t.targetEpoch !== input.epoch) || t.toMode !== input.toMode) {
      const next = _newFinanceTransition(context, t.fromMode, input.toMode);
      next.targetEpoch = input.epoch; next.inheritedBarrier = t; next.dirtyMarked = t.dirtyMarked;
      next.barrierAck = t.barrierAck; next.phase = t.barrierAck ? 'waiting-target' : 'barrier';
      _replaceFinanceTransition(next); t = next;
      if (t.barrierAck) t.barrier.resolve({ ok: true, reason: 'same-authority-barrier-already-acked', isCurrent: () => _transitionCurrent(t) });
    } else t.targetEpoch = input.epoch;
    return { ready: t.barrierAck, wait: t.barrier.promise };
  }
  if (input.fromMode && input.fromMode !== input.toMode && ['legacy','canonical'].includes(input.fromMode)) {
    const wait = beginFinanceTransition(input); t = _financeTransition;
    if (t && _financeIdentity(t.context) === _financeIdentity(context)) t.targetEpoch = input.epoch;
    return { ready: t?.barrierAck === true, wait };
  }
  return { ready: true, wait: Promise.resolve({ ok: true, reason: 'same-authority-context' }) };
}
function _financeSourcesServerSettled(coverage) {
  const keys = coverage?.readMode === 'canonical' ? ['canonical'] : ['byDate','byTxMonth','byPackageMonth'];
  return coverage?.ready === true && coverage.pageEvidence?.epoch === window.__store?._activeTxProjectionEpoch &&
    keys.every(key => coverage.pageEvidence?.meta?.[key]?.trusted === true);
}
function _notifyFinancialReview(context, projection, coverage) {
  const key = JSON.stringify(coverage.financialIntegrityIssues.map(({ id, code }) => [id, code]).sort());
  const prior = _integrityReview;
  if (_reviewCurrent(prior, context, projection) && prior.key === key) {
    if (prior.status !== 'failed' || Date.now() < prior.retryAfter || prior.attemptedRevision === projection.revision) return;
  }
  const review = { context, projection, key, attemptedRevision: projection.revision, status: 'queued' };
  _integrityReview = review;
  _publishedFinancialScope = '';
  _hydratedFinanceScopes.delete(_financeScope(context, projection.mode));
  _enqueueClubStatsState({ kind: 'review', context, review, reason: 'financial-integrity-review' });
}
function _autoVerifyKey(context, projection, coverage) {
  return JSON.stringify([_financeIdentity(context), projection?.epoch || null, projection?.mode || '', projection?.revision || '',
    coverage?.pageEvidence?.epoch || null, coverage?.readMode || '', coverage?.mergedCount ?? null]);
}
function _financeAutoVerifyEligible(context, coverage) {
  if (!context || !_financeContextCurrent(context) || globalThis.navigator?.onLine === false) return null;
  if (!coverage || coverage !== window.__store?.transactionCoverage || coverage.month !== context.month
      || coverage.clubId !== context.clubId || coverage.hitLimit === true || coverage.pageServerComplete !== true
      || !_financeSourcesServerSettled(coverage)) return null;
  if (_transitionCurrent(_financeTransition) && _financeTransition.phase !== 'complete') return null;
  const projection = _financeProjection(context);
  if (!projection || _reviewCurrent(_integrityReview, context, projection)) return null;
  const monthProof = window.FinanceService?.getCurrentMonthProjection?.({month:context.month});
  if (monthProof?.complete === true) return null;
  return { projection, key:_autoVerifyKey(context, projection, coverage) };
}
function _requestDashboardDisplayVerification(trigger = 'server-complete', coverage = window.__store?.transactionCoverage) {
  const month = String(coverage?.month || _financeSelectedMonth() || '');
  const context = _financeContext(month);
  const sourceServerComplete = coverage?.sourceServerComplete === true
    || (coverage?.sourceServerComplete == null && coverage?.pageServerComplete === true);
  if (!context || !_financeContextCurrent(context) || globalThis.navigator?.onLine === false
      || !coverage || coverage !== window.__store?.transactionCoverage || coverage.clubId !== context.clubId
      || coverage.month !== context.month || coverage.hitLimit === true || sourceServerComplete !== true
      || !_financeSourcesServerSettled(coverage)) {
    return Promise.resolve({complete:false,code:'dashboard/display-proof-not-ready'});
  }
  return Promise.resolve(window.FinanceService?.verifyDashboardMonthProjection?.({ month, reason:'dashboard-' + trigger }))
    .then(proof => {
      if (proof?.complete === true) window.invalidateDashboard?.('dashboard-display-proof-ready');
      return proof || {complete:false,code:'dashboard/display-proof-unavailable'};
    });
}

function _requestFinanceAutoVerification(trigger = 'server-complete', coverage = window.__store?.transactionCoverage) {
  const month = String(coverage?.month || _financeSelectedMonth() || '');
  const context = _financeContext(month);
  const eligible = _financeAutoVerifyEligible(context, coverage);
  if (!eligible) return Promise.resolve({ ok:false, skipped:true, reason:'finance-auto-verification-not-ready' });
  const { key } = eligible;
  if (_autoVerifyFlight?.key === key) return _autoVerifyFlight.promise;
  if (trigger === 'server-complete' && _autoVerifyCoverageKey === key) {
    return Promise.resolve({ ok:false, skipped:true, reason:'finance-auto-verification-already-attempted' });
  }
  if (trigger === 'server-complete') _autoVerifyCoverageKey = key;
  _autoVerifyMetrics.triggerCount++;
  _autoVerifyMetrics.lastTrigger = trigger;
  _autoVerifyMetrics.lastKey = key;
  _autoVerifyMetrics.active++;
  _autoVerifyMetrics.peak = Math.max(_autoVerifyMetrics.peak, _autoVerifyMetrics.active);
  const promise = Promise.resolve().then(() => syncClubStatsCache(FINANCE_AUTO_VERIFY_REASON, context.month))
    .then(result => { _autoVerifyMetrics.lastResult = result; return result; })
    .finally(() => {
      _autoVerifyMetrics.active = Math.max(0, _autoVerifyMetrics.active - 1);
      if (_autoVerifyFlight?.promise === promise) _autoVerifyFlight = null;
    });
  _autoVerifyFlight = { key, promise };
  return promise;
}

function notifyFinanceCoverage(coverage, snapshot) {
  if (!coverage || coverage !== window.__store?.transactionCoverage) return;
  const context = _financeContext(coverage.month);
  const projection = context && _financeProjection(context);
  if (!projection || !_financeContextCurrent(context)) return;
  // R13-A10: source-server completeness is a transport proof, not financial
  // semantic authority. Give Dashboard its read-only recovery attempt before
  // financial-integrity review returns and keeps strict finance blocked.
  if (coverage.hitLimit !== true && coverage.sourceServerComplete === true && _financeSourcesServerSettled(coverage)) {
    void _requestDashboardDisplayVerification('server-complete', coverage);
  }
  if (coverage.reason === 'financial-integrity-review' && coverage.financialIntegrityIssues?.length
      && _financeSourcesServerSettled(coverage)) {
    _notifyFinancialReview(context, projection, coverage);
    return;
  }
  _observeConfirmedReceipts(context, projection, coverage, snapshot);
  if (coverage.hitLimit || coverage.pageServerComplete !== true) return;
  // R13-A8: once canonical transaction coverage is server-complete, the existing
  // stats owner may restore a missing current-month proof exactly once for this
  // evidence revision. No render path performs this verification.
  void _requestFinanceAutoVerification('server-complete', coverage);
  if (!_transactionFinanceCoverage(context.month, context.clubId).financeComplete) return;
  const t = _financeTransition;
  if (_transitionCurrent(t) && t.toMode === coverage.readMode && t.phase !== 'complete') {
    t.ready = true; _markFinanceTransitionDirty(t); _queueFinanceComplete(t); return;
  }
  const scope = _financeScope(context, coverage.readMode);
  if (_reviewCurrent(_integrityReview, context, projection)) {
    _enqueueClubStatsState({ kind: 'regular', context, reason: 'finance-integrity-recovered-evidence' });
    return;
  }
  if (_hydratedFinanceScopes.has(scope)) return;
  _hydratedFinanceScopes.add(scope);
  if (_publishedFinancialScope !== scope) _enqueueClubStatsState({ kind: 'regular', context, reason: 'finance-initial-server-complete' });
}
function isFinanceTransitionPending(clubId, month) {
  const t = _financeTransition;
  return _transitionCurrent(t) && t.context.clubId === clubId && t.context.month === month && t.phase !== 'complete';
}
function syncClubStatsCache(reason = 'manual', month = getCurrentMonthVN()) {
  if (window.RoleReadBoundary?.canMount?.('club.stats-cache', { reason }) === false) {
    return Promise.resolve({ ok: false, skipped: true, reason: 'coach-attendance-only' });
  }
  if (!_clientStatsWriterAllowed()) return Promise.resolve({ ok: false, skipped: true, reason: 'production-policy-stats-writer-disabled' });
  const coverage = window.__store?.transactionCoverage;
  if (coverage?.reason === 'financial-integrity-review' && _financeSourcesServerSettled(coverage)) {
    if (_integrityReview?.status === 'failed') _integrityReview.attemptedRevision = null;
    notifyFinanceCoverage(coverage);
    if (coverage.reason === 'financial-integrity-review' && coverage.month === _financeSelectedMonth()) {
      return _syncInFlight || Promise.resolve({ ok: true, skipped: true, reason: 'finance-review-state-retained' });
    }
  }
  const context = _financeContext(month);
  if (!context) return Promise.resolve({ ok: false, skipped: true, reason: 'finance-cache-context-unverified' });
  const verifyFinance = reason === 'manual' || reason === 'dashboard-manual-verification' || reason === FINANCE_AUTO_VERIFY_REASON;
  if (_transitionCurrent(_financeTransition) && _financeTransition.phase !== 'complete') {
    if (verifyFinance && _financeTransition.barrierAck && _financeTransition.context.month === month) {
      return _enqueueClubStatsState({ kind:'complete', token:_financeTransition, context, reason, verifyFinance });
    }
    return _syncInFlight || Promise.resolve({ ok: false, skipped: true, reason: 'finance-transition-pending' });
  }
  return _enqueueClubStatsState({ kind:'regular', context, reason, verifyFinance });
}

async function _commitFinanceCache({ sdk, db, statsRef, rootRef, writeCache, stats, context, projection, review,
    invalidation, current, transport }) {
  if (typeof sdk.runTransaction !== 'function') throw new Error('finance-cache-transaction-unavailable');
  let reviewMarker;
  if (review) {
    const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(review.key));
    reviewMarker = { witness: Array.from(new Uint8Array(bytes), octet => octet.toString(16).padStart(2, '0')).join(''),
      revision: globalThis.crypto.randomUUID() };
  }

  const publish = proof => sdk.runTransaction(db, async tx => {
    transport.attempts++;
    if (!current()) return { stale: true, reason: 'DROP_STALE' };
    transport.pointReads++;
    const snap = await tx.get(statsRef);
    if (!current()) return { stale: true, reason: 'DROP_STALE' };
    const cover = snap.data()?.cacheCoverage;
    const coverage = cover?.month === context.month ? cover : null;
    if (invalidation) {
      if (!_matchesPublication(coverage, invalidation.target, context.month)) return { reason:'publication-replaced' };
      transport.pointReads++;
      const rootCoverage = (await tx.get(rootRef)).data()?.cacheCoverage;
      if (!current()) return { stale:true, reason:'DROP_STALE' };
      const sameMonth = rootCoverage?.month === context.month;
      if (sameMonth && !_matchesPublication(rootCoverage, invalidation.target, context.month)) return { reason:'root-publication-replaced' };
      transport.pointReads++;
      const {receiptId, before} = invalidation;
      const receipt = (await tx.get(sdk.doc(rootRef, 'transactions', receiptId))).data();
      if (!current()) return { stale:true, reason:'DROP_STALE' };
      const actual = receipt?.accountingMonths?.includes(context.month)
        ? window.FinanceService.getReceiptSignatures([{...receipt, id:receiptId}])?.get(receiptId) : null;
      if (actual === undefined || actual === (before.get(receiptId) ?? null)) return {reason:'receipt-change-unconfirmed'};

      const value = {cacheCoverage:{financeComplete:false, financeState:'FINANCIAL_COVERAGE_UNVERIFIED', checkedAt:Date.now()}};
      tx.set(statsRef, value, {merge:true});
      if (sameMonth) tx.set(rootRef, value, {merge:true});
      return { committed:true, rootWritten:sameMonth };
    }
    const held = coverage?.integrityReview;
    if (reviewMarker && held?.witness === reviewMarker.witness && cover.financeComplete === false) {
      return { coalesced: true };
    }
    const requiredRevision = held ? held.revision : coverage?.financialRecoveryRevision;
    if (!reviewMarker) {
      if (proof && requiredRevision !== proof.revision) return { reason: 'finance-review-revision-changed' };
      const locallyVerified = !held && _verifiedRecovery?.revision === requiredRevision
        && _reviewCurrent(_verifiedRecovery, context, projection);
      if (held || (requiredRevision && !locallyVerified)) {
        if (!proof) return { needsProof: true, revision: requiredRevision };
      }
    }
    writeCache(tx, reviewMarker || null, !!held && !reviewMarker, requiredRevision);
    return { committed: true, recoveredRevision: !reviewMarker ? requiredRevision : null };
  }, { maxAttempts: 3 });

  const first = await publish(null);
  if (!first.needsProof || !current()) return first;
  const { revision } = first;
  if (typeof revision !== 'string' || !revision) return { reason: 'finance-review-authority-unverified' };
  const previous = _unsuccessfulRecovery;
  const attempt = { context, projection, revision };
  if (previous?.revision === revision && _reviewCurrent(previous, context, projection)
      && previous.projection.revision === projection.revision) return { reason: 'finance-review-recovery-await-evidence' };
  const proof = await window.FinanceService?.verifyCurrentMonthProjection?.({ month:context.month, serverReviewRevision:revision });
  transport.pointReads += proof?.pointReadCount || 0;
  transport.countCalls += proof?.countQueryCount || 0;
  transport.queries += proof?.pageCount || 0;
  transport.queryDocumentResults += proof?.sources?.reduce((count, source) => count + source.documentCount, 0) || 0;
  if (!current()) return { stale: true, reason: 'DROP_STALE' };
  const totals = proof?.complete && _monthlyFinance(proof.rows, context.month);
  if (!totals || Object.keys(totals).some(key => totals[key] !== stats[key])) {
    _unsuccessfulRecovery = attempt;
    return { reason: 'finance-review-recovery-await-evidence' };
  }
  return publish({ revision });
}

async function _invalidateFinancePublication(request, sdk) {
  const { context, projection, target, before } = request;
  const current = () => _financeContextCurrent(context) && _sameFinanceProjection(projection, _financeProjection(context));
  if (await _digestReceipts(before) !== target.financialReceiptDigest) return { ok:true, skipped:true, reason:'publication-rows-differ' };
  if (!current()) return { ok:false, stale:true, reason:'DROP_STALE' };

  const { db, clubId, month } = context;
  const transport = {pointReads:0, attempts:0, acknowledgedWrites:0};
  const result = await _commitFinanceCache({sdk, db, context, current, transport, invalidation:request,
    rootRef:sdk.doc(db, 'clubs', clubId), statsRef:sdk.doc(db, 'clubs', clubId, 'stats', _statsDocId(month))});
  if (result.committed) {
    transport.acknowledgedWrites = result.rootWritten ? 2 : 1;
    if (current()) {
      _publishedFinancialScope = '';
      window._moduleDashboard?.markStatsDirty?.(month, 'finance-publication-invalidated', 'finance');
      window.invalidateDashboard?.('finance-publication-invalidated');
    }
  }
  return { ok:result.committed === true || !result.stale, skipped:!result.committed, stale:result.stale === true,
    reason:result.committed ? request.reason : result.reason, transport };
}

async function _writeClubStatsState(request) {
    const reason = request.reason, cid = request.context.clubId;
    const fb = window._fb_init || {};
    const db = request.context.db;
    const writeBatch = fb.writeBatch;
    const doc = fb.doc;

    const blockedReason = !_clientStatsWriterAllowed() ? 'production-policy-stats-writer-disabled' :
      !cid ? 'missing-club-id' :
      !db ? 'missing-db' :
      !writeBatch || !doc ? 'missing-firestore-helpers' :
      _isSuperAdminRuntime() ? 'skip-superadmin-runtime' : '';

    if (blockedReason) {
      _lastResult = { ok: false, reason: blockedReason, at: Date.now() };
      return _lastResult;
    }

    if (request.kind === 'invalidate') return _invalidateFinancePublication(request, fb);

    const monthKey = request.context.month;
    const barrier = request.kind === 'barrier';
    const review = request.review;
    let verification = null;
    if (request.verifyFinance && _financeContextCurrent(request.context)) {
      verification = await window.FinanceService?.verifyCurrentMonthProjection?.({ month:monthKey, reason:request.reason });
    }
    if (!_financeContextCurrent(request.context)) return { ok:false, stale:true, reason:'DROP_STALE' };
    const projection = _financeProjection(request.context);
    // Only the explicit reconciliation may publish finance. Scheduled updates can still maintain member counts and barriers.
    const stats = computeClubStatsCache(monthKey);
    const financeComplete = !!request.verifyFinance && verification?.complete === true && !barrier && !review && stats.financeComplete;
    if (!stats.ready && !barrier && !review) {
      _lastResult = { ok: false, reason: 'data-not-ready', clubId: cid, stats, at: Date.now() };
      return _lastResult;
    }

    if (request.kind === 'complete' && (!request.token.barrierAck || !financeComplete)) {
      return { ok: false, skipped: true, reason: 'target-not-server-confirmed' };
    }
    const isRootMonth = monthKey === getCurrentMonthVN();
    const membersKnown = stats.membersKnown;
    if (!membersKnown && !financeComplete && !barrier && !review) return { ok:false, skipped:true, reason:'data-not-ready' };
    const rootMembers = membersKnown ? {
      cachedActiveCount: stats.activeCount,
      cachedStudentCount: stats.activeCount,
      activeStudentCount: stats.activeCount,
      totalStudents: stats.profileCount,
      cachedProfileCount: stats.profileCount,
    } : {};
    const monthMembers = membersKnown ? {
      activeCount: stats.activeCount,
      profileCount: stats.profileCount,
      totalStudents: stats.profileCount,
      members: {
        active: stats.activeCount,
        ...(stats.monthlyNewMembersComplete ? { new: stats.monthlyNewMembers } : {}),
        ...(stats.monthlyQuitMembersComplete ? { quit: stats.monthlyQuitMembers } : {}),
      },
    } : {};
    const wantedRoot = isRootMonth ? rootMembers : {};
    const wantedMonth = { month:monthKey, ...monthMembers };
    const owner = _financeIdentity(request.context);
    const acknowledged = _lastMemberWrite?.owner === owner && _lastMemberWrite.db === db ? _lastMemberWrite : null;
    const _samePayloadValue = (a, b) => {
      if (a && typeof a === 'object') {
        try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; }
      }
      return a === b;
    };
    const unchanged = (wanted, saved) => Object.entries(wanted).every(([key,value]) => _samePayloadValue(value, saved?.[key]));
    const now = Date.now();
    if (!request.verifyFinance && !barrier && !review && acknowledged
        && unchanged(wantedRoot, acknowledged.root) && unchanged(wantedMonth, acknowledged.month)) {
      _lastResult = { ok: true, skipped: true, reason: 'unchanged-payload', clubId: cid, stats, at: now };
      return _lastResult;
    }

    const statsDocId = stats.statsDocId;
    const coveragePayload = {
      month: monthKey,
      financialMonthStamp: financeComplete ? stats.transactionCoverage.coverageStamp : '',
      financeComplete,
      transactionReadMode: barrier ? request.token.toMode : review?.projection.mode || stats.transactionCoverage.transactionReadMode,
      transactionHitLimit: stats.transactionCoverage.transactionHitLimit,
      transactionObservedCount: barrier ? 0 : stats.transactionCoverage.transactionObservedCount,
      transactionSourceCounts: barrier ? {} : stats.transactionCoverage.transactionSourceCounts,
      transactionLimit: stats.transactionCoverage.transactionLimit,
      financialEvidenceRevision: (review?.projection || projection)?.revision || '',
      checkedAt: now,
    };
    if (financeComplete) {
      const signatures = window.FinanceService.getReceiptSignatures(verification.rows);
      if (!signatures) return { ok:false, skipped:true, reason:'finance/publication-rows-invalid' };
      coveragePayload.financialProof = FINANCE_CACHE_PROOF;
      coveragePayload.financialReceiptDigest = await _digestReceipts(signatures);
      coveragePayload.financialPublicationId = globalThis.crypto.randomUUID();
    }
    // Member counts and verified cash/allocation use the same atomic cache writer.
    const payload = {};
    if (financeComplete) {
      Object.assign(payload, {
        cachedTxCount: stats.txCount,
        cachedCurrentMonthRevenue: stats.monthlyIncome,
        currentMonthRevenue: stats.monthlyIncome,
        cachedMonthlyRevenue: {
          [monthKey]: stats.monthlyIncome,
          [statsDocId]: stats.monthlyIncome,
        },
        revenueByMonth: {
          [monthKey]: stats.monthlyIncome,
          [statsDocId]: stats.monthlyIncome,
        },
        superAdminStats: {
          month: monthKey,
          txCount: stats.txCount,
          revenueTotal: stats.monthlyIncome,
          expenseTotal: stats.monthlyExpense,
          profit: stats.monthlyProfit,
          monthlyTxCount: stats.monthlyTxCount,
          updatedAt: now,
          source: stats.source,
        },
        statsUpdatedAt: now,
        statsSource: stats.source,
      });
    }

    const statsPayload = { month: monthKey };
    if (financeComplete) {
      Object.assign(statsPayload, {
        financialAllocation: stats.financialAllocation,
        income: { total: stats.monthlyIncome },
        expense: { total: stats.monthlyExpense },
        profit: stats.monthlyProfit,
        txCount: stats.monthlyTxCount,
        source: stats.source,
        updatedAt: now,
      });
    }

    const current = () => {
      if (!_financeContextCurrent(request.context) || (request.token && !_transitionCurrent(request.token))) return false;
      const active = _financeProjection(request.context);
      if (review) return _integrityReview === review && _sameFinanceProjection(review.projection, active);
      if (!financeComplete) return true;
      const currentProof = _transactionFinanceCoverage(monthKey, cid);
      return _sameFinanceProjection(projection, active) && projection.revision === active.revision
        && currentProof.financeComplete && currentProof.coverageStamp === stats.transactionCoverage.coverageStamp;
    };
    if (!current()) {
      return { ok: false, stale: true, reason: 'DROP_STALE' };
    }
    // Both documents have active Finance consumers. One canonical batch avoids
    // a root-incomplete / old-stats-complete window and preserves write order.
    const rootRef = isRootMonth ? doc(db, 'clubs', cid) : null;
    const statsRef = doc(db, 'clubs', cid, 'stats', statsDocId);
    const transport = { pointReads:verification?.pointReadCount || 0, countCalls:verification?.countQueryCount || 0,
      queries:verification?.pageCount || 0, queryDocumentResults:verification?.rawDocsRead || 0, attempts:0, acknowledgedWrites:0 };
    let sentRoot, sentMonth;
    const writeCache = (writer, marker, recovered = false, recoveryRevision = null) => {
      const publish = financeComplete || review || barrier;
      if (publish) {
        const state = review ? 'FINANCIAL_REVIEW_REQUIRED' : recovered ? 'RECOVERED_COMPLETE'
          : financeComplete ? 'VERIFIED_COMPLETE' : 'TRANSIENT_LOADING';
        const coverage = { ...coveragePayload, financeState: state };
        if (review || financeComplete) {
          coverage.integrityReview = marker;
          coverage.financialRecoveryRevision = recoveryRevision || null;
        }
        payload.cacheCoverage = coverage;
        statsPayload.cacheCoverage = coverage;
      }
      const freshMembers = membersKnown && !!_confirmedMembers(request.context, stats.profileCount)
        && window.getProfilesListenerMetrics().authoritySnapshotVersion === stats.memberSnapshotVersion;
      sentRoot = isRootMonth && freshMembers ? rootMembers : {};
      sentMonth = { month:monthKey, ...(freshMembers ? monthMembers : {}) };
      const rootValue = { ...sentRoot, ...payload, ...(freshMembers ? {cachedCountUpdatedAt:now} : {}) };
      if (rootValue.superAdminStats && financeComplete && freshMembers) {
        rootValue.superAdminStats = { ...rootValue.superAdminStats,
          activeCount:stats.activeCount,profileCount:stats.profileCount };
      }
      if (rootRef) writer.set(rootRef, rootValue, { merge: true });
      writer.set(statsRef, { ...statsPayload, ...sentMonth, ...(freshMembers ? {memberUpdatedAt:now} : {}) }, { merge: true });
    };
    let rootWriteOk = false, statsWriteOk = false;
    try {
      if (review || financeComplete) {
        const result = await _commitFinanceCache({ sdk: fb, db, statsRef, writeCache, stats,
          context: request.context, projection, review, current, transport });
        if (!result.committed) {
          return { ok: result.coalesced === true, skipped: true, stale: result.stale === true,
            reason: result.coalesced ? 'finance-review-already-acknowledged' : result.reason, transport };
        }
        if (result.recoveredRevision && current()) {
          _verifiedRecovery = { context: request.context, projection, revision: result.recoveredRevision };
        }
      } else {
        const batch = writeBatch(db);
        writeCache(batch);
        await batch.commit();
      }
      rootWriteOk = isRootMonth;
      statsWriteOk = true;
      transport.acknowledgedWrites = isRootMonth ? 2 : 1;
    } catch (error) {
      console.warn('[ClubStatsAutoCache] atomic cache publication failed:', error?.message || error);
    }
    if (statsWriteOk && current()) {
      _lastMemberWrite = { owner, db, root:{...acknowledged?.root,...sentRoot}, month:{...acknowledged?.month,...sentMonth} };
      _lastFingerprint = JSON.stringify([_lastMemberWrite.root,_lastMemberWrite.month]);
      _lastSyncAt = now;
      if (financeComplete) {
        _publishedFinancialScope = _financeScope(request.context, stats.transactionCoverage.transactionReadMode);
        const published = {context:request.context, coverage:statsPayload.cacheCoverage};
        _observedMonthPublication = published;
        if (isRootMonth) _observedRootPublication = published;
        if (_reviewCurrent(_integrityReview, request.context, projection)) _integrityReview = null;
        _unsuccessfulRecovery = null;
      }
    }
    _lastResult = {
      ok: statsWriteOk && current(),
      rootWriteOk,
      statsWriteOk,
      financialRootWriteOk: rootWriteOk && financeComplete,
      financialStatsWriteOk: statsWriteOk && financeComplete,
      financeWriteSkipped: !financeComplete,
      financeVerificationCode: verification?.code || null,
      clubId: cid,
      reason,
      publicationKind: request.kind,
      transport,
      stats,
      at: now,
    };
    if (rootWriteOk) console.info('[ClubStatsAutoCache] synced cache', {
      cid,
      active: stats.activeCount,
      revenue: financeComplete ? stats.monthlyIncome : 'unknown',
      financeComplete,
      reason,
    });
    return _lastResult;
}

function scheduleClubStatsAutoCacheSync(reason = 'schedule', retry = false) {
  const context = _financeContext(getCurrentMonthVN());
  if (!context) return;
  const active = _financeIdentity(context);
  if (!_bootstrap || _bootstrap.identity !== active || _bootstrap.db !== context.db) {
    _bootstrap = {identity:active,db:context.db,attempts:0};
  }
  const slot = _bootstrap;
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(async () => {
    _timer = null;
    if (_bootstrap !== slot || !_financeContextCurrent(context)) return;
    const result = await Promise.resolve().then(() =>
      (reason === 'window-focus' || reason === 'dashboard-open')
        ? Promise.all([
            _requestDashboardDisplayVerification(reason, window.__store?.transactionCoverage),
            _requestFinanceAutoVerification(reason, window.__store?.transactionCoverage),
          ]).then(([display,strict]) => display?.complete ? {ok:true,reason:'dashboard-display-proof-ready',display,strict} : strict)
        : syncClubStatsCache(reason,context.month))
      .catch(error => ({ok:false,reason:error?.code || 'cache-write-failed'}));
    if (_bootstrap !== slot || !_financeContextCurrent(context) || _timer) return;
    if (result?.ok) slot.attempts = BOOTSTRAP_ATTEMPTS;
    else if ((reason === 'app-context-ready' || retry || reason === 'bootstrap') &&
        ['data-not-ready','cache-write-failed','unavailable','deadline-exceeded'].includes(result?.reason) &&
        ++slot.attempts < BOOTSTRAP_ATTEMPTS) scheduleClubStatsAutoCacheSync('bootstrap-retry',true);
  }, retry ? BOOTSTRAP_DELAY_MS : 800);
}

function initClubStatsAutoCache() {
  const role = String(window.userRole || window.__store?.userRole || '').toLowerCase();
  if (!_clientStatsWriterAllowed()) return false;
  if (!['admin', 'owner', 'super_admin', 'superadmin', 'root', 'root_admin', 'admin_root'].includes(role)) return false;
  if (window.RoleReadBoundary?.canMount?.('club.stats-cache', { reason: 'initClubStatsAutoCache' }) === false) return false;
  if (_started) return;
  _started = true;

  scheduleClubStatsAutoCacheSync('bootstrap');

  const _bindOwned = typeof window.addOwnedEventListener === 'function'
    ? window.addOwnedEventListener
    : function(target, type, handler, key, options) {
        target.addEventListener(type, handler, options);
        return () => target.removeEventListener(type, handler, options);
      };

  _bindOwned(
    window,
    'app-context-ready',
    () => scheduleClubStatsAutoCacheSync('app-context-ready'),
    'clubStatsAutoCache:app-context-ready',
    undefined,
    { owner: 'club-stats-auto-cache', scope: 'global', reason: 'auto-cache-context-ready' }
  );
  _bindOwned(
    window,
    'focus',
    () => scheduleClubStatsAutoCacheSync('window-focus'),
    'clubStatsAutoCache:window-focus',
    undefined,
    { owner: 'club-stats-auto-cache', scope: 'global', reason: 'auto-cache-window-focus' }
  );

  window.computeClubStatsCache = computeClubStatsCache;
  window.syncClubStatsCache = syncClubStatsCache;
  window.debugClubStatsAutoCache = function() {
    const stats = computeClubStatsCache();
    const result = {
      started: _started,
      lastSyncAt: _lastSyncAt,
      lastFingerprint: _lastFingerprint,
      lastResult: _lastResult,
      isSuperAdminRuntime: _isSuperAdminRuntime(),
      clubId: _clubId(),
      currentStatsPreview: stats,
      recommendations: [
        'Admin chỉ cập nhật finance cache khi transaction coverage của đúng CLB/tháng là complete.',
        'Coverage unknown/incomplete vẫn có thể cập nhật member cache nhưng không ghi doanh thu/chi phí/lợi nhuận.',
        'SuperAdmin đọc root cache O(1), không chạy runAggregationQuery hàng loạt.',
      ],
    };
    console.log('[debugClubStatsAutoCache]', result);
    return result;
  };
}


// The existing writer API is available before bootstrap. Correctness never
// depends on a role-timed init call or the incidental bootstrap timer.
syncClubStatsCache.beginFinanceTransition = beginFinanceTransition;
syncClubStatsCache.bindFinanceContext = bindFinanceContext;
syncClubStatsCache.notifyFinanceCoverage = notifyFinanceCoverage;
syncClubStatsCache.hasVerifiedFinanceCacheCoverage = hasVerifiedFinanceCacheCoverage;
syncClubStatsCache.observeFinancePublication = observeFinancePublication;
syncClubStatsCache.notifyReceiptEditAcknowledged = notifyReceiptEditAcknowledged;
syncClubStatsCache.getObservedRootCoverage = getObservedRootCoverage;
syncClubStatsCache.isFinanceTransitionPending = isFinanceTransitionPending;
syncClubStatsCache.schedule = scheduleClubStatsAutoCacheSync;
syncClubStatsCache.requestFinanceAutoVerification = _requestFinanceAutoVerification;
syncClubStatsCache.requestDashboardDisplayVerification = _requestDashboardDisplayVerification;
syncClubStatsCache.getAutoVerifyDiagnostics = () => ({
  triggerCount:_autoVerifyMetrics.triggerCount, flightPeak:_autoVerifyMetrics.peak, inFlight:!!_autoVerifyFlight,
  lastTrigger:_autoVerifyMetrics.lastTrigger, lastResult:_autoVerifyMetrics.lastResult,
});
syncClubStatsCache.getFinanceTransitionState = () => ({ phase: _financeTransition?.phase || 'idle',
  month: _financeTransition?.context.month || '', toMode: _financeTransition?.toMode || '',
  barrierAck: _financeTransition?.barrierAck === true, targetReady: _financeTransition?.ready === true,
  inFlight: !!_syncInFlight, pendingRequired: _pendingRequiredState?.kind || '' });
if (typeof window !== 'undefined') window.syncClubStatsCache = syncClubStatsCache;

export { FINANCE_CACHE_PROOF, hasVerifiedFinanceCacheCoverage, initClubStatsAutoCache, syncClubStatsCache, computeClubStatsCache };
