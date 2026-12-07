import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runtimeHash } from '../v11r2/cutover.mjs';

const output = process.argv[2];
assert(output);
const month='2026-12', clubId='demo-dashboard-cache', db={}, stamp='configured-demo-stamp';
const coverage = {month,financialMonthStamp:stamp,financeComplete:true,financeState:'VERIFIED_COMPLETE'};
let cache = {...coverage};
const fields = new Map(), values = new Map(), calls = [], cases = [];
const element = id => {
    if (!fields.has(id)) fields.set(id,{value:id==='filterMonth'?month:'',innerText:'',innerHTML:'',style:{},
        classList:{add(){},remove(){}}});
    return fields.get(id);
};
globalThis.localStorage = {getItem:key=>values.get(key)||null,setItem:(key,data)=>values.set(key,data),removeItem:key=>values.delete(key)};
globalThis.document = {getElementById:element,querySelector:()=>({id:'tab_dashboard'}),querySelectorAll:()=>[]};
globalThis.window = globalThis;
window.userRole='admin';
window.__store={clubId,db,selectedMonth:month,transactions:[],tabHtmlCache:{}};
window.__verifiedAuthContextState={ready:true,uid:'demo-admin',clubId,role:'admin',generation:1,authGeneration:1};
window.getAppContext=()=>({clubId,db});
window.getRecentMonths=()=>['2026-07','2026-08','2026-09','2026-10','2026-11',month];
window.FinanceService={getVerifiedFinancialMonthStamp:()=>stamp,getCurrentMonthProjection:()=>({complete:false})};
const sdk = {
    doc:(_db,...segments)=>({segments}),
    collection:(_db,...segments)=>({segments}),
    query:(ref,...constraints)=>({ref,constraints}),
    async getDocFromServer({segments}) {
        const actual = segments.at(-1).replace('_','-');
        calls.push({kind:'stats-point',month:actual});
        const data = actual === month ? {
            cacheCoverage:cache,activeCount:2,txCount:2,
            financialAllocation:{month,income:cache.financialProof?200000:100000,expense:0},
        } : {'income.total':0,'expense.total':0,'members.active':2,txCount:0};
        return {metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>data};
    },
    async getDocsFromServer() { throw new Error('A rejected cache label must not start a new background transaction read'); },
};
window._fb_init={...sdk,getDoc:sdk.getDocFromServer,getDocs:sdk.getDocsFromServer};

try {
    const dashboard = await import('../../js/modules/dashboard.js');
    dashboard.initDashboard();
    const initial = await dashboard.fetchHistoricalDashboardFallback(month,'cold');
    assert.equal(initial.monthStats[month].coverage.income,false);
    assert.equal(initial.monthStats[month].coverage.active,true);
    assert.equal(initial.monthStats[month].incomeTotal,null);
    dashboard.updateSummaryNumbers({selMonth:month,incTuition:100000});
    assert.equal(element('totalIncomeDashboard').innerText,'—');
    cases.push({name:'Từ chối dấu VERIFIED_COMPLETE cũ',status:'PASS',income:initial.monthStats[month].incomeTotal,
        active:initial.monthStats[month].active,displayed:element('totalIncomeDashboard').innerText,reads:calls.slice()});

    calls.length=0;
    cache={...coverage,financialProof:'server-count-and-rows-v1'};
    const fresh = await dashboard.fetchHistoricalDashboardFallback(month,'force-reload',{force:true});
    assert.equal(fresh.monthStats[month].coverage.income,true);
    assert.equal(fresh.monthStats[month].incomeTotal,200000);
    assert.equal(element('totalIncomeDashboard').innerText,'200.000 ₫');
    cases.push({name:'Nhận lại cache đã đối chiếu đúng stamp và kỳ',status:'PASS',income:fresh.monthStats[month].incomeTotal,
        active:fresh.monthStats[month].active,displayed:element('totalIncomeDashboard').innerText,reads:calls.slice()});
    fs.writeFileSync(output,JSON.stringify({status:'PASS',runtimeSHA256:runtimeHash(process.cwd()),cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(output,JSON.stringify({status:'FAIL',runtimeSHA256:runtimeHash(process.cwd()),cases,calls,error:String(error.stack)},null,2)+'\n');
    throw error;
}
