import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync, writeFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const output=process.argv[2], mode=process.argv[3];
assert(output && ['baseline','candidate'].includes(mode));
const load=file=>import(pathToFileURL(path.resolve('js',file)));
const [{decodeFinancialDocument,legacyFinancialIssue,accountingComponents,getFinancialComponentAmountForMonth},{classifyFinancialHistory}, {getTxAllocatedAmountForMonth}] =
    await Promise.all([load('core/examFinancialDocument.js'),load('core/examHistoryClassification.js'),load('utils/monthlyHelpers.js')]);
const dashboard=readFileSync('js/modules/dashboard.js','utf8');
const start=dashboard.indexOf('window.getComponentAmountForSelectedMonth = function');
const end=dashboard.indexOf('\n    };',start)+7;
assert(start>=0&&end>start);
const sandbox={window:{},getFinancialComponentAmountForMonth};
runInNewContext(dashboard.slice(start,end),sandbox);
const allocatePart=sandbox.window.getComponentAmountForSelectedMonth;
const app=readFileSync('app.js','utf8');
const displayStart=app.indexOf('window.getPaymentComponentDisplayName = function');
const displayEnd=app.indexOf('\n};',displayStart)+3;
assert(displayStart>=0&&displayEnd>displayStart);
runInNewContext(app.slice(displayStart,displayEnd),sandbox);
const display=sandbox.window.getPaymentComponentDisplayName;
const root={ amount:50000, type:'Thu gộp', paymentKind:'bundle', date:'2026-12-01', txMonth:'2026-12', profileId:'legacy-student' };
const tests=[
    { id:'L1', component:{kind:'tuition',amount:50000,month:'2026-12'}, expected:null, conclusion:'VALID_KIND_ONLY_DISPLAY_FALLBACK' },
    { id:'L2', component:{kind:'historically-unclassified',type:'Thu khác',amount:50000}, expected:'UNRECOGNIZED_LEGACY_COMPONENT_KIND',
        conclusion:'UNSUPPORTED_MONTHLY_READER_VS_HISTORY' },
    { id:'L3', component:{kind:'other',type:'Học phí',amount:50000,month:'2026-12'}, expected:'CONFLICTING_LEGACY_COMPONENT_TYPE',
        conclusion:'TWO_CONFLICTING_LEDGER_CLASSIFICATIONS' },
    { id:'L4', component:{kind:'tuition',type:'Học phí',amount:50000,month:'2026-13'}, expected:'INVALID_LEGACY_COMPONENT_MONTH',
        conclusion:'MONTHLY_ALLOCATION_OMITS_STORED_CASH' },
    { id:'L5', component:{kind:'tuition',type:'Học phí',amount:50000,month:''}, expected:null, conclusion:'VALID_INHERITED_RECEIPT_MONTH' },
    { id:'L6', component:{kind:'inventory',type:'Thu dụng cụ tự chọn',amount:50000}, expected:null, conclusion:'VALID_CUSTOM_INVENTORY_CATEGORY' },
    { id:'L7', component:{kind:'tuition',type:'Học phí',amount:50000,month:'2026-12-02'}, expected:null,
        conclusion:'VALID_LEGACY_DATE_MONTH_PREFIX' },
];
const results=[];
for(const test of tests){
    const raw={...root,components:[test.component]};
    const stored=decodeFinancialDocument(raw,'physical-'+test.id);
    const history=classifyFinancialHistory(stored.id,raw,[]);
    const allocation=getTxAllocatedAmountForMonth(raw,'2026-12');
    const issue=legacyFinancialIssue(raw);
    assert.equal(issue,mode==='baseline' ? null : test.expected);
    if(issue){
        assert.equal(stored.id,'physical-'+test.id);
        assert.equal(stored.financialIntegrityR14.recordedAmount,50000);
        assert.equal(accountingComponents(stored).length,0);
        assert.equal(accountingComponents(raw).length,0);
        assert.equal(Object.hasOwn(stored,'amount'),false);
    } else {
        assert.equal(accountingComponents(stored)[0].kind,test.component.kind);
        assert.equal(accountingComponents(stored)[0].amount,50000);
    }
    if(test.id==='L1') assert.equal(history.status,'VERIFIED_NON_EXAM');
    if(test.id==='L2') assert.equal(history.status,'UNSUPPORTED_LEGACY_FORMAT');
    const branchAllocation=allocatePart({ ...test.component,txMonth:root.txMonth },'2026-12');
    if(test.id==='L3') assert.equal(display(test.component),'Học phí');
    if(test.id==='L4') assert.deepEqual([allocation,branchAllocation],mode==='baseline' ? [50000,0] : [0,0]);
    if(test.id==='L7') assert.equal(branchAllocation,50000);
    results.push({id:test.id,conclusion:test.conclusion,issue,legacyHistory:history.status,display:display(test.component),
        accountingParts:accountingComponents(stored).length,monthlyAllocationFromRaw:allocation,branchAllocationFromRaw:branchAllocation,rawAmount:50000,status:'PASS'});
}
writeFileSync(output,JSON.stringify({mode,status:'PASS',results},null,2)+'\n');
