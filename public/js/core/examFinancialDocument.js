import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamComponent, isExamPeriod, isTypedFinancialDocument, validDateMonth } from './examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from './examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
const ordinaryKinds = ['tuition', 'inventory', 'inventoryDebt', 'other'];
const examTypes = ['Lệ phí thi', 'Học phí + Lệ phí thi'];
const componentTypeKinds = new Map([
    ['Học phí', 'tuition'], ['Lệ phí thi', 'exam'], ['Thu khác', 'other'],
    ['Kho', 'inventory'], ['Thu nợ kho', 'inventoryDebt'], ['Nợ kho', 'inventoryDebt'],
]);
const defaultComponentTypes = { tuition: 'Học phí', exam: 'Lệ phí thi', inventory: 'Kho',
    inventoryDebt: 'Thu nợ kho', other: 'Thu khác' };
const forbidden = () => new Error('Giao dịch có thành phần tài chính chưa xác định.');
const money = amount => Number.isSafeInteger(amount) && amount > 0;
const nonNegativeMoney = amount => Number.isSafeInteger(amount) && amount >= 0;
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (value, key) => Object.hasOwn(value, key);
export const isZeroValueInventoryGift = row => (row?.amount === 0 || row?.amount === '0')
    && typeof row.type === 'string' && /^Tặng .+$/u.test(row.type) && !!examParticipantKey(row.relatedInvId);
const validTotal = data => money(data.amount) || (data.amount === 0 && isZeroValueInventoryGift(data));
const legacyMoney = value => typeof value === 'string' && /^\d+$/u.test(value.trim()) ? Number(value) : value;
const isMonth = value => typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/u.test(value);
const validPackageMonths = value => value == null || (Array.isArray(value)
    && Array.from(value).every(isMonth) && new Set(value).size === value.length);
const monthKey = value => isMonth(value) ? value : validDateMonth(value) || '';
const invalidMonth = value => value != null && value !== '' && !monthKey(value);
const componentType = value => typeof value === 'string' ? value.normalize('NFC').trim() : '';

export function hasExamAndOrdinaryCharges(row) {
    return row?.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA && !row.financialIntegrityR14
        && money(row.examAmount) && money(row.ordinaryAmountR14);
}

function receiptCalendarIssue(row) {
    if (invalidMonth(row.txMonth)) return 'INVALID_RECEIPT_TX_MONTH';
    if (invalidMonth(row.paymentMonth)) return 'INVALID_RECEIPT_PAYMENT_MONTH';
    if (invalidMonth(row.month)) return 'INVALID_RECEIPT_MONTH';
    if (row.date != null && row.date !== '' && !validDateMonth(row.date)) return 'INVALID_RECEIPT_DATE';
    return null;
}

/** Shared ledger month for historical and typed receipts. */
export function getFinancialBookingMonth(row) {
    if (!row || receiptCalendarIssue(row)) return '';
    return monthKey(row.txMonth) || monthKey(row.month) || validDateMonth(row.date) || '';
}

/** Validate the accounting meaning of a component independently of its wire format. */
export function validateFinancialComponentSemantics(component, { legacy = false, receipt } = {}) {
    if (!isMap(component) || typeof component.kind !== 'string' || !component.kind.trim()) return 'INVALID_COMPONENT';
    const { kind, type, month, txMonth, paymentMonth, packageMonths } = component;
    if (kind !== 'exam' && !ordinaryKinds.includes(kind)) return 'UNRECOGNIZED_COMPONENT_KIND';
    if (!money(legacy ? legacyMoney(component.amount) : component.amount)) return 'INVALID_COMPONENT_AMOUNT';
    if (type != null && typeof type !== 'string') return 'INVALID_COMPONENT_TYPE';
    const name = componentType(type);
    const expectedKind = componentTypeKinds.get(name);
    if ((expectedKind === 'exam' && kind !== 'exam') || name === examTypes[1]) return 'CONFLICTING_EXAM_COMPONENTS';
    // Inventory names can be arbitrary. Its own category may also be named “khác”.
    const customOtherInventory = kind === 'inventory' && expectedKind === 'other'
        && typeof component.category === 'string' && name === 'Thu ' + componentType(component.category);
    if (expectedKind && expectedKind !== kind && !customOtherInventory) return 'CONFLICTING_COMPONENT_TYPE';
    if (!validPackageMonths(packageMonths)) return 'INVALID_PACKAGE_MONTHS';
    if (invalidMonth(month) || invalidMonth(txMonth) || invalidMonth(paymentMonth)) {
        return 'INVALID_COMPONENT_MONTH';
    }
    if (kind === 'exam' && receipt && ((component.examPeriod && component.examPeriod !== receipt.examPeriod)
        || (component.profileId && component.profileId !== receipt.profileId))) return 'EXAM_AUTHORITY_MISMATCH';
    return null;
}

