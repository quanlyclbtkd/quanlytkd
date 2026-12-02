import { examPeriodLabel } from './examPeriod.js?v=a9r18-exam-activation-r10-20261202';

export const EXAM_COLLECTION_SCHEMA = 'guarded-receipt-v1';
const digestFormat = /^[a-f0-9]{64}$/u;

export function activeExamCoverage(authority, period) {
    const coverage = authority?.periods?.[period];
    if (authority?.phase !== 'active' || authority.schema !== EXAM_COLLECTION_SCHEMA
        || typeof authority.revision !== 'string' || !authority.revision
        || coverage?.unresolved !== 0 || !digestFormat.test(coverage.historyDigest || '')) return null;
    return { phase: 'active', revision: authority.revision, historyDigest: coverage.historyDigest };
}

export function examCollectionStatus(club, period) {
    const quarter = examPeriodLabel(period);
    if (club.examEnabled === false) return { code: 'exam/feature-disabled', message: 'CLB đang tắt chức năng Thi đai.' };
    const authority = club.examQuarterSealV1;
    if (authority?.phase === 'normalizing') {
        return { code: 'exam/review-in-progress', message: 'CLB đang thực hiện đối soát kỳ thi. Hãy kiểm tra lại sau khi hoàn tất.' };
    }
    const coverage = activeExamCoverage(authority, period);
    if (coverage) return { code: 'exam/open', coverage };
    if (authority?.periods?.[period]?.unresolved > 0) {
        return { code: 'exam/history-unresolved', message: quarter + ' còn phiếu cần xác minh. SuperAdmin xem chi tiết ở mục Mở thu lệ phí thi.' };
    }
    return { code: 'exam/quarter-not-open', message: quarter + ' chưa mở thu. SuperAdmin chọn CLB → Cấu hình → Mở thu lệ phí thi.' };
}
