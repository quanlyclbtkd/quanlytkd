/**
 * Phase 4K-6V5U-1 — Student Status Command Cutover
 *
 * Single write owner for student profile/status mutations.
 * IMPORTANT:
 *   - Reuses existing StudentService methods.
 *   - Does not create a parallel Firestore path.
 *   - Commits local stores and invalidates affected domains once after success.
 *   - Finance / inventory / multi-item writes are intentionally out of scope.
 */
import { StudentService } from "../services/students.service.js?v=a9r18-r15-1-transaction-recovery-candidate-20261208";

const BUILD = 'student-status-command-cutover-20260722-v5u1';
const PHASE = '4K-6V5U-1';
const inFlight = new Map();
const metrics = {
  build: BUILD,
  phase: PHASE,
  calls: 0,
  completed: 0,
  failed: 0,
  duplicatePrevented: 0,
  byCommand: {},
  history: [],
};

function _service() {
  return (typeof window !== 'undefined' && window.StudentService) || StudentService;
}
function _key(command, identity) {
  return `${command}:${String(identity || '').trim()}`;
}
function _pushHistory(item) {
  metrics.history.push(item);
  if (metrics.history.length > 60) metrics.history.shift();
}
function _track(command, field) {
  const row = metrics.byCommand[command] || (metrics.byCommand[command] = { calls: 0, completed: 0, failed: 0, duplicatePrevented: 0 });
  row[field] = (row[field] || 0) + 1;
}
async function _run(command, identity, task) {
  const key = _key(command, identity);
  const existing = inFlight.get(key);
  if (existing) {
    metrics.duplicatePrevented++;
    _track(command, 'duplicatePrevented');
    return existing;
  }
  metrics.calls++;
  _track(command, 'calls');
  const startedAt = Date.now();
  const promise = Promise.resolve()
    .then(task)
    .then(value => {
      metrics.completed++;
      _track(command, 'completed');
      _pushHistory({ command, key, ok: true, durationMs: Date.now() - startedAt, at: Date.now() });
      return value;
    })
    .catch(error => {
      metrics.failed++;
      _track(command, 'failed');
      _pushHistory({ command, key, ok: false, message: error?.message || String(error), durationMs: Date.now() - startedAt, at: Date.now() });
      throw error;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

function _getProfile(name) {
  const key = String(name || '').trim();
  if (!key || typeof window === 'undefined') return {};
  try {
    const fromCanonical = window.studentProfileStore?.getProfile?.(key);
    if (fromCanonical) return fromCanonical;
  } catch (_) {}
  return window.__store?.profiles?.[key] || window.allProfiles?.[key] || {};
}


function _sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    try { return JSON.stringify(Array.isArray(a) ? a : []) === JSON.stringify(Array.isArray(b) ? b : []); } catch (_) { return false; }
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return a === b; }
  }
  return a === b;
}
function _changedProfileFields(previous, patch) {
  const prev = previous || {}, next = patch || {};
  return Object.keys(next).filter(field => !_sameValue(prev[field], next[field]));
}
const _DEBT_PROFILE_FIELDS = new Set([
  'status','branch','displayName','name','fullName','studentName','hoTen','nickname','alias',
  'memberId','studentCode','code','searchCode','searchNickname','belt','notes','phone','parentPhone',
  'contactPhone','guardianPhone','dob','tuitionFee','feeExempt','paidUntil','paidMonths','skippedMonths',
  'admissionDate','joinDate','joinedAt','createdAt','enrollDate','isOwed','owedMonths','quitDate',
  'ngayNghi','inactiveDate','stoppedDate','leftDate','nghiDate',
]);
function _fieldsAffectDebt(fields) { return (fields || []).some(field => _DEBT_PROFILE_FIELDS.has(field)); }
function _beginDebtSyncOperation(action, profileId, affectsDebt, options = {}) {
  try { return window.DebtProfileReadBoundary?.beginSyncOperation?.({ action, profileId, affectsDebt, ...options }) || ''; }
  catch (_) { return ''; }
}
function _stableProfileIdentity(profile) {
  const p = profile || {};
  return String(p.profileId || p.id || p.uid || p.memberId || p.memberID || p.studentId || '').trim();
}
function _stableTxIdentity(tx) {
  return String(tx && (tx.profileId || tx.studentId || tx.memberId || tx.memberID) || '').trim();
}
function _canonicalTuitionEvidence(tx) {
  try {
    if (typeof globalThis.isTuitionFinanceTransaction === 'function') return globalThis.isTuitionFinanceTransaction(tx) === true;
    if (typeof globalThis.getAccountingComponents === 'function') {
      const components = globalThis.getAccountingComponents(tx) || [];
      return components.some(component => component && component.kind === 'tuition');
    }
  } catch (_) {}
  return null;
}
function _renameNeedsPrimaryCompletionForDebt(previous, txUpdates) {
  const updates = Array.isArray(txUpdates) ? txUpdates : [];
  if (!updates.length) return false;
  // R6 only consumes transaction months as Debt evidence when paidUntil is absent.
  if (String(previous?.paidUntil || '').trim()) return false;
  const rows = Array.isArray(window.__store?.transactions) ? window.__store.transactions
    : (Array.isArray(window.allTransactions) ? window.allTransactions : []);
  const byId = new Map(rows.map(row => [String(row?.id || row?.txId || ''), row]));
  const stableProfileId = _stableProfileIdentity(previous);
  for (const update of updates) {
    const tx = byId.get(String(update?.txId || ''));
    if (!tx) return true; // unknown/mixed state: fail closed
    const tuitionEvidence = _canonicalTuitionEvidence(tx);
    if (tuitionEvidence === false) continue;
    if (tuitionEvidence == null) return true;
    const txStableId = _stableTxIdentity(tx);
    if (!stableProfileId || !txStableId || txStableId !== stableProfileId) return true;
  }
  return false;
}
function _markDebtSyncOperation(operationId, stage) {
  try { if (operationId) window.DebtProfileReadBoundary?.markSyncStage?.(operationId, stage); } catch (_) {}
}
function _cancelDebtSyncOperation(operationId) {
  try { if (operationId) window.DebtProfileReadBoundary?.cancelSyncOperation?.(operationId); } catch (_) {}
}