const legacyComponentIssue = code => code?.replace(/^(INVALID|UNRECOGNIZED|CONFLICTING)_/u, '$1_LEGACY_') || null;

/** Validate legacy accounting evidence before any reader splits or sums the receipt. */
export function legacyFinancialIssue(row) {
    if (!row || has(row, 'financialSchemaR14')) return null;
    const { type, components, paymentComponents, tuitionAmount, examAmount } = row;
    const total = legacyMoney(row.amount);
    if (typeof type !== 'string' || !type.trim()) return 'INVALID_LEGACY_FINANCIAL_TYPE';
    if (!money(total) && !isZeroValueInventoryGift(row)) return 'INVALID_LEGACY_AMOUNT';
    if (!validPackageMonths(row.packageMonths)) return 'INVALID_LEGACY_PACKAGE_MONTHS';
    const calendarIssue = legacyComponentIssue(receiptCalendarIssue(row));
    if (calendarIssue) return calendarIssue;
    if (paymentComponents != null && (!Array.isArray(paymentComponents) || paymentComponents.some(isExamComponent))) {
        return 'UNSUPPORTED_LEGACY_PAYMENT_COMPONENTS';
    }
    if (components != null && !Array.isArray(components)) return 'INVALID_LEGACY_COMPONENTS';
    if (components?.length && paymentComponents?.length) return 'CONFLICTING_LEGACY_COMPONENT_ARRAYS';
    const parts = components?.length ? components : paymentComponents;
    const exam = examAmount == null ? null : legacyMoney(examAmount);
    const tuition = tuitionAmount == null ? null : legacyMoney(tuitionAmount);
    if ((exam !== null && (!nonNegativeMoney(exam) || exam > total))
        || (tuition !== null && (!nonNegativeMoney(tuition) || tuition > total))) return 'LEGACY_FINANCIAL_AMOUNT_MISMATCH';
    if (!parts?.length) {
        if (type === 'Học phí + Lệ phí thi') {
            return money(tuition) && money(exam) && tuition + exam === total ? null : 'LEGACY_FINANCIAL_AMOUNT_MISMATCH';
        }
        if (row.paymentKind === 'bundle' || ['Thu gộp', 'Thu nhập học'].includes(type)) return 'INCOMPLETE_LEGACY_COMPONENTS';
        if ((type === 'Lệ phí thi' && exam !== null && exam !== total && row.examPaidCancelled !== true)
            || (type !== 'Lệ phí thi' && exam > 0)
            || (type === 'Học phí' && tuition !== null && tuition !== total)) return 'LEGACY_FINANCIAL_AMOUNT_MISMATCH';
        return null;
    }

    let sum = 0;
    let examPart = 0;
    let tuitionParts = 0;
    for (const component of parts) {
        const issue = legacyComponentIssue(validateFinancialComponentSemantics(component, { legacy: true }));
        if (issue) return issue;
        const amount = legacyMoney(component.amount);
        if (component.kind === 'exam') {
            if (examPart) return 'CONFLICTING_LEGACY_EXAM_COMPONENTS';
            examPart = amount;
        }
        if (component.kind === 'tuition') tuitionParts += amount;
        sum += amount;
    }
    if (!Number.isSafeInteger(sum) || sum !== total || (exam !== null && exam !== examPart)
        || (tuition !== null && tuition !== tuitionParts) || (type === 'Lệ phí thi' && examPart !== total)
        || (type === 'Học phí + Lệ phí thi' && (!examPart || !tuitionParts))) return 'LEGACY_FINANCIAL_AMOUNT_MISMATCH';
    return null;
}

