import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
    accountingComponents, decodeFinancialDocument, getFinancialBookingMonth, getFinancialComponentAmountForMonth,
} from '../../js/core/examFinancialDocument.js';
import { FINANCIAL_MONTH_COVERAGE_SCHEMA, getFinancialReceiptMonths } from '../../js/firebase/paginatedQuery.js';
import { EXAM_CANCELLATION_FIELD, receiptExamCancellation } from '../../js/core/examCancellation.js';

const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const monthPattern = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/u;
const toMap = docs => {
    assert(Array.isArray(docs));
    const rows = new Map();
    for (const {id, data} of docs) {
        assert(typeof id === 'string' && id && !rows.has(id) && data && typeof data === 'object','Unique physical ID required');
        rows.set(id,{...decodeFinancialDocument(data,id),id});
    }
    return rows;
};
function projection(row, month) {
    const parts = accountingComponents(row);
    const allocation = parts.map(part=>[part.kind,getFinancialComponentAmountForMonth(part,month)]);
    const cash = getFinancialBookingMonth(row) === month ? Number(row.amount) : 0;
    return {
        id:row.id, branch:String(row.branch || '').trim() || 'UNRESOLVED_BRANCH', cash,
        expense:typeof row.type === 'string' && row.type.startsWith('Chi'),
        allocation, examPeriod: row.examPeriod || '',
        examCancelled: row.examPaidCancelled === true || Boolean(receiptExamCancellation(row)),
    };
}
function byBranch(rows) {
    const totals = new Map();
    for (const row of rows) {
        const item = totals.get(row.branch) || {branch:row.branch,receipts:0,bookedIncome:0,bookedExpense:0,
            tuition:0,examBeforeCancellation:0,examActive:0,inventory:0,other:0};
        item.receipts++;
        if (row.expense) item.bookedExpense += row.cash;
        else item.bookedIncome += row.cash;
        for (const [kind,value] of row.allocation) {
            if (row.expense) continue;
            if (kind === 'exam') {
                item.examBeforeCancellation += value;
                if (!row.examCancelled) item.examActive += value;
            } else if (kind === 'tuition') item.tuition += value;
            else if (kind === 'inventory' || kind === 'inventoryDebt') item.inventory += value;
            else item.other += value;
        }
        totals.set(row.branch,item);
    }
    return [...totals.values()].sort((a,b)=>a.branch.localeCompare(b.branch,'vi'));
}

/** Read-only reconciliation against an independently supplied complete manifest. */
export function evaluateCoverage({clubId, revision, months, records, source, indexedByMonth}) {
    assert(typeof clubId === 'string' && clubId && typeof revision === 'string' && revision.trim());
    assert(Array.isArray(months) && months.length && months.every(month=>monthPattern.test(month)));
    const all = toMap(records);
    const sourceIds = [...all.keys()].sort();
    assert.equal(source.expectedCount,sourceIds.length,'Incomplete independent source count');
    assert.equal(source.idDigest,sha(sourceIds),'Incomplete independent source ID manifest');

    const queue = [];
    const expectedByMonth = new Map([...new Set(months)].sort().map(month=>[month,[]]));
    for (const row of all.values()) {
        if (Object.hasOwn(row, EXAM_CANCELLATION_FIELD) && !receiptExamCancellation(row)) {
            queue.push({id:row.id, reason:'EXAM_CANCELLATION_REQUIRES_REVIEW'});
            continue;
        }
        const semanticMonths = getFinancialReceiptMonths(row);
        if (!semanticMonths) {
            queue.push({id:row.id,reason:'RECEIPT_SCOPE_REQUIRES_REVIEW'});
            continue;
        }
        for (const month of semanticMonths) expectedByMonth.get(month)?.push(row.id);
    }

    const entries = {};
    const checks = {};
    for (const [month,ids] of expectedByMonth) {
        ids.sort();
        const indexedRows = toMap(indexedByMonth[month]);
        const indexIds = [...indexedRows.keys()].sort();
        const expected = new Set(ids);
        const missing = ids.filter(id=>!indexedRows.has(id) || !all.get(id).accountingMonths?.includes(month));
        const unexpected = indexIds.filter(id=>!expected.has(id));
        const before = ids.map(id=>projection(all.get(id),month));
        const after = ids.filter(id=>indexedRows.has(id)).map(id=>projection(indexedRows.get(id),month));
        const indexedMatches = !missing.length && !unexpected.length;
        const totalsMatch = sha(before) === sha(after);
        const ready = !queue.length && indexedMatches && totalsMatch;
        checks[month] = {status:ready?'PASS':'FAIL',receipts:ids.length,indexReceipts:indexIds.length,
            missing,unexpected,indexedMatches,totalsMatch,branchTotals:byBranch(before)};
        if (ready) entries[month] = {receipts:ids.length,unresolved:0,idDigest:sha(ids),totalsDigest:sha(before)};
    }
    return {checks,review:queue,source:{count:sourceIds.length,idDigest:sha(sourceIds)},
        proposedMarker:{schema:FINANCIAL_MONTH_COVERAGE_SCHEMA,clubId,revision,months:entries}};
}

// Fixtures can derive both sets from their known synthetic corpus. Real reconciliations
// require an independently verified source manifest and query results from that epoch.
export function auditSyntheticFixture(clubId, revision, months, records) {
    const source={expectedCount:records.length,idDigest:sha(records.map(doc=>doc.id).sort())};
    const indexedByMonth=Object.fromEntries(months.map(month=>[month,records.filter(doc=>doc.data.accountingMonths?.includes(month))]));
    return evaluateCoverage({clubId,revision,months,records,source,indexedByMonth});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const [input,output] = process.argv.slice(2);
    assert(input && output,'node coverage-audit.mjs snapshot.json report.json');
    const result = evaluateCoverage(JSON.parse(fs.readFileSync(input,'utf8')));
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
    process.exitCode=Object.values(result.checks).every(item=>item.status==='PASS')?0:1;
}