function _isQuitProfile(profile) {
  if (!profile || typeof profile !== 'object') return false;
  try {
    if (typeof window !== 'undefined' && typeof window.classifyProfileStatus === 'function') {
      return window.classifyProfileStatus(profile) === 'quit';
    }
  } catch (_) {}
  return String(profile.status || '').trim().toLowerCase() === 'quit';
}

function _commitProfilePatch(name, patch, reason) {
  if (typeof window === 'undefined') return;
  const key = String(name || '').trim();
  const previous = _getProfile(key);
  const next = { ...previous, ...(patch || {}) };

  try { window.syncStudentStatusLocal?.(key, patch, reason); } catch (_) {}
  try { window.studentProfileStore?.mergeProfile?.(key, next, reason); } catch (_) {}
  try {
    if (!window.__store) window.__store = {};
    if (!window.__store.profiles) window.__store.profiles = {};
    window.__store.profiles[key] = next;
    window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
  } catch (_) {}
  try { window.StudentSearchIndex?.invalidate?.(reason); } catch (_) {}
  try { window.invalidateSearchCache?.('students', reason); } catch (_) {}

  // H8R2.1 R4: same-status edits of an already-quit profile are invisible to
  // the active-profile membership listener. Dirty the EXISTING lazy Quit
  // authority locally after the canonical write succeeds; no new listener/read.
  if (_isQuitProfile(previous) || _isQuitProfile(next)) {
    try { window.markQuitAuthorityDirty?.(`${reason}:quit-profile-mutation`); } catch (_) {}
  }

  // Attendance does not share the students computation domain; invalidate it explicitly.
  try { window.invalidateList?.('attendance.list', reason); } catch (_) {}
}

function _commitRename(oldName, newName, patch, reason, options = {}) {
  if (typeof window === 'undefined') return;
  const previous = _getProfile(oldName);
  const next = { ...previous, ...(patch || {}) };
  try { window.studentProfileStore?.removeProfile?.(oldName, `${reason}:remove-old`); } catch (_) {}
  try { window.studentProfileStore?.mergeProfile?.(newName, next, `${reason}:merge-new`); } catch (_) {}
  try {
    if (!window.__store) window.__store = {};
    const map = { ...(window.__store.profiles || {}) };
    delete map[oldName];
    map[newName] = next;
    window.__store.profiles = map;
    window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
  } catch (_) {}
  try { window.invalidateSearchCache?.('students', reason); } catch (_) {}
  if (options.deferStudentsToAuthority !== true) {
    try { window.refreshListsComputation?.(['students.activeList', 'students.quitList', 'students.debtList', 'dashboard.summary'], reason); } catch (_) {}
    try { window.invalidateLists?.(['students.activeList', 'students.quitList', 'students.debtList'], reason); } catch (_) {
      try { window.invalidateList?.('students.activeList', reason); } catch (_) {}
      try { window.invalidateList?.('students.quitList', reason); } catch (_) {}
      try { window.invalidateList?.('students.debtList', reason); } catch (_) {}
    }
    try { window.invalidateDashboard?.(reason); } catch (_) {}
  }
  try { window.invalidateList?.('attendance.list', reason); } catch (_) {}
}