export function encodeFinancialDocument(input) {
    if (Object.hasOwn(input, 'examCancellationR15')) throw forbidden();
    const { components, paymentComponents, financialSchemaR14, paymentPartsR14, examDisplayR14,
        financialIntegrityR14, ordinaryAmountR14, ...data } = input;
    if (paymentComponents !== undefined || (financialSchemaR14 !== undefined && financialSchemaR14 !== EXAM_FINANCIAL_DOCUMENT_SCHEMA)
        || paymentPartsR14 !== undefined || examDisplayR14 !== undefined || financialIntegrityR14 !== undefined) throw forbidden();
    const exam = data.examAmount ?? 0;
    const ordinary = data.amount - exam;
    if (!validTotal(data) || !nonNegativeMoney(exam) || !nonNegativeMoney(ordinary)
        || (ordinaryAmountR14 !== undefined && ordinaryAmountR14 !== ordinary)) throw forbidden();
    const encoded = { ...data, examAmount: exam, ordinaryAmountR14: ordinary, financialSchemaR14: EXAM_FINANCIAL_DOCUMENT_SCHEMA };
    if (components === undefined) {
        // The original Tuition form writes two scalar charges without a bundle array.
        if (data.type === 'Học phí + Lệ phí thi' && exam > 0 && ordinary > 0 && data.tuitionAmount === ordinary) {
            encoded.paymentPartsR14 = { tuition: [{ index: 0, amount: ordinary, type: 'Học phí', details: {
                packageMonths: data.packageMonths || [], month: data.paymentMonth || data.txMonth || data.month || '',
            } }] };
        }
        if (decodeFinancialDocument(encoded).financialIntegrityR14) throw forbidden();
        return encoded;
    }
    if (!Array.isArray(components) || !components.length) throw forbidden();

    const groups = Object.fromEntries(ordinaryKinds.map(kind => [kind, []]));
    let total = 0;
    for (const [index, item] of components.entries()) {
        if (validateFinancialComponentSemantics(item, { receipt: data })) throw forbidden();
        total += item.amount;
        const { kind, type, amount, ...details } = item;
        if (kind === 'exam') {
            if (encoded.examDisplayR14 || data.examAmount !== amount || !isExamPeriod(data.examPeriod)
                || !data.examWriteRevision) throw forbidden();
            encoded.examDisplayR14 = { index, details };
        } else {
            groups[kind].push({ index, amount, type: type ?? '', details });
        }
    }
    if (total !== data.amount || (exam > 0 && !encoded.examDisplayR14)) throw forbidden();
    encoded.paymentPartsR14 = groups;
    if (decodeFinancialDocument(encoded).financialIntegrityR14) throw forbidden();
    return encoded;
}

