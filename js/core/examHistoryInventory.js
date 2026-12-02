import { isExamComponent, isExamPeriod, resolveExamPeriod } from './examPeriod.js?v=a9r18-exam-legacy-scope-r12-20261202';

const fee = 'Lệ phí thi', mixed = 'Học phí + Lệ phí thi', expense = 'Chi phí kỳ thi';
const bundleTypes = new Set([mixed, 'Thu gộp', 'Thu nhập học']);
const idFields = ['profileId', 'studentId', 'memberId', 'memberID'];
const keepTxFields = ['type', 'paymentKind', 'description', 'branch', 'date', 'timestamp', 'txMonth',
    'examPeriod', 'examPaidCancelled', 'examAmount', 'examTitle', 'currentBeltAtPayment', 'examTargetBelt',
    'amount', 'components', 'studentName', 'profileName', ...idFields];
const keepComponentFields = ['kind', 'type', 'amount', 'examTitle', 'examPeriod', 'label', ...idFields];
const own = (object, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
const idValue = value => typeof value === 'string' && value === value.trim() && value.length
    && value !== '.' && value !== '..' && !value.includes('/') ? value : null;

export function encodeFirestore(value, sdk) {
    if (value === null) return ['null'];
    switch (typeof value) {
        case 'string': return ['string', value];
        case 'number': return ['number', Object.is(value, -0) ? '-0' : String(value)];
        case 'boolean': return ['boolean', value];
        case 'object': break;
        default: throw new Error('Unexpected value in Firestore server snapshot');
    }
    if (value instanceof sdk.Timestamp) return ['timestamp', value.seconds, value.nanoseconds];
    if (value instanceof sdk.GeoPoint) return ['geo', value.latitude, value.longitude];
    if (value instanceof sdk.Bytes) return ['bytes', value.toBase64()];
    if (value instanceof sdk.DocumentReference) return ['reference', value.firestore.app.options.projectId, value.path];
    if (Array.isArray(value)) return ['array', value.map(item => encodeFirestore(item, sdk))];
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
        throw new Error('Unsupported Firestore value');
    }
    return ['map', Object.keys(value).sort().map(key => [key, encodeFirestore(value[key], sdk)])];
}
export function transactionInventoryFields(snap, strictHistory = false) {
    const data = snap.data();
    const fields = own(data, keepTxFields);
    if (strictHistory) {
        if (Object.hasOwn(data, 'examEventId')) fields.examEventId = data.examEventId;
        const alternate = data.paymentComponents;
        fields.legacyAlternateExam = Array.isArray(alternate) && alternate.some(isExamComponent);
    }
    if (Array.isArray(fields.components)) fields.components = fields.components.map(component => {
        return component && typeof component === 'object' && !Array.isArray(component)
            ? own(component, strictHistory ? [...keepComponentFields,'examEventId'] : keepComponentFields) : null;
    });
    return fields;
}
export function captureProfile(snap) {
    return { docId: snap.id, fields: own(snap.data(), [...idFields, 'id', 'uid']) };
}

function profileIndex(profiles) {
    const claims = new Map();
    for (const { docId, fields } of profiles) {
        for (const token of new Set([docId, ...Object.values(fields).map(idValue).filter(Boolean)])) {
            if (!claims.has(token)) claims.set(token, new Set());
            claims.get(token).add(docId);
        }
    }
    return claims;
}
function identity(row, examComponents, index, exactProfiles) {
    const values = [row, ...examComponents].flatMap(part => idFields.map(key => part[key])).filter(x => x != null && x !== '');
    if (!values.length || values.some(x => !idValue(x))) return { status: 'AMBIGUOUS_PARTICIPANT' };
    const matched = values.map(token => index.get(token));
    if (exactProfiles?.has(row.profileId) && matched.every(set => !set || set.has(row.profileId))) {
        return { profileDocId: row.profileId };
    }
    const ids = new Set(matched.flatMap(set => set ? [...set] : []));
    if (!ids.size) return { status: 'ORPHAN_PROFILE' };
    if (ids.size !== 1 || matched.some(set => !set || set.size !== 1)) return { status: 'AMBIGUOUS_PARTICIPANT' };
    return { profileDocId: [...ids][0] };
}
function vnd(value) {
    const amount = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
    return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}