function _completeReadyDebtRefresh(operationId, reason) {
  try {
    const plan = window.DebtProfileReadBoundary?.getOperationRefreshPlan?.(operationId);
    if (!plan?.ready || !Array.isArray(plan.operationIds) || !plan.operationIds.length) return false;
    let acceptedByOwner = false;
    if (typeof window.invalidateLists === 'function') {
      window.invalidateLists(['students.activeList', 'students.quitList', 'students.debtList'], reason);
      acceptedByOwner = true;
    } else if (typeof window.invalidateStudents === 'function') {
      window.invalidateStudents(reason);
      acceptedByOwner = true;
    }
    if (!acceptedByOwner) return false;
    try { window.invalidateDashboard?.(reason); } catch (_) {}
    window.DebtProfileReadBoundary?.acceptDebtRefreshOperations?.(plan.operationIds, { clubId: plan.clubId });
    return true;
  } catch (_) { return false; }
}

function _commitDelete(name, reason, options = {}) {
  if (typeof window === 'undefined') return;
  const key = String(name || '').trim();
  try { window.studentProfileStore?.removeProfile?.(key, reason); } catch (_) {}
  try {
    if (window.__store?.profiles) delete window.__store.profiles[key];
    if (window.__store) window.__store._dataVersion = (window.__store._dataVersion || 0) + 1;
  } catch (_) {}
  try { window.invalidateSearchCache?.('students', reason); } catch (_) {}
  if (options.deferStudentsToAuthority !== true) {
    try { window.refreshListsComputation?.(['students.activeList', 'students.quitList', 'students.debtList', 'dashboard.summary'], reason); } catch (_) {}
    try { window.invalidateLists?.(['students.activeList', 'students.quitList', 'students.debtList'], reason); } catch (_) {}
    try { window.invalidateDashboard?.(reason); } catch (_) {}
  }
  try { window.invalidateList?.('attendance.list', reason); } catch (_) {}
}

