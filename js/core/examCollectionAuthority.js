import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, examPeriodLabel } from './examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

export const AUTOMATIC_EXAM_SCHEMA = 'automatic-quarter-v1';
export const EXAM_COLLECTION_SCHEMA = 'guarded-receipt-v1';
export const TRUSTED_EXAM_CERTIFICATION_SCHEMA = 'trusted-exam-quarter-v2';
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
    if (coverage?.phase === 'review-required' || (coverage?.blockedProfiles && Object.hasOwn(coverage.blockedProfiles, profileId))) {
        return { digest: coverage.historyDigest, ids: [], reason: 'HISTORICAL_RECONCILIATION_REQUIRED' };
    }
    const byProfile = coverage?.legacyReview?.byProfile;
    const refs = byProfile && Object.hasOwn(byProfile, profileId) ? byProfile[profileId] : [];
    const ids = Array.isArray(refs) ? refs : [];
    if (!(Array.isArray(coverage?.blockedProfiles) && coverage.blockedProfiles.includes(profileId)) && !ids.length) return null;
    return { digest: coverage.historyDigest, ids };
}

export function examCollectionStatus(club, period, certificate) {
    if (club.examEnabled === false) return { code: 'exam/feature-disabled', message: 'CLB đang tắt chức năng Thi đai.' };
    const fence = club.examHistoryFenceR14;
    if (fence?.state === 'NORMALIZING') {
        const expired = fence.expiresAt?.toMillis?.() <= Date.now();
        return { code: 'exam/history-preparing', message: expired
            ? 'Phiên kiểm kê đã hết hạn. Quản trị hệ thống cần tiếp nhận hoặc tạm dừng đối soát.'
            : 'Đang kiểm kê lệ phí thi. Vui lòng chờ hoàn tất đối soát.' };
    }
    const identity = { schema: TRUSTED_EXAM_CERTIFICATION_SCHEMA, financialSchema: EXAM_FINANCIAL_DOCUMENT_SCHEMA, period };
    const certificateFields = Object.keys(identity).filter(key => certificate?.[key] !== identity[key]);
    if (typeof certificate?.revision !== 'string' || !certificate.revision.trim()) certificateFields.push('revision');
    const quarterRecord = certificateFields.length === 0;
    if (quarterRecord && certificate.phase === 'PREPARING') {
        return { code:'exam/history-preparing', message:'Quý đang trong phiên kiểm kê lệ phí thi.' };
    }
    if (quarterRecord && certificate.phase === 'PAUSED') {
        return { code:'exam/review-required', message:'Phiên đối soát lệ phí thi của quý đang tạm dừng.' };
    }
    if (typeof certificate?.historyDigest !== 'string' || !digestFormat.test(certificate.historyDigest)) {
        certificateFields.push('historyDigest');
    }
    if (!Number.isSafeInteger(certificate?.unresolved) || certificate.unresolved < 0) certificateFields.push('unresolved');
    const blockedProfiles = certificate?.blockedProfiles;
    if (!blockedProfiles || typeof blockedProfiles !== 'object'
        || ![null, Object.prototype].includes(Object.getPrototypeOf(blockedProfiles))) {
        certificateFields.push('blockedProfiles');
    }
    if (!certificateFields.length) {
        const phase = certificate.unresolved === 0 && certificate.phase === 'ACTIVE' ? 'active' : 'review-required';
        const coverage = { phase, revision: certificate.revision, historyDigest: certificate.historyDigest,
            blockedProfiles: certificate.blockedProfiles, incomplete: certificate.unresolved > 0 };
        return phase === 'active' ? { code: 'exam/open', coverage }
            : { code: 'exam/review-required', coverage, message: 'Quý còn phiếu lịch sử cần đối soát trước khi thu.' };
    }
    return { code: 'exam/coverage-required', message: examPeriodLabel(period) + ' chưa được xác nhận điều kiện thu.',
        certificateFields };
}
