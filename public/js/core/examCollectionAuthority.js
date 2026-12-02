import { examPeriodLabel } from './examPeriod.js?v=a9r18-exam-legacy-scope-r12-20261202';

export const AUTOMATIC_EXAM_SCHEMA = 'automatic-quarter-v1';
export const EXAM_COLLECTION_SCHEMA = 'guarded-receipt-v1';
const digestFormat = /^[a-f0-9]{64}$/u;

export function activeExamCoverage(authority, period) {
    const coverage = authority?.periods?.[period];
    if (authority?.phase !== 'active' || authority.schema !== EXAM_COLLECTION_SCHEMA
        || typeof authority.revision !== 'string' || !authority.revision
        || coverage?.unresolved !== 0 || !digestFormat.test(coverage.historyDigest || '')) return null;
    return { phase: 'active', revision: authority.revision, historyDigest: coverage.historyDigest };
}

export function automaticExamCoverage(record) {
    if (record?.schema !== AUTOMATIC_EXAM_SCHEMA || !digestFormat.test(record.historyDigest || '')
        || !Array.isArray(record.blockedProfiles) || typeof record.incomplete !== 'boolean') return null;
    return { phase: 'active', revision: AUTOMATIC_EXAM_SCHEMA, historyDigest: record.historyDigest,
        blockedProfiles: record.blockedProfiles, incomplete: record.incomplete, legacyReview: record.legacyReview };
}

export function examLegacyReviewForProfile(coverage, profileId) {
    const review = coverage.legacyReview;
    const scoped = review?.byProfile && Object.hasOwn(review.byProfile, profileId)
        ? review.byProfile[profileId] : [];
    const candidates = Array.isArray(scoped) ? scoped : [];
    const previousHold = coverage.blockedProfiles?.includes(profileId);
    const unassigned = Array.isArray(review?.unassigned) ? review.unassigned : [];
    const count = review?.unassignedCount || 0;
    if (!previousHold && !candidates.length && !count) return null;
    return { digest: coverage.historyDigest, ids: [...new Set([...candidates, ...unassigned])],
        more: Math.max(0, count - unassigned.length) };
}

export function examCollectionStatus(club, period, autoRecord) {
    if (club.examEnabled === false) return { code: 'exam/feature-disabled', message: 'CLB đang tắt chức năng Thi đai.' };
    const coverage = automaticExamCoverage(autoRecord) || activeExamCoverage(club.examQuarterSealV1, period);
    if (coverage) return { code: 'exam/open', coverage };
    return { code: 'exam/auto-prepare', message: examPeriodLabel(period) + ' sẽ tự kiểm tra phiếu cũ khi thu lần đầu.' };
}