export const StudentStatusCommandBoundary = Object.freeze({
  build: BUILD,
  phase: PHASE,

  async updateProfile({ oldName, newName, updateData, txUpdates = [] }) {
    const oldKey = String(oldName || '').trim();
    const newKey = String(newName || oldName || '').trim();
    if (!oldKey || !newKey) throw new Error('[StudentStatusCommandBoundary] Thiếu tên võ sinh.');
    return _run('student.updateProfile', `${oldKey}|${newKey}`, async () => {
      const previous = _getProfile(oldKey);
      const changedFields = _changedProfileFields(previous, updateData);
      const debtAffecting = oldKey !== newKey || _fieldsAffectDebt(changedFields);
      const requiresPrimaryCompletionForDebtRefresh = oldKey !== newKey
        && _renameNeedsPrimaryCompletionForDebt(previous, txUpdates);
      const syncOperationId = _beginDebtSyncOperation('student.updateProfile', oldKey, debtAffecting, {
        requiresPrimaryCompletionForDebtRefresh,
      });
      const mutate = async () => {
        const svc = _service();
        try {
          _markDebtSyncOperation(syncOperationId, 'primaryWriteStart');
          if (oldKey !== newKey) {
            await svc.renameWithBatch(oldKey, newKey, updateData, txUpdates);
            _markDebtSyncOperation(syncOperationId, 'primaryWriteAckAt');
            const profileAckOwned = window.DebtProfileReadBoundary?.isProfileAckOwnedOperation?.(syncOperationId) === true;
            _commitRename(oldKey, newKey, updateData, 'v5u1-profile-rename', { deferStudentsToAuthority: profileAckOwned });
            if (profileAckOwned && requiresPrimaryCompletionForDebtRefresh) {
              _completeReadyDebtRefresh(syncOperationId, 'v5u1-profile-rename-rendezvous');
            }
          } else {
            await svc.updateProfile(oldKey, updateData);
            _markDebtSyncOperation(syncOperationId, 'primaryWriteAckAt');
            _commitProfilePatch(oldKey, updateData, 'v5u1-profile-update');
          }
          return { oldName: oldKey, newName: newKey, renamed: oldKey !== newKey, changedFields, debtAffecting, requiresPrimaryCompletionForDebtRefresh };
        } catch (error) {
          _cancelDebtSyncOperation(syncOperationId);
          throw error;
        }
      };
      const tuitionFields = ['paidUntil', 'paidMonths', 'skippedMonths', 'feeExempt', 'tuitionFee'];
      const tuitionAffecting = changedFields.some(field => tuitionFields.includes(field));
      if (!tuitionAffecting) return mutate();
      const lane = window.TuitionCommandBoundary?.runInProfileTuitionMutationLane;
      if (typeof lane !== 'function') { _cancelDebtSyncOperation(syncOperationId); throw new Error('[StudentStatusCommandBoundary] Tuition profile mutation lane chưa sẵn sàng.'); }
      return lane.call(window.TuitionCommandBoundary, { studentName: oldKey, reason: 'student.updateProfile-tuition-fields' }, mutate);
    });
  },

  async deleteProfile(name) {
    const key = String(name || '').trim();
    if (!key) throw new Error('[StudentStatusCommandBoundary] Thiếu tên võ sinh cần xóa.');
    return _run('student.deleteProfile', key, async () => {
      const syncOperationId = _beginDebtSyncOperation('student.deleteProfile', key, true);
      try {
        _markDebtSyncOperation(syncOperationId, 'primaryWriteStart');
        await _service().deleteProfile(key);
        _markDebtSyncOperation(syncOperationId, 'primaryWriteAckAt');
        const profileAckOwned = window.DebtProfileReadBoundary?.isProfileAckOwnedOperation?.(syncOperationId) === true;
        _commitDelete(key, 'v5u1-profile-delete', { deferStudentsToAuthority: profileAckOwned });
        return { name: key };
      } catch (error) { _cancelDebtSyncOperation(syncOperationId); throw error; }
    });
  },

  async addSkippedMonth(name, month) {
    const key = String(name || '').trim();
    const m = String(month || '').trim();
    return _run('student.addSkippedMonth', `${key}|${m}`, async () => {
      const lane = window.TuitionCommandBoundary?.runInProfileTuitionMutationLane;
      if (typeof lane !== 'function') throw new Error('[StudentStatusCommandBoundary] Tuition profile mutation lane chưa sẵn sàng.');
      return lane.call(window.TuitionCommandBoundary, { studentName: key, reason: 'student.addSkippedMonth' }, async () => {
        await _service().addSkippedMonth(key, m);
        try { window.syncStudentSkippedMonthLocal?.(key, m, 'add', 'v5u1-skip-month-add'); } catch (_) {}
        try { window.invalidateList?.('attendance.list', 'v5u1-skip-month-add'); } catch (_) {}
        try { window.removeStudentFromDebtDom?.(key); } catch (_) {}
        return { name: key, month: m };
      });
    });
  },

  async removeSkippedMonth(name, month) {
    const key = String(name || '').trim();
    const m = String(month || '').trim();
    return _run('student.removeSkippedMonth', `${key}|${m}`, async () => {
      const lane = window.TuitionCommandBoundary?.runInProfileTuitionMutationLane;
      if (typeof lane !== 'function') throw new Error('[StudentStatusCommandBoundary] Tuition profile mutation lane chưa sẵn sàng.');
      return lane.call(window.TuitionCommandBoundary, { studentName: key, reason: 'student.removeSkippedMonth' }, async () => {
        await _service().removeSkippedMonth(key, m);
        try { window.syncStudentSkippedMonthLocal?.(key, m, 'remove', 'v5u1-skip-month-remove'); } catch (_) {}
        try { window.invalidateList?.('attendance.list', 'v5u1-skip-month-remove'); } catch (_) {}
        return { name: key, month: m };
      });
    });
  },

  async markQuit(name, quitDate) {
    const key = String(name || '').trim();
    const patch = { status: 'quit', quitDate: quitDate || new Date().toISOString().slice(0, 10) };
    return _run('student.markQuit', key, async () => {
      const syncOperationId = _beginDebtSyncOperation('student.markQuit', key, true);
      try {
        _markDebtSyncOperation(syncOperationId, 'primaryWriteStart');
        await _service().updateProfile(key, patch);
        _markDebtSyncOperation(syncOperationId, 'primaryWriteAckAt');
        _commitProfilePatch(key, patch, 'v5u1-mark-quit');
        try { window.removeStudentFromDebtDom?.(key); } catch (_) {}
        return { name: key, patch };
      } catch (error) { _cancelDebtSyncOperation(syncOperationId); throw error; }
    });
  },

  getMetrics() {
    return {
      ...metrics,
      inFlightCount: inFlight.size,
      byCommand: JSON.parse(JSON.stringify(metrics.byCommand)),
      history: metrics.history.slice(),
    };
  },
});

export function initStudentStatusCommandBoundary() {
  if (typeof window === 'undefined') return StudentStatusCommandBoundary;
  window.StudentService = window.StudentService || StudentService;
  window.StudentStatusCommandBoundary = StudentStatusCommandBoundary;
  window.getStudentStatusCommandMetrics = () => StudentStatusCommandBoundary.getMetrics();
  return StudentStatusCommandBoundary;
}
