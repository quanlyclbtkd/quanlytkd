import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getLocalToday } from '../../js/utils/format.js';
import { quarterFromMonth, resolveExamPeriod } from '../../js/core/examPeriod.js';
import { encodeFinancialDocument, getFinancialBookingMonth } from '../../js/core/examFinancialDocument.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { runtimeHash } from '../v11r2/cutover.mjs';

process.env.TZ='Asia/Ho_Chi_Minh';
const realDate=globalThis.Date;
const results=[];
for (const [utc,date,period] of [
    ['2026-09-30T16:59:59Z','2026-09-30','2026-Q3'],
    ['2026-09-30T17:00:00Z','2026-10-01','2026-Q4'],
    ['2026-12-31T16:59:59Z','2026-12-31','2026-Q4'],
    ['2026-12-31T17:00:00Z','2027-01-01','2027-Q1'],
]) {
    globalThis.Date = class FixtureDate extends realDate {
        constructor(...args) { super(...(args.length ? args : [utc])); }
    };
    assert.equal(getLocalToday(),date);
    assert.equal(quarterFromMonth(date.slice(0,7)).periodKey,period);
    results.push({utc,date,period,status:'PASS'});
}
globalThis.Date=realDate;
const period='2026-Q4';
const receipts=['2026-10','2026-11','2026-12','2027-01'].map((booking,index)=>({
    id:'demo-fee-'+index,...encodeFinancialDocument({
        type:'Lệ phí thi',date:booking+'-01',txMonth:booking,amount:100000,examAmount:100000,
        examPeriod:period,examTitle:'Thi Quý 4/2026',examWriteRevision:'demo-boundary',
        profileId:'profile-'+index,branch:'CS1',
    }),
}));
for(const row of receipts) assert.equal(resolveExamPeriod(row,'PAYMENT').periodKey,period);
assert.equal(getFinancialBookingMonth(receipts[3]),'2027-01');
const profiles=Object.fromEntries(receipts.map(row=>[row.profileId,{profileId:row.profileId,status:'active',branch:'CS1'}]));
const q4=buildExamQuarterLedger(period,receipts,{profiles,verifiedSeal:true});
const q1=buildExamQuarterLedger('2027-Q1',receipts,{profiles,verifiedSeal:true});
assert.equal(q4.count,4);
assert.equal(q4.revenue,400000);
assert.equal(q1.count,0);
results.push({period,bookedIn:'2027-01',q4Receipts:q4.count,q1Receipts:q1.count,total:q4.revenue,status:'PASS'});
fs.writeFileSync(process.argv[2],JSON.stringify({status:'PASS',runtimeSHA256:runtimeHash(process.cwd()),results},null,2)+'\n');
