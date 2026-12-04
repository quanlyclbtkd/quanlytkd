#!/usr/bin/env node
import assert from 'node:assert/strict';
import { fetchHistoricalDashboardFallback, getDashboardCanonicalStatsSnapshot } from '../js/modules/dashboard.js';
import { FINANCIAL_MONTH_COVERAGE_SCHEMA } from '../js/firebase/paginatedQuery.js';

const recent=['2026-03','2026-04','2026-05','2026-06','2026-07','2026-08'];
const current='2026-08';
const output=[];
const pass=(name,observed)=>{output.push({name,status:'PASS',observed}); console.log('PASS',name);};
const meta={fromCache:false,hasPendingWrites:false};
const empty={size:0,empty:true,docs:[],metadata:meta};
const latest={income:{total:900000},expense:{total:100000},members:{active:25,new:2,quit:1},txCount:12};
let mode='healthy', stampMonths=[current];
let hold, reached;
const startHold=()=>new Promise(resolve=>{reached=resolve;});
const unlock=()=>{hold?.();hold=undefined;};
let statsCalls=0, docsCalls=0, countCalls=0, chart=null, certifiedQuery=null;
const elements=new Map();
function getElementById(id) {
    if (!elements.has(id)) {
        elements.set(id,{innerText:'',innerHTML:'',textContent:'',value:current, style:{},
            classList:{add(){},remove(){}},querySelector(){return null;},
            insertAdjacentHTML(_,html){this.innerHTML=html+this.innerHTML;}});
    }
    return elements.get(id);
}
globalThis.document={getElementById,querySelector:s=>s==='.tab-content.active'?{id:'tab_dashboard'}:null,querySelectorAll:()=>[]};
const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k) || null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const sdk={
    doc:(first,...parts)=>({id:parts.at(-1),parts}),
    collection:(_db,...parts)=>({id:parts.at(-1),parent:{id:parts[1]}}),
    query:(ref,...filters)=>({ref,filters}),
    where:(field,op,value)=>({field,op,value}),
    limit:limit=>({limit}),
    startAfter:cursor=>({cursor}),
    async getDoc(ref) {
        if (ref.id==='main_config') {
            if (mode==='cache') return {metadata:{fromCache:true,hasPendingWrites:false},data:()=>undefined};
            const coverage={receipts:1,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)};
            return {metadata:meta,data:()=>({
                canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:stampMonths,
                financialMonthCoverage:{schema:FINANCIAL_MONTH_COVERAGE_SCHEMA,clubId:window.__store.clubId,revision:'demo',
                    months:Object.fromEntries(stampMonths.map(month=>[month,coverage]))},
            })};
        }
        statsCalls++;
        if (mode==='hold') await new Promise(resolve=>{
            const pending=hold;
            hold=()=>{pending?.();resolve();};
            reached?.();
        });
        const verified=mode==='healthy' || mode==='hold';
        return {metadata:mode==='cache'?{fromCache:true,hasPendingWrites:false}:meta,
            exists:()=>verified,data:()=>verified?latest:undefined};
    },
    async getCountFromServer() { countCalls++; return {data:()=>({count:201})}; },
    async getDocs(q) {
        docsCalls++;
        certifiedQuery=q.filters.find(f=>f.field==='accountingMonths');
        if (!stampMonths.includes(current)) return empty;
        const data={type:'Thu khác',amount:45000,txMonth:current,date:current+'-03',accountingMonths:[current],branch:'CS1'};
        return {...empty,empty:false,size:1,docs:[{id:'physical-demo',data:()=>data}]};
    },
};
globalThis.window={
    __store:{db:{},clubId:'demo-A',selectedMonth:current,currentUser:{uid:'demo-admin'}},
    __verifiedAuthContextState:{ready:true,uid:'demo-admin',role:'admin',clubId:'demo-A',generation:1},
    _fb_init:sdk,
    formatMonthLabel:month=>month,getRecentMonths:()=>recent,
    computeMonthlyFinanceHistory:rows=>({[current]:{income:rows.reduce((sum,row)=>sum+row.amount,0),expense:0}}),
    renderDashboardCharts:value=>{chart=value;},
};
const fetch=()=>fetchHistoricalDashboardFallback(getElementById('filterMonth').value,'test-history',{force:true});
const healthy=await fetch();
assert.equal(healthy.ready,true);
assert.equal(healthy.monthStats[current].incomeTotal,900000);
assert.equal(statsCalls,6);
assert.equal(docsCalls,0);
const last=chart?.income?.at(-1);
assert.equal(last,900000);
mode='cache';
const lost=await fetch();
assert.equal(lost.ready,false);
assert.equal(chart.income.at(-1),last);
assert.match(getElementById('reportList').innerHTML,/số liệu đã xác minh lần trước/u);
pass('last verified amount remains when offline cache is empty',{income:last,verifiedRefresh:lost.ready});

mode='partial';
const partial=await fetch();
assert.equal(partial.ready,false);
assert.equal(partial.partial,true);
assert.equal(partial.monthStats[current].incomeTotal,45000);
assert.equal(partial.monthStats['2026-07'].incomeTotal,null);
assert.deepEqual(new Set(partial.unverifiedMonths),new Set(recent.slice(0,-1)));
assert.deepEqual(certifiedQuery,{field:'accountingMonths',op:'array-contains',value:current});
pass('read only certified month above legacy cutoff',{months:partial.unverifiedMonths,docsCalls,countCalls});

stampMonths=[];
const reduced=await fetch();
assert.equal(reduced.ready,false);
assert.equal(reduced.monthStats[current].coverage.income,false);
assert.equal(reduced.monthStats[current].incomeTotal,null);
assert.equal(docsCalls,1,'Missing marker should not resume the legacy scan');
pass('marker removal reduces verified coverage without declaring zero',{docsCalls,countCalls});

for(const kind of ['month','club','session']) {
    mode='hold';const waiting=startHold();const prior=fetch();
    await waiting;
    mode='healthy';
    if(kind==='month') getElementById('filterMonth').value='2026-07';
    if(kind==='club') {
        window.__verifiedAuthContextState.clubId='demo-B';
        window.__store.clubId='demo-B';
    }
    if(kind==='session') window.__verifiedAuthContextState.generation++;
    const newResult=await fetch();
    unlock();
    const stale=await prior;
    assert.equal(newResult.ready,true);
    assert.equal(stale.stale,true);
    assert.equal(getDashboardCanonicalStatsSnapshot(newResult.selectedMonth).clubId,window.__store.clubId);
    pass('older response discarded after '+kind+' change',{old:stale.stale,latest:newResult.selectedMonth,club:newResult.clubId});
}
console.log(JSON.stringify({status:'PASS',cases:output}));