function integrityIssue(row, reason, physicalId) {
    const possibleExamPayment = !['Chi phí', 'Chi phí kỳ thi'].includes(row.type)
        && (has(row, 'financialSchemaR14') || examTypes.includes(row.type) || row.paymentKind === 'bundle'
            || ['Thu gộp', 'Thu nhập học'].includes(row.type) || row.examAmount > 0 || !!row.examPeriod
            || !!row.components || !!row.paymentComponents);
    return {
        id: physicalId || row.id || '', type: 'Phiếu cần đối chiếu', date: row.date, txMonth: row.txMonth,
        branch: row.branch, examPeriod: row.examPeriod, profileId: row.profileId,
        paymentMonth: row.paymentMonth, month: row.month,
        packageMonths: Array.isArray(row.packageMonths) ? row.packageMonths.filter(isMonth) : [],
        accountingMonths: Array.isArray(row.accountingMonths) ? row.accountingMonths.filter(isMonth) : [],
        financialIntegrityR14: { code: reason, originalType: row.type, recordedAmount: row.amount,
            recordedExamAmount: row.examAmount, recordedTuitionAmount: row.tuitionAmount, possibleExamPayment,
            recordedDate: row.date, recordedTxMonth: row.txMonth, recordedPaymentMonth: row.paymentMonth,
            recordedMonth: row.month, rawPackageMonths: row.packageMonths, rawAccountingMonths: row.accountingMonths,
            rawComponents: row.components ?? row.paymentComponents,
            rawPaymentComponents: row.paymentComponents, rawTypedParts: row.paymentPartsR14, rawExamDisplay: row.examDisplayR14 },
    };
}

export function decodeFinancialDocument(stored, physicalId) {
    if (!stored) return stored;
    const issue = code => integrityIssue(stored, code, physicalId);
    if (!has(stored, 'financialSchemaR14')) {
        const reason = legacyFinancialIssue(stored);
        if (reason) return issue(reason);
        if (stored.paymentComponents?.length) {
            const { paymentComponents, ...row } = stored;
            return { ...row, ...(physicalId ? { id: physicalId } : {}), components: paymentComponents };
        }
        return physicalId ? { ...stored, id: physicalId } : stored;
    }
    if (!isTypedFinancialDocument(stored)) return issue('UNSUPPORTED_FINANCIAL_SCHEMA');
    const { paymentPartsR14: groups, examDisplayR14: display, components, paymentComponents, ...row } = stored;
    const exam = row.examAmount ?? 0;
    const ordinary = row.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA ? row.ordinaryAmountR14 : row.amount - exam;
    if (typeof row.type !== 'string' || !row.type.trim()) return issue('INVALID_FINANCIAL_TYPE');
    if (has(stored, 'components') || has(stored, 'paymentComponents') || has(stored, 'financialIntegrityR14')) return issue('COMPETING_FINANCIAL_REPRESENTATION');
    if (!validTotal(row) || !nonNegativeMoney(exam) || !nonNegativeMoney(ordinary) || exam + ordinary !== row.amount) return issue('FINANCIAL_AMOUNT_MISMATCH');
    if (!validPackageMonths(row.packageMonths)) return issue('INVALID_PACKAGE_MONTHS');
    const calendarIssue = receiptCalendarIssue(row);
    if (calendarIssue) return issue(calendarIssue);
    if (exam > 0 ? !examParticipantKey(row.profileId) || !isExamPeriod(row.examPeriod)
        || typeof row.examWriteRevision !== 'string' || !row.examWriteRevision || row.examPaidCancelled === true
        || (row.type === 'Lệ phí thi' && ordinary !== 0) || ['Chi phí', 'Chi phí kỳ thi'].includes(row.type)
        : examTypes.includes(row.type) || display !== undefined) return issue('EXAM_AUTHORITY_MISMATCH');
    if (groups === undefined && exam === 0) {
        return row.paymentKind === 'bundle' || ['Thu gộp', 'Thu nhập học'].includes(row.type)
            ? issue('INCOMPLETE_FINANCIAL_PARTS') : row;
    }
    if (groups === undefined && ordinary > 0) return issue('INCOMPLETE_FINANCIAL_PARTS');
    if (groups !== undefined && (!isMap(groups) || Object.keys(groups).some(key => !ordinaryKinds.includes(key)))) return issue('INVALID_FINANCIAL_GROUPS');

    const ordered = new Map();
    let observedOrdinary = 0;
    let observedTuition = 0;
    for (const kind of ordinaryKinds) {
        const list = groups?.[kind];
        if (list === undefined) continue;
        if (!Array.isArray(list)) return issue('INVALID_FINANCIAL_GROUP');
        for (const entry of list) {
            if (!isMap(entry) || !isMap(entry.details) || !money(entry.amount)
                || (entry.type != null && typeof entry.type !== 'string')
                || ['kind', 'type', 'amount'].some(field => has(entry.details, field))) return issue('INVALID_FINANCIAL_PART');
            if (!nonNegativeMoney(entry.index) || ordered.has(entry.index)) return issue('INVALID_FINANCIAL_PART_ORDER');
            const component = { ...entry.details, kind, type: entry.type ?? '', amount: entry.amount };
            const problem = validateFinancialComponentSemantics(component);
            if (problem) return issue(problem === 'CONFLICTING_EXAM_COMPONENTS' ? 'INVALID_FINANCIAL_PART' : problem);
            observedOrdinary += entry.amount;
            if (kind === 'tuition') observedTuition += entry.amount;
            ordered.set(entry.index, component);
        }
    }
    if (observedOrdinary !== ordinary || !Number.isSafeInteger(observedOrdinary)) return issue('FINANCIAL_PART_TOTAL_MISMATCH');
    if ((row.tuitionAmount != null && row.tuitionAmount !== observedTuition)
        || (row.type === examTypes[1] && (!exam || !observedTuition))) return issue('FINANCIAL_PART_TOTAL_MISMATCH');
    const partCount = ordered.size + (exam > 0 ? 1 : 0);
    if (exam > 0) {
        if (display !== undefined && (!isMap(display) || !isMap(display.details) || !nonNegativeMoney(display.index))) return issue('INVALID_EXAM_DISPLAY');
        let examIndex = display?.index;
        if (examIndex === undefined) {
            for (let index = 0; index < partCount; index++) if (!ordered.has(index)) { examIndex = index; break; }
        }
        if (ordered.has(examIndex)) return issue('INVALID_FINANCIAL_PART_ORDER');
        const details = display?.details || {};
        if (['kind', 'type', 'amount'].some(field => has(details, field))) return issue('INVALID_EXAM_DISPLAY');
        const problem = validateFinancialComponentSemantics({ ...details, kind: 'exam', type: examTypes[0], amount: exam }, { receipt: row });
        if (problem) return issue(problem);
        ordered.set(examIndex, { ...display?.details, kind: 'exam', type: 'Lệ phí thi', amount: exam,
            examPeriod: row.examPeriod, examTitle: row.examTitle ?? '', examTargetBelt: row.examTargetBelt ?? '',
            currentBeltAtPayment: row.currentBeltAtPayment ?? '' });
    }
    const projected = [];
    for (let index = 0; index < partCount; index++) {
        if (!ordered.has(index)) return issue('INVALID_FINANCIAL_PART_ORDER');
        projected.push(ordered.get(index));
    }
    if (!projected.length) return issue('INCOMPLETE_FINANCIAL_PARTS');
    return { ...row, components: projected };
}

