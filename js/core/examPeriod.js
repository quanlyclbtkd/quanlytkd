// The migration resolver reads calendar strings directly. Host timezone is irrelevant.
const romanQuarter = Object.freeze({ i: 1, ii: 2, iii: 3, iv: 4 });
export const EXAM_FINANCIAL_DOCUMENT_SCHEMA = 'typed-payment-parts-v2';

export function isTypedFinancialDocument(row) {
    return [EXAM_FINANCIAL_DOCUMENT_SCHEMA, 'typed-payment-parts-v1'].includes(row?.financialSchemaR14);
}
const endDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = n => String(n).padStart(2, '0');
const unknown = reason => ({ status: 'UNKNOWN', periodKey: null, reason });
const yearOK = year => year > 0 && year <= 9999;
function monthEnd(year, month) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return month === 2 && leap ? 29 : endDays[month - 1];
}
function resolved(year, quarter, source) {
    const prefix = String(year).padStart(4, '0');
    const first = quarter * 3 - 2, last = quarter * 3;
    const startMonth = prefix + '-' + pad(first), endMonth = prefix + '-' + pad(last);
    return { status: 'RESOLVED', periodKey: prefix + '-Q' + quarter, year, quarter, startMonth, endMonth,
        startDate: startMonth + '-01', endDate: endMonth + '-' + pad(monthEnd(year, last)), source };
}
export function quarterFromMonth(value) {
    const match = typeof value === 'string' && value.length === 7 && /^(\d{4})-(0[1-9]|1[0-2])$/u.exec(value);
    return match && yearOK(+match[1])
        ? resolved(+match[1], Math.ceil(+match[2] / 3), 'SELECTED_MONTH') : unknown('INVALID_MONTH');
}
export function validDateMonth(value) {
    const match = typeof value === 'string' && value.length === 10
        && /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u.exec(value);
    if (!match || !yearOK(+match[1]) || +match[3] > monthEnd(+match[1], +match[2])) return null;
    return value.slice(0, 7);
}
export function isExamPeriod(value) {
    return typeof value === 'string' && value.length === 7 && /^(?!0000)\d{4}-Q[1-4]$/u.test(value);
}
const normalize = value => typeof value === 'string'
    ? value.normalize('NFC').trim().toLocaleLowerCase('vi').replace(/\s+/gu, ' ') : '';
