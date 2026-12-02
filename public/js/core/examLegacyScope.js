import { isExamComponent } from './examPeriod.js?v=a9r18-exam-legacy-scope-r12-20261202';
import { captureProfile } from './examHistoryInventory.js?v=a9r18-exam-legacy-scope-r12-20261202';

const identifiers = ['profileId', 'studentId', 'memberId', 'memberID'];
const names = ['studentName', 'profileName', 'displayName', 'fullName', 'memberName', 'studentFullName', 'name'];
const typeEvidence = new Set(['Lệ phí thi', 'Học phí + Lệ phí thi', 'Chi phí kỳ thi']);
const sampleSize = 6;
const token = value => typeof value === 'string' && value.trim().length > 0 && !value.includes('/')
    && !['.', '..'].includes(value.trim()) ? value.trim() : '';
const nameKey = value => typeof value === 'string' ? value.trim().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLocaleLowerCase('vi').replace(/\s+/gu, ' ') : '';
const partsOf = data => [...(Array.isArray(data.components) ? data.components : []),
    ...(Array.isArray(data.paymentComponents) ? data.paymentComponents : [])].filter(isExamComponent);

export function hasLegacyExamEvidence(data) {
    const amount = data.examAmount;
    return typeEvidence.has(data.type) || partsOf(data).length > 0
        || (amount != null && amount !== '' && amount !== 0 && amount !== '0')
        || !!(data.examTitle || data.examEventId || data.examTargetBelt || data.examPeriod);
}

export function captureLegacyProfile(snap) {
    const data = snap.data();
    return { ...captureProfile(snap), names: names.map(key => nameKey(data[key])).filter(Boolean) };
}

function receiptNames(row) {
    const partNames = [row, ...partsOf(row)].flatMap(part => names.map(key => part[key]));
    const description = typeof row.description === 'string' ? row.description.trim() : '';
    const namedBeforeExam = /^(.+?)\s*(?:\(|[–—|]|\s-\s)\s*(?:thi|lệ phí thi)\s/iu.exec(description);
    const namedAfterExam = /^(?:thu\s+)?lệ phí thi(?:\s+thăng đai|\s+lên đai)?\s+(?:cho|của)\s+(.+)$/iu.exec(description);
    return [...new Set([...partNames, namedBeforeExam?.[1], namedAfterExam?.[1]].map(nameKey).filter(Boolean))];
}

export function legacyScopeLookup(profiles) {
    const byId = new Map(), byName = new Map();
    const add = (map, key, id) => {
        if (!key) return;
        if (!map.has(key)) map.set(key, new Set());
        map.get(key).add(id);
    };
    for (const profile of profiles) {
        for (const value of [profile.docId, ...Object.values(profile.fields)]) add(byId, token(value), profile.docId);
        for (const key of profile.names) add(byName, key, profile.docId);
    }
    return (data, classified) => {
        // A confirmed document ID outranks spelling/name collisions. Names only limit review.
        if (classified.profileDocId) return { candidates: [classified.profileDocId], missingReference: false };
        const references = [data, ...partsOf(data)].flatMap(part => identifiers.map(key => token(part[key]))).filter(Boolean);
        const candidates = new Set();
        for (const value of references) for (const id of byId.get(value) || []) candidates.add(id);
        for (const value of receiptNames(data)) for (const id of byName.get(value) || []) candidates.add(id);
        return { candidates: [...candidates].sort(), missingReference: references.length > 0 && candidates.size === 0 };
    };
}

export function scopedLegacyReview(inventory, rawById, profiles, period) {
    const locate = legacyScopeLookup(profiles);
    const paid = new Map(), normalize = [], affected = new Map(), unknown = [];
    let orphanCount = 0, incomplete = false;
    for (const row of inventory.rows) {
        if (['NON_EXAM', 'CANCELLED'].includes(row.status) || (row.period && row.period !== period)) continue;
        const valid = row.status === 'RESOLVED' || row.status === 'DUPLICATE_PAYMENT';
        if (valid) {
            normalize.push(row.docId);
            if (row.kind === 'PAYMENT') {
                const previous = paid.get(row.profileDocId) || [];
                previous.push({ receiptId: row.docId, amount: row.examAmount });
                paid.set(row.profileDocId, previous);
            }
            continue;
        }
        incomplete = true;
        if (row.kind === 'EXPENSE') continue;
        // An independently verified period and fee may be reported even if the profile is archived.
        if (row.period === period && row.examAmount > 0) normalize.push(row.docId);
        const scope = locate(rawById.get(row.docId), row);
        if (scope.missingReference) {
            orphanCount++;
            continue;
        }
        if (!scope.candidates.length) {
            unknown.push(row.docId);
            continue;
        }
        for (const id of scope.candidates) {
            const refs = affected.get(id) || [];
            refs.push(row.docId);
            affected.set(id, refs);
        }
    }
    const diagnostics = { unassigned: unknown.slice(0, sampleSize), unassignedCount: unknown.length,
        byProfile: Object.fromEntries([...affected].map(([id, refs]) => [id, refs.slice(0, sampleSize)])), orphanCount };
    return { paid, normalize, diagnostics, incomplete };
}
