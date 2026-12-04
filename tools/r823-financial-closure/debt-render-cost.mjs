import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const [baselinePath, output] = process.argv.slice(2);
const init = source => {
    const start=source.indexOf('window.getChargeableTuitionMonths = function(');
    assert(start>=0);
    return source.slice(start,source.indexOf('\n    };',start)+7);
};
globalThis.window={__store:{}};
await import('../../js/core/tuitionDebtCanonical.js');
window.normalizeTuitionMonth=window.TuitionDebtCanonical.normalizeMonth;
globalThis.normalizeYYYYMM=window.TuitionDebtCanonical.normalizeMonth;
window.allTransactions=Array.from({length:566},(_,i)=>({
    id:'synthetic-'+i,type:'Học phí',profileId:'p-'+i,txMonth:'2026-12',accountingMonths:['2026-12'],
}));
const profiles=Array.from({length:1500},(_,i)=>({
    status:'active',displayName:'Demo '+i,profileId:'p-'+i,joinDate:'2026-08-01',paidUntil:'2026-09',
    skippedMonths:i%2?['2026-10']:[],paidMonths:i%3?[]:['2026-11'],
}));
profiles.push({...profiles[0],paidUntil:''});
const sample = filename => {
    vm.runInThisContext(init(fs.readFileSync(filename,'utf8')));
    const started=performance.now();
    const values=profiles.map(profile=>window.getChargeableTuitionMonths(profile,'2026-12'));
    return {values,elapsedMs:Number((performance.now()-started).toFixed(2))};
};
const before=sample(baselinePath);
const after=sample('app.js');
assert.deepEqual(after.values,before.values);
const report={status:'PASS',profiles:profiles.length,ledgerDocs:window.allTransactions.length,
    refMs:before.elapsedMs,candidateMs:after.elapsedMs,matches:profiles.length,invalidPaidUntilFallbackChecked:true};
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
