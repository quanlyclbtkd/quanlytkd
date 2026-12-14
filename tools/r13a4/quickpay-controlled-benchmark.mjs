// Same synthetic SDK delay on both trees; real QuickPay adapter/command/batch plan.
// No Firebase, no real receipt image, no network, no deployment.
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const root=path.resolve(process.argv[2]||'.');const load=(p,v='')=>import(pathToFileURL(path.join(root,p)).href+v);globalThis.window=globalThis;
window.location={hostname:'fixture.invalid'};globalThis.document={body:{appendChild(){}},getElementById:()=>null,createElement:()=>({style:{},setAttribute(){},remove(){}})};
const version=fs.readFileSync(path.join(root,'js/modules/finance.js'),'utf8').match(/finance\.service\.js(\?v=[^"']+)/)[1];
const {FinanceService:F}=await load('js/services/finance.service.js',version);const {TuitionCommandBoundary:B}=await load('js/core/tuitionCommandBoundary.js');await load('js/core/tuitionDebtCanonical.js');const {initFinance}=await load('js/modules/finance.js');
const src=fs.readFileSync(new URL('./check-tuition-quickpay-server-evidence.mjs',import.meta.url),'utf8');let setup=src.slice(src.indexOf("const month='2027-01'"),src.indexOf('const defaultProvider='));
setup += `
for (const [method,kind] of [['getDocFromServer','profile'],['getDocsFromServer','receipts']]) {
 const original=sdk[method].bind(sdk);
 sdk[method]=async(...args)=>{await delay(70);try{return await original(...args);}finally{events.push({kind,end:performance.now()});}};
}
const makeBatch=sdk.writeBatch.bind(sdk);
sdk.writeBatch=(...args)=>{const batch=makeBatch(...args), commit=batch.commit.bind(batch);
 batch.commit=async()=>{await delay(25);await commit();ack=performance.now();};return batch;
};
`;
const run= new Function('F','B','initFinance',setup+`\nlet events=[],ack=0,dispatch=0,t0=0,messages=[];window.showToast=m=>messages.push({m,t:performance.now()});window.exportReceipt=()=>{dispatch=performance.now();return new Promise(()=>{})};window.TuitionCommandBoundary=B;initFinance();return async(n)=>{ctx.sessionEpoch++;ctx.authGeneration++;calls=[];batches=[];events=[];messages=[];ack=dispatch=0;peak=0;serverProfile={...base};window.__store.profiles={[name]:{...base,paidMonths:[]}};window.allProfiles=window.__store.profiles;provider=async(kind,q)=>kind==='profile'?snap([docRow(name,serverProfile)]):snap();const months=Array.from({length:n},(_,j)=>'2027-'+String(j+1).padStart(2,'0'));t0=performance.now();const ok=await window.quickPay(name,months.join(','),'CS1',String(100000*n),true);return {ok,calls:calls.map(c=>c.kind),batches:batches.length,claims:batches[0]?.filter(o=>o.path.includes('/tuitionClaims/')).length,peak,success:messages.some(x=>x.m.startsWith('✅')&&x.t>=ack),profileMs:events[0]?.end-t0,receiptMs:events.at(-1)?.end-events[0]?.end,evidenceMs:events.at(-1)?.end-t0,ackMs:ack-t0,dispatchMs:dispatch-ack,metrics:B.getQuickPayLatencyMetrics?.().at(-1)};}`)(F,B,initFinance);
const rows=[];const expected=process.argv[3]==='before'?3:2;for(const n of [1,3,6,12,1,3,6,12,1,3]){const r=await run(n);assert(r.ok&&r.success&&r.batches===1&&r.claims===n&&r.calls.length===expected&&r.peak<=1&&r.dispatchMs>=0,JSON.stringify(r));rows.push(r)}
console.log(JSON.stringify({scope:'actual QuickPay adapter and command in Node; fixed 70ms/read,25ms/commit; fake SDK and exporter',samples:rows},null,2));