export function accountingComponents(tx) {
    if (!tx || tx.financialIntegrityR14) return [];
    const typed = has(tx, 'financialSchemaR14');
    if (typed && (has(tx, 'paymentPartsR14') || has(tx, 'examDisplayR14'))) {
        return accountingComponents(decodeFinancialDocument(tx, tx.id));
    }
    if (typed ? !isTypedFinancialDocument(tx) || receiptCalendarIssue(tx) || !validPackageMonths(tx.packageMonths)
        : legacyFinancialIssue(tx)) return [];
    const cashMonth = getFinancialBookingMonth(tx);
    const tuitionMonth = monthKey(tx.paymentMonth) || cashMonth;
    const components = tx.components?.length ? tx.components : tx.paymentComponents;
    if (Array.isArray(components) && components.length) {
        if (typed && components.some(component => validateFinancialComponentSemantics(component, { receipt: tx }))) return [];
        return components.map(function(c) {
            const inheritedMonth = c.kind === 'tuition'
                ? monthKey(c.paymentMonth) || monthKey(tx.paymentMonth) || monthKey(c.txMonth) || cashMonth
                : monthKey(c.txMonth) || cashMonth;
            return {
                sourceTxId: tx.id || tx.txId || '',
                studentName: tx.studentName || tx.description || '',
                kind: c.kind,
                type: c.type || defaultComponentTypes[c.kind],
                amount: legacyMoney(c.amount),
                packageMonths: c.packageMonths || [],
                month: monthKey(c.month) || inheritedMonth,
                txMonth: tx.txMonth,
                date: tx.date,
                branch: tx.branch,
                category: c.category || '',
                size: c.size || '',
                examTitle: c.examTitle || tx.examTitle || '',
                examTargetBelt: c.examTargetBelt || tx.examTargetBelt || ''
            };
        });
    }
    const type = tx.type || '';
    if (type === 'Học phí') return [{ kind:'tuition', type:'Học phí', amount:Number(tx.amount||0), packageMonths:tx.packageMonths||[], month:tuitionMonth, date:tx.date, branch:tx.branch, studentName:tx.description }];
    if (type === 'Lệ phí thi') return [{ kind:'exam', type:'Lệ phí thi', amount:Number(tx.amount||0), month:cashMonth, date:tx.date, branch:tx.branch, studentName:tx.studentName||tx.description, examTitle:tx.examTitle, examTargetBelt:tx.examTargetBelt }];
    if (type === 'Học phí + Lệ phí thi') {
        const arr = [];
        if (Number(tx.tuitionAmount||0) > 0) arr.push({ kind:'tuition', type:'Học phí', amount:Number(tx.tuitionAmount||0), packageMonths:tx.packageMonths||[], month:tuitionMonth, date:tx.date, branch:tx.branch, studentName:tx.description });
        if (Number(tx.examAmount||0) > 0) arr.push({ kind:'exam', type:'Lệ phí thi', amount:Number(tx.examAmount||0), month:cashMonth, date:tx.date, branch:tx.branch, studentName:tx.description, examTitle:tx.examTitle, examTargetBelt:tx.examTargetBelt });
        return arr;
    }
    return [{ kind:'other', type:type, amount:Number(tx.amount||0), month:cashMonth, date:tx.date, branch:tx.branch, studentName:tx.description }];
}