function classify(entry, index, exactProfiles) {
    const { docId, fields: row } = entry;
    const common = { docId, type: typeof row.type === 'string' ? row.type : null };

    const components = Array.isArray(row.components) ? row.components : [];
    const exams = components.filter(isExamComponent);
    const bundle = bundleTypes.has(row.type) || row.paymentKind === 'bundle';
    const topAmount = vnd(row.examAmount);
    const cancelled = row.examPaidCancelled === true;
    const isExpense = row.type === expense;
    const relevant = row.type === fee || row.type === mixed || isExpense || cancelled || exams.length > 0
        || (topAmount != null && topAmount > 0) || Object.hasOwn(row, 'examPeriod')
        || (exactProfiles && !!(row.examTitle || row.examEventId || row.examTargetBelt || row.examAmount));
    const kind = isExpense ? 'EXPENSE' : 'PAYMENT';
    const period = resolveExamPeriod(row, kind);
    const owner = isExpense ? {} : identity(row, exams, index, exactProfiles);
    const detail = { ...common, kind, ...(owner.profileDocId ? owner : {}), period: period.periodKey,
        source: period.status === 'RESOLVED' ? period.source : null };
    const result = (status, reason) => ({ ...(exactProfiles ? detail : common), status, reason });
    if ((bundle || relevant) && Object.hasOwn(row, 'components')
        && (!Array.isArray(row.components) || components.some(c => c === null))) {
        return result('UNSUPPORTED_FORMAT', 'MALFORMED_COMPONENTS');
    }
    if (row.legacyAlternateExam) return result('UNSUPPORTED_FORMAT', 'ALTERNATE_LEGACY_EXAM_COMPONENT');
    if (row.examEventId || exams.some(component => component.examEventId)) {
        return result('UNSUPPORTED_FORMAT', 'EVENT_OBLIGATION_RECONCILIATION_REQUIRED');
    }
    if (!relevant) return result('NON_EXAM');
    if (exams.length > 1) return result('UNSUPPORTED_FORMAT', 'MULTIPLE_EXAM_COMPONENTS');
    const total = vnd(row.amount);
    const componentAmount = exams.length ? vnd(exams[0].amount) : null;
    const examAmount = isExpense || row.type === fee ? total : exams.length ? componentAmount : topAmount;
    if (!cancelled && (!examAmount || !total || examAmount > total
        || (exams.length && (!componentAmount || (topAmount != null && topAmount !== componentAmount)
            || (row.type === fee && total !== componentAmount)))
        || (Object.hasOwn(row, 'examAmount') && topAmount == null))) {
        return result('UNSUPPORTED_FORMAT', 'INCONSISTENT_EXAM_AMOUNT');
    }
    if (cancelled) return { ...detail, status: 'CANCELLED', reason: owner.status ?? period.reason, examAmount: 0 };
    if (owner.status) return { ...detail, status: owner.status, reason: owner.status,
        ...(exactProfiles ? { examAmount } : {}) };
    if (period.status !== 'RESOLVED') return { ...detail, status: 'AMBIGUOUS_PERIOD', reason: period.reason };
    return { ...detail, status: 'RESOLVED', examAmount };
}
export function buildInventoryBody(scope, profiles, transactions, { scopeLegacy = false } = {}) {
    const stock = profileIndex(profiles);
    const sorted = transactions.slice().sort((a, b) => a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0);
    if (new Set(sorted.map(row => row.docId)).size !== sorted.length) throw new Error('Duplicate physical transaction ID');
    const exactProfiles = scopeLegacy ? new Set(profiles.map(({ docId }) => docId)) : null;
    const rows = sorted.map(row => classify(row, stock, exactProfiles));
    const groups = new Map();
    for (const row of rows) {
        if (row.status !== 'RESOLVED' || row.kind !== 'PAYMENT') continue;
        const key = JSON.stringify([row.profileDocId, row.period]);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        for (const row of group) {
            row.status = 'DUPLICATE_PAYMENT';
            row.reason = 'POTENTIAL_COLLISION_REQUIRES_EVENT_RECONCILIATION';
            row.collisionIds = group.map(entry => entry.docId);
        }
    }
    const plan = [];
    for (const [i, row] of rows.entries()) {
        if (row.status !== 'RESOLVED' && (row.status !== 'CANCELLED' || row.reason || !row.period)) continue;
        const entry = sorted[i], has = Object.hasOwn(entry.fields, 'examPeriod');
        const previous = has ? { present: true, value: entry.fields.examPeriod } : { present: false };
        if (previous.value === row.period) continue;
        plan.push({ docId: entry.docId, expectedDigest: entry.fullDigest, invariantDigest: entry.invariantDigest,
            previous, examPeriod: row.period, source: row.source, status: row.status });
    }
    const counts = Object.create(null);
    for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
    return { scope, profiles: profiles.length, transactions: sorted.length, counts, rows, plan };
}

const terminal = entry => entry.status === 'NON_EXAM' || entry.status === 'RESOLVED'
    || (entry.status === 'CANCELLED' && !!entry.period && !entry.reason);

/** Create review records from stable IDs. An unresolved record without a quarter blocks every certified quarter. */
export function reviewInventoryQuarters(report, requestedPeriods) {
    const periods = [...new Set(requestedPeriods)].sort();
    if (!periods.length || !periods.every(isExamPeriod)) throw new Error('At least one exact period is required');
    const unresolved = report.rows.filter(entry => !terminal(entry));
    const decisions = Object.fromEntries(periods.map(period => {
        const issues = unresolved.filter(row => !row.period || row.period === period);
        const retained = report.rows.filter(row => row.period === period && terminal(row));
        const obligations = retained.filter(row => row.status === 'RESOLVED' && row.kind === 'PAYMENT')
            .map(row => ({ profileId: row.profileDocId, receiptId: row.docId, amount: row.examAmount }));
        return [period, { issues, obligations,
            verifiedReceiptIds: retained.map(row => row.docId).sort() }];
    }));
    return { unresolved, periods: decisions };
}