const quarterTitlePrefix = /^(?:(?:kỳ )?(?:thi(?: đai| lên đai| thăng đai| thăng cấp(?: đai)?)?|lệ phí thi(?: đai| lên đai| thăng đai| thăng cấp(?: đai)?)?) )?quý(?= |[1-4/]|$) */u;
function titlePeriod(value) {
    const normalized = normalize(value);
    if (!quarterTitlePrefix.test(normalized)) return null;
    const match = /^([1-4]|iv|i{1,3})(?: *[/-] *| năm | )(\d{4})$/u.exec(normalized.replace(quarterTitlePrefix, ''));
    return match && yearOK(+match[2])
        ? resolved(+match[2], romanQuarter[match[1]] ?? +match[1], 'EXAM_TITLE') : null;
}
function metadataPeriod(value) {
    if (isExamPeriod(value)) return resolved(+value.slice(0, 4), +value.at(-1), 'NORMALIZED_FIELD');
    return titlePeriod(value);
}
export function isExamComponent(component) {
    return component?.kind === 'exam' || component?.type === 'Lệ phí thi';
}
function writerMonth(row, kind) {
    const month = validDateMonth(row.date);
    if (!month || month !== row.txMonth || !Number.isSafeInteger(row.timestamp) || row.timestamp <= 0) return null;
    if (kind === 'EXPENSE' && row.type === 'Chi phí kỳ thi' && row.branch === 'Chung') {
        return { month, source: 'EXAM_EXPENSE_MONTH_WRITER' };
    }
    // QuickCollect sets the reference month and synthesizes its date from that same month.
    const quickTitle = row.examTargetBelt && 'Thi lên ' + row.examTargetBelt;
    if (kind === 'PAYMENT' && row.type === 'Lệ phí thi' && !row.components?.length && quickTitle
        && row.examTitle === quickTitle && row.currentBeltAtPayment && row.profileId && row.studentName
        && row.studentName === row.profileName && row.description === row.studentName + ' (' + quickTitle + ')') {
        return { month, source: 'QUICK_COLLECT_MONTH_WRITER' };
    }
    return null;
}
export function resolveExamPeriod(row, kind, independentlySealedPeriod = '') {
    if (kind === 'PAYMENT' && isTypedFinancialDocument(row)) {
        return isExamPeriod(row.examPeriod) && row.examWriteRevision
            ? metadataPeriod(row.examPeriod) : unknown('CURRENT_EXAM_PERIOD_REQUIRED');
    }
    const components = Array.isArray(row.components) ? row.components.filter(isExamComponent) : [];
    const titles = [row.examTitle, ...components.flatMap(c => [c.examTitle, c.label])];
    if (kind === 'EXPENSE') titles.push(row.description);
    const explicit = titles.map(titlePeriod).filter(Boolean);
    if (titles.some(x => quarterTitlePrefix.test(normalize(x)) && !titlePeriod(x))) {
        return unknown('MALFORMED_EXAM_TITLE');
    }
    const supplied = [row, ...components].filter(c => c.examPeriod != null && c.examPeriod !== '').map(c => metadataPeriod(c.examPeriod));
    if (supplied.some(p => !p)) return unknown('INVALID_PERIOD_FIELD');
    if (new Set([...explicit, ...supplied].map(p => p.periodKey)).size > 1) {
        return unknown('CONFLICTING_PERIOD_EVIDENCE');
    }
    if (explicit.length) return explicit[0];
    // A field written before the fence requires independent corroboration.
    const writer = writerMonth(row, kind);
    if (writer) {
        const period = quarterFromMonth(writer.month);
        if (supplied.length && supplied[0].periodKey !== period.periodKey) return unknown('CONFLICTING_PERIOD_EVIDENCE');
        return { ...period, source: writer.source };
    }
    if (isExamPeriod(independentlySealedPeriod) && row.examPeriod === independentlySealedPeriod) {
        return resolved(+independentlySealedPeriod.slice(0, 4), +independentlySealedPeriod.at(-1), 'SEALED_PERIOD');
    }
    return unknown(supplied.length ? 'UNVERIFIED_PERIOD_FIELD' : 'EXAM_WRITER_PERIOD_UNRESOLVED');
}

/** Only used to find proven historical label variants, never to certify coverage. */
export function examPeriodSearchTerms(periodKey) {
    if (!isExamPeriod(periodKey)) return [];
    const year = periodKey.slice(0, 4);
    const number = +periodKey.at(-1);
    const roman = ['I', 'II', 'III', 'IV'][number - 1];
    const historical = [number, roman].flatMap(label => [
        `Thi quý ${label}/${year}`, `Thi quý ${label} / ${year}`,
        `Thi Quý ${label} / ${year}`, `Thi Quý ${label} ${year}`,
        `Quý ${label} / ${year}`, `Quý ${label} ${year}`,
    ]);
    return [...new Set([
        `Thi Quý ${number}/${year}`, `Thi Quý ${number} ${year}`,
        `Thi Quý  ${number} ${year}`, `Quý ${roman}/${year}`,
        `Thi Quý ${roman}/${year}`, `Quý ${number}/${year}`,
        ...historical,
        `Thi đai quý ${number}/${year}`, `Thi đai quý ${roman}/${year}`,
        `Thi lên đai quý ${number}/${year}`, `Thi lên đai quý ${roman}/${year}`,
        `Thi thăng đai quý ${number}/${year}`, `Thi thăng đai quý ${roman}/${year}`,
        `Lệ phí thi quý ${number}/${year}`, `Lệ phí thi quý ${roman}/${year}`,
        `Thi quý ${number} năm ${year}`, `Thi quý ${roman} năm ${year}`,
        `Thi Quý ${number}/${year}`.normalize('NFD'),
    ])];
}

export function examPeriodLabel(periodKey) {
    if (!isExamPeriod(periodKey)) return 'Chưa chọn quý';
    return `QUÝ ${['I', 'II', 'III', 'IV'][+periodKey.at(-1) - 1]}/${periodKey.slice(0, 4)}`;
}