const DASHBOARD_DISPLAY_IDENTITY_ISSUES = new Set([
    'EXAM_AUTHORITY_MISMATCH',
    'CANONICAL_EXAM_PROFILE_UNAVAILABLE',
    'EXAM_EVENT_RECONCILIATION_REQUIRED',
    'PARTICIPANT_RECONCILIATION_REQUIRED',
]);

function dashboardDisplayMonthHints(row, integrity = row?.financialIntegrityR14) {
    const values = [
        ...(Array.isArray(row?.accountingMonths) ? row.accountingMonths : []),
        ...(Array.isArray(row?.packageMonths) ? row.packageMonths : []),
        integrity?.recordedPaymentMonth, integrity?.recordedTxMonth, integrity?.recordedMonth,
        row?.paymentMonth, row?.txMonth, row?.month,
        validDateMonth(integrity?.recordedDate), validDateMonth(row?.date),
    ];
    return [...new Set(values.map(monthKey).filter(Boolean))].sort();
}

function dashboardDisplayIntegrityComponents(row) {
    const integrity = row?.financialIntegrityR14;
    if (!integrity || !DASHBOARD_DISPLAY_IDENTITY_ISSUES.has(String(integrity.code || ''))) return null;
    const total = Number(integrity.recordedAmount);
    const branch = typeof row.branch === 'string' ? row.branch.trim() : '';
    const type = componentType(integrity.originalType);
    if (!money(total) || !branch || !type) return null;
    if (invalidMonth(integrity.recordedTxMonth) || invalidMonth(integrity.recordedPaymentMonth)
        || invalidMonth(integrity.recordedMonth) || (integrity.recordedDate && !validDateMonth(integrity.recordedDate))
        || !validPackageMonths(integrity.rawPackageMonths) || !validPackageMonths(integrity.rawAccountingMonths)) return null;

    const parts = [];
    if (Array.isArray(integrity.rawComponents) && integrity.rawComponents.length) {
        for (const raw of integrity.rawComponents) {
            if (!isMap(raw)) return null;
            const component = { ...raw, amount: legacyMoney(raw.amount) };
            if (validateFinancialComponentSemantics(component, { legacy: true })) return null;
            parts.push(component);
        }
    } else if (isMap(integrity.rawTypedParts)) {
        const ordered = new Map();
        for (const kind of ordinaryKinds) {
            const entries = integrity.rawTypedParts[kind];
            if (entries == null) continue;
            if (!Array.isArray(entries)) return null;
            for (const entry of entries) {
                if (!isMap(entry) || !isMap(entry.details) || !nonNegativeMoney(entry.index) || !money(entry.amount)
                    || ordered.has(entry.index)) return null;
                const component = { ...entry.details, kind, type: entry.type ?? '', amount: entry.amount };
                if (validateFinancialComponentSemantics(component)) return null;
                ordered.set(entry.index, component);
            }
        }
        const examAmount = Number(integrity.recordedExamAmount || 0);
        if (examAmount > 0) {
            const display = integrity.rawExamDisplay;
            if (display != null && (!isMap(display) || !isMap(display.details) || !nonNegativeMoney(display.index))) return null;
            let index = display?.index;
            if (index == null) {
                index = 0;
                while (ordered.has(index)) index++;
            }
            if (ordered.has(index)) return null;
            const component = { ...(display?.details || {}), kind:'exam', type:'Lệ phí thi', amount:examAmount,
                examPeriod:row.examPeriod || '' };
            if (validateFinancialComponentSemantics(component)) return null;
            ordered.set(index, component);
        }
        for (let index = 0; index < ordered.size; index++) {
            if (!ordered.has(index)) return null;
            parts.push(ordered.get(index));
        }
    } else {
        const kind = componentTypeKinds.get(type)
            || (type === 'Chi phí' || type === 'Chi phí kỳ thi' || type.startsWith('Chi ') ? 'other' : null);
        if (!kind) return null;
        parts.push({ kind, type, amount: total });
    }
    if (!parts.length || parts.reduce((sum, part) => sum + Number(part.amount || 0), 0) !== total) return null;

    const sanitized = {
        id: row.id || '', type, amount: total, branch,
        date: integrity.recordedDate ?? row.date,
        txMonth: integrity.recordedTxMonth ?? row.txMonth,
        paymentMonth: integrity.recordedPaymentMonth ?? row.paymentMonth,
        month: integrity.recordedMonth ?? row.month,
        packageMonths: Array.isArray(integrity.rawPackageMonths) ? [...integrity.rawPackageMonths] : [],
        accountingMonths: Array.isArray(integrity.rawAccountingMonths) ? [...integrity.rawAccountingMonths] : [],
        components: parts.map(part => ({ ...part })),
    };
    const projected = accountingComponents(sanitized);
    const receiptMonths = getFinancialReceiptMonths(sanitized, projected);
    if (!projected.length || !receiptMonths?.length) return null;
    if (sanitized.accountingMonths.length) {
        const expected = [...new Set(sanitized.accountingMonths.map(monthKey).filter(Boolean))].sort();
        if (expected.length !== receiptMonths.length || expected.some((month, index) => month !== receiptMonths[index])) return null;
    }
    return { row:sanitized, components:projected, months:receiptMonths };
}

