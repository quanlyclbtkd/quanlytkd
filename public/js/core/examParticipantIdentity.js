export const EXAM_RECEIPT_PARTICIPANT_FIELDS = Object.freeze(['profileId', 'studentId', 'memberId', 'memberID']);
export const EXAM_PROFILE_ALIAS_FIELDS = Object.freeze([...EXAM_RECEIPT_PARTICIPANT_FIELDS, 'id', 'uid']);

export function examParticipantKey(value) {
    return typeof value === 'string' && value && value === value.trim()
        && value !== '.' && value !== '..' && !value.includes('/') ? value : '';
}

/** Build a club-local resolver from physical profile IDs and the observed profile fields. */
export function createExamParticipantResolver(profiles) {
    const physicalIds = new Set();
    const aliases = new Map();
    for (const { docId, fields } of profiles) {
        if (!examParticipantKey(docId)) continue;
        physicalIds.add(docId);
        for (const raw of [docId, ...EXAM_PROFILE_ALIAS_FIELDS.map(field => fields?.[field])]) {
            const key = examParticipantKey(raw);
            if (!key) continue;
            if (!aliases.has(key)) aliases.set(key, new Set());
            aliases.get(key).add(docId);
        }
    }

    return (receipt, components = [], { sealedHistorical = false } = {}) => {
        const references = [receipt, ...components].flatMap(item => EXAM_RECEIPT_PARTICIPANT_FIELDS
            .filter(field => item?.[field] != null && item[field] !== '')
            .map(field => ({ field, token: examParticipantKey(item[field]) })));
        const observedIds = new Set();
        const exactIds = new Set();
        const matches = references.map(reference => {
            const options = aliases.get(reference.token);
            if (reference.field === 'profileId' && physicalIds.has(reference.token)) exactIds.add(reference.token);
            if (options) for (const id of options) observedIds.add(id);
            return { ...reference, options };
        });
        const sorted = [...observedIds].sort();
        const unresolved = (status, reason) => ({ status, canonicalProfileId: null, source: null,
            candidates: sorted, warnings: [], reason });
        const resolved = (id, source, warnings = []) => ({ status: 'RESOLVED', canonicalProfileId: id,
            source, candidates: [id], warnings, reason: null });

        if (!references.length) return unresolved('AMBIGUOUS_PARTICIPANT', 'NO_PARTICIPANT_IDENTIFIER');
        if (references.some(reference => !reference.token)) return unresolved('UNSUPPORTED_IDENTITY', 'INVALID_PARTICIPANT_IDENTIFIER');
        if (exactIds.size > 1) return unresolved('AMBIGUOUS_PARTICIPANT', 'CONFLICTING_DOCUMENT_IDS');
        if (exactIds.size === 1) {
            const [id] = exactIds;
            // Only an exact ID present in the supplied corpus can resolve a shared alias.
            // A competing explicit profile reference, even an orphan, still needs review.
            if (matches.some(({ field, token, options }) => (field === 'profileId' && token !== id)
                || (options && !options.has(id)))) {
                return unresolved('AMBIGUOUS_PARTICIPANT', 'CONFLICTING_PARTICIPANT_EVIDENCE');
            }
            const warnings = [];
            if (matches.some(reference => !reference.options)) warnings.push('RETIRED_ALIAS');
            if (matches.some(reference => reference.field !== 'profileId' && reference.options?.size > 1)) warnings.push('SHARED_ALIAS');
            return resolved(id, 'profile-document-id', warnings);
        }
        if (!sorted.length) {
            // The verified read-only historical corpus can retain a recorded document ID
            // after that profile leaves the current directory. An alias alone cannot do so.
            const legacyId = receipt?.profileId;
            if (sealedHistorical && examParticipantKey(legacyId) && references.every(({ token }) => token === legacyId)) {
                return resolved(legacyId, 'verified-historical-document-id');
            }
            return unresolved('ORPHAN_PROFILE', 'PROFILE_DOCUMENT_UNAVAILABLE');
        }
        if (sorted.length !== 1 || matches.some(reference => reference.options?.size !== 1)) {
            return unresolved('AMBIGUOUS_PARTICIPANT', 'ALIAS_RECONCILIATION_REQUIRED');
        }
        return resolved(sorted[0], 'unique-observed-profile-alias');
    };
}