/**
 * Dashboard-only read projection. This never repairs a receipt or authorizes a write.
 * Quarantined rows are accepted only for identity-only Exam issues whose amount,
 * accounting months, component allocation and branch remain exactly provable.
 */
export function getDashboardDisplayAccountingProjection(tx) {
    const issueCode = String(tx?.financialIntegrityR14?.code || '');
    const hintedMonths = dashboardDisplayMonthHints(tx);
    if (!tx) return { displaySafe:false, reason:'missing-row', issueCode, affectedMonths:hintedMonths,
        amountResolved:false, branchResolved:false, allocationResolved:false };
    if (!tx.financialIntegrityR14) {
        const components = accountingComponents(tx);
        const months = getFinancialReceiptMonths(tx, components) || [];
        const branchResolved = !!String(tx.branch || '').trim();
        const displaySafe = components.length > 0 && months.length > 0 && branchResolved;
        return { displaySafe, reason:displaySafe ? 'canonical-accounting' : 'canonical-accounting-unresolved', issueCode:'',
            affectedMonths:months.length ? months : hintedMonths, row:displaySafe ? tx : null, components,
            amountResolved:components.length > 0, branchResolved, allocationResolved:months.length > 0 };
    }
    const recovered = dashboardDisplayIntegrityComponents(tx);
    if (!recovered) return { displaySafe:false,
        reason:DASHBOARD_DISPLAY_IDENTITY_ISSUES.has(issueCode) ? 'identity-issue-accounting-unresolved' : 'financial-integrity-unsafe',
        issueCode, affectedMonths:hintedMonths, row:null, components:[], amountResolved:false,
        branchResolved:!!String(tx.branch || '').trim(), allocationResolved:false };
    return { displaySafe:true, reason:'identity-only-display-recovery', issueCode,
        affectedMonths:recovered.months, row:recovered.row, components:recovered.components,
        amountResolved:true, branchResolved:true, allocationResolved:true };
}

/** Months evidenced by the actual receipt, independent of cached lookup fields. */
export function getFinancialReceiptMonths(row, parts = accountingComponents(row)) {
    const booking = getFinancialBookingMonth(row);
    if (!booking || !parts.length) return null;
    const months = new Set([booking]);
    for (const part of parts) {
        if (part.kind === 'tuition' && part.packageMonths?.length) {
            for (const month of part.packageMonths) months.add(month);
        } else if (isMonth(part.month) && part.month.length === 7) {
            months.add(part.month);
        } else {
            return null;
        }
    }
    return [...months].sort();
}

/** Allocate an accounting component in one month; the Exam quarter remains a separate scope. */
export function getFinancialComponentAmountForMonth(component, selectedMonth) {
    const month = monthKey(selectedMonth);
    if (!component || !month) return 0;
    const amount = legacyMoney(component.amount);
    if (!money(amount)) return 0;
    const packageMonths = component.packageMonths;
    if (invalidMonth(component.month)) return 0;
    if (component.kind === 'tuition' && Array.isArray(packageMonths) && packageMonths.length) {
        return packageMonths.includes(month) ? amount / packageMonths.length : 0;
    }
    const target = monthKey(component.month) || monthKey(component.txMonth) || monthKey(component.date);
    return target === month ? amount : 0;
}

/** Partial updates bypass the converter. Keep standalone ordinary scalars in sync. */
export function ordinaryFinancialAmountPatch(patch, original) {
    if (original?.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA && original.examAmount === 0
        && !original.components?.length && Object.hasOwn(patch, 'amount')) {
        return { ...patch, ordinaryAmountR14: patch.amount };
    }
    return patch;
}

/** Scope the SDK converter to the existing club transactions collection and documents. */
export function financialTransactionReferences(sdk) {
    const converter = {
        toFirestore(input, options) {
            if (options?.merge === true || options?.mergeFields) throw forbidden();
            return encodeFinancialDocument(input);
        },
        fromFirestore: (snapshot, options) => decodeFinancialDocument(snapshot.data(options), snapshot.id),
    };
    function bind(ref) {
        const segments = ref.path.split('/');
        return (segments.length === 3 || segments.length === 4) && segments[0] === 'clubs' && segments[2] === 'transactions'
            ? ref.withConverter(converter) : ref;
    }
    return {
        collection: (...args) => bind(sdk.collection(...args)),
        doc: (...args) => bind(sdk.doc(...args)),
    };
}
