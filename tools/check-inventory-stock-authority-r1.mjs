import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store,client,barrier,base,statsPath} from './inventory-stock-r1/harness.mjs';
const root=path.resolve(process.env.INVENTORY_STOCK_SOURCE_ROOT||path.join(path.dirname(fileURLToPath(import.meta.url)),'..'));
const outcomes=[],samples=[];
async function check(name,fn){try{await fn();outcomes.push({name,result:'PASS'});console.log('PASS',name);}catch(error){outcomes.push({name,result:'FAIL',reason:error.message});console.error('FAIL',name,error.message);}}
const row=(type='Xuất bán',qty=1)=>({type,qty,category:'Võ phục',size:'170',amount:100,date:'2026-11-08'});
const denied=async fn=>{try{await fn();return false;}catch{return true;}};
const commits=s=>s.events.filter(x=>x.kind==='commit'&&x.writes.length);
const remember=(name,s,clients=[])=>samples.push({name,finalBalance:s.balance(),commits:commits(s).length,history:s.rows('inventory'),finance:s.rows('transactions'),profiles:s.rows('profiles'),events:s.events,local:clients.map(c=>c.events)});
for(const [id,balance,qty,ok,next]of [['C01',5,4,true,1],['C02',5,5,true,0],['C03',5,6,false,5],['C04',0,1,false,0],['C05',undefined,1,false,undefined],['C06',5,0,false,5],['C07',5,1.5,false,5]]){
 await check(id+' create outbound stock authority',async()=>{const s=new Store(balance),c=await client(root,s);const rejected=await denied(()=>c.svc.addItem(row('Xuất bán',qty)));remember(id,s,[c]);assert.equal(!rejected,ok);assert.equal(s.balance(),next);assert.equal(s.rows('inventory').length,ok?1:0);if(!ok){assert.equal(commits(s).length,0);assert(!c.events.some(x=>x.kind==='inventory-project'));}});
}
await check('C08 inbound recovery of historical negative is permitted without a stock read',async()=>{const s=new Store(-2),c=await client(root,s);await c.svc.addItem(row('Nhập kho',1));assert.equal(s.balance(),-1);assert.equal(s.events.filter(x=>x.kind==='tx-read').length,0);remember('C08_HISTORICAL_NEGATIVE_BALANCE',s,[c]);});
await check('C09 stock decrease on historical negative DENY',async()=>{const s=new Store(-2),c=await client(root,s);assert(await denied(()=>c.svc.addItem(row())));assert.equal(s.balance(),-2);remember('C09_HISTORICAL_NEGATIVE_BALANCE',s,[c]);});
await check('C10 Inventory form insufficient stock leaves no Finance/history writes',async()=>{const s=new Store(5),c=await client(root,s);await c.form({qty:6})();remember('FORM_CREATE_OUTBOUND',s,[c]);assert.equal(s.balance(),5);assert.equal(commits(s).length,0);assert.equal(s.rows('transactions').length,0);});
await check('C11 Inventory form double tap one logical commit',async()=>{const s=new Store(5),c=await client(root,s),submit=c.form({qty:1});await Promise.all([submit(),submit()]);assert.equal(s.balance(),4);assert.equal(commits(s).length,1);assert.equal(s.rows('inventory').length,1);assert.equal(s.rows('transactions').length,1);});
for(const [id,qa,qb,expectedSuccess,expectedBalance]of [['R01',4,4,1,1],['R02',3,2,2,0],['R03',3,3,1,2]]){
 await check(id + ' concurrent batches revalidate the latest stock on the server', async () => {
  const s = new Store(5), a = await client(root, s, 'A'), b = await client(root, s, 'B');
  s.beforeCommit = barrier(2);
  const results = await Promise.allSettled([a.svc.addItem(row('Xuất bán', qa)), b.svc.addItem(row('Xuất bán', qb))]);
  remember(id, s, [a, b]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, expectedSuccess);
  assert.equal(s.balance(), expectedBalance);
  assert.equal(s.rows('inventory').length, expectedSuccess);
  assert.equal(s.events.filter(event => event.kind === 'tx-read').length, 0);
  assert.equal(s.events.filter(event => event.kind === 'rules-denial').length, 2 - expectedSuccess);
 });
}
await check('R04 concurrent inbound and too-large outbound is serializable and never negative',async()=>{const s=new Store(5),a=await client(root,s,'A'),b=await client(root,s,'B');await Promise.allSettled([a.svc.addItem(row('Nhập kho',5)),b.svc.addItem(row('Xuất bán',7))]);remember('R04',s,[a,b]);assert([3,10].includes(s.balance()));assert(s.balance()>=0);});
await check('R04B inbound ACK before outbound read allows exactly covered sale',async()=>{const s=new Store(5),a=await client(root,s,'A'),b=await client(root,s,'B');await a.svc.addItem(row('Nhập kho',5));await b.svc.addItem(row('Xuất bán',7));assert.equal(s.balance(),3);});
for(const [id,type,oldQty,newQty,balance,ok,next]of [['E01','Xuất bán',3,4,5,true,4],['E02','Xuất bán',3,8,2,false,2],['E03','Nhập kho',10,8,5,true,3],['E04','Nhập kho',10,2,2,false,2]]){
 await check(id+' edit validates net delta and preserves related Finance atomicity',async()=>{const s=new Store(balance),c=await client(root,s),previous={id:'item',...row(type,oldQty)};s.seed('clubs/A/inventory/item',previous);s.seed('clubs/A/transactions/tx',{amount:100,relatedInvId:'item'});const rejected=await denied(()=>c.svc.updateItem('item',{qty:newQty},{previous,relatedTransaction:{id:'tx',data:{amount:200},previous:{amount:100}}}));remember(id,s,[c]);assert.equal(!rejected,ok);assert.equal(s.balance(),next);assert.equal(s.data('clubs/A/inventory/item').qty,ok?newQty:oldQty);assert.equal(s.data('clubs/A/transactions/tx').amount,ok?200:100);if(!ok)assert.equal(commits(s).length,0);});
}
for(const [id,type,qty,balance,ok,next]of [['E05','Xuất bán',3,2,true,5],['E06','Nhập kho',10,10,true,0],['E07','Nhập kho',10,2,false,2]]){
 await check(id+' delete uses current item and stock; zero partial Finance effect',async()=>{const s=new Store(balance),c=await client(root,s),previous={id:'item',...row(type,qty)};s.seed('clubs/A/inventory/item',previous);s.seed('clubs/A/transactions/tx',{amount:100});const rejected=await denied(()=>c.svc.deleteItem('item',{previous,relatedTxId:'tx'}));remember(id,s,[c]);assert.equal(!rejected,ok);assert.equal(s.balance(),next);assert.equal(!!s.data('clubs/A/inventory/item'),!ok);assert.equal(!!s.data('clubs/A/transactions/tx'),!ok);});
}
await check('E08 stale UI previous cannot reverse the wrong quantity',async()=>{const s=new Store(2),c=await client(root,s);s.seed('clubs/A/inventory/item',row('Nhập kho',6));const rejected=await denied(()=>c.svc.deleteItem('item',{previous:row('Nhập kho',10)}));remember('E08',s,[c]);assert(rejected);assert.equal(s.balance(),2);assert.equal(s.data('clubs/A/inventory/item').qty,6);});
await check('E09 two deletes cannot apply a ledger reversal twice',async()=>{const s=new Store(5),a=await client(root,s,'A'),b=await client(root,s,'B'),previous=row('Xuất bán',3);s.seed('clubs/A/inventory/item',previous);await Promise.allSettled([a.svc.deleteItem('item',{previous}),b.svc.deleteItem('item',{previous})]);remember('E09',s,[a,b]);assert.equal(s.balance(),8);assert.equal(commits(s).length,1);});
await check('E10 stale edit cannot apply cached reverse delta to a newer item',async()=>{const s=new Store(10),c=await client(root,s);s.seed('clubs/A/inventory/item',row('Nhập kho',6));assert(await denied(()=>c.svc.updateItem('item',{qty:8},{previous:row('Nhập kho',10)})));assert.equal(s.balance(),10);assert.equal(s.data('clubs/A/inventory/item').qty,6);remember('E10',s,[c]);});
for(const [id,balance,ok]of [['A01',1,true],['A02',0,false]]){
 await check(id+' actual Admission profile/Finance/uniform one atomic outcome',async()=>{const s=new Store(balance),c=await client(root,s);await c.admission('New Student')();remember(id,s,[c]);assert.equal(s.balance(),ok?0:0);assert.equal(s.rows('profiles').length,ok?1:0);assert.equal(s.rows('inventory').length,ok?1:0);assert.equal(s.rows('transactions').length,ok?1:0);assert.equal(commits(s).length,ok?1:0);if(!ok)assert(!c.events.some(x=>x.kind==='inventory-project'||x.kind==='finance-project'));});
}
await check('A03 concurrent actual admissions consume last uniform only once', async () => {
 const s = new Store(1), a = await client(root, s, 'A'), b = await client(root, s, 'B');
 s.beforeCommit = barrier(2);
 await Promise.all([a.admission('Student A')(), b.admission('Student B')()]);
 remember('A03', s, [a, b]);
 assert.equal(s.balance(), 0);
 assert.equal(s.rows('profiles').length, 1);
 assert.equal(s.rows('inventory').length, 1);
 assert.equal(s.rows('transactions').length, 1);
 assert(s.events.some(event => event.kind === 'rules-denial'));
});
await check('A04 admission rejected primary has zero persisted profile/bundle/item',async()=>{const s=new Store(1),c=await client(root,s);s.rejectCommit=()=>true;await c.admission('New')();assert.equal(s.balance(),1);assert.equal(s.rows('profiles').length,0);assert.equal(s.rows('transactions').length,0);assert.equal(s.rows('inventory').length,0);});
await check('M01 actual MultiItem sufficient stock commits one bundle',async()=>{const s=new Store(5),c=await client(root,s);await c.multi({qty:3,tuition:true,debt:true})();remember('M01',s,[c]);assert.equal(s.balance(),2);assert.equal(s.rows('transactions').length,1);assert.equal(s.data('clubs/A/profiles/Student').paidUntil,'2026-11');assert.equal(s.data('clubs/A/inventory/debt').unpaid,false);assert.equal(commits(s).length,1);});
await check('M02 M04 stale-high UI cannot partially commit tuition, bundle or debt',async()=>{const s=new Store(1),c=await client(root,s);c.w.__store.inventoryStats={[base+'_balance']:5};await c.multi({qty:3,tuition:true,debt:true})();remember('M02_M04',s,[c]);assert.equal(s.balance(),1);assert.equal(s.rows('transactions').length,0);assert.equal(s.data('clubs/A/profiles/Student').paidUntil,'2026-10');assert.equal(s.data('clubs/A/inventory/debt').unpaid,true);assert.equal(commits(s).length,0);assert(!c.events.some(x=>x.kind==='inventory-project'||x.kind==='finance-project'||x.kind==='profile-project'));});
await check('M03 actual MultiItem and Inventory form compete for the same stock', async () => {
 const s = new Store(5), a = await client(root, s, 'A'), b = await client(root, s, 'B');
 s.beforeCommit = barrier(2);
 await Promise.all([a.multi({ qty: 4 })(), b.form({ qty: 4 })()]);
 remember('M03', s, [a, b]);
 assert.equal(s.balance(), 1);
 assert.equal(s.rows('transactions').length, 1);
 assert.equal(s.rows('inventory').length, 1);
 assert(s.events.some(event => event.kind === 'rules-denial'));
});
await check('FALLBACK legacy form cannot bypass canonical stock/Finance atomicity',async()=>{const s=new Store(5),c=await client(root,s);await c.legacyForm()();remember('REACHABLE_FALLBACK',s,[c]);assert.equal(s.balance(),5);assert.equal(commits(s).length,0);});
await check('CTX no projection from committed A into newly active B',async()=>{const s=new Store(5),c=await client(root,s);s.afterAck=async()=>{c.w.__store.clubId='B';c.w.__verifiedAuthContextState.generation++;};await c.svc.addItem(row());assert.equal(s.balance(),4);assert(!c.events.some(x=>x.kind==='inventory-project'||x.kind==='notify'));});
await check('E11 outbound SKU move checks the negatively affected destination',async()=>{const s=new Store(5),c=await client(root,s),previous=row('Xuất bán',2);s.seed('clubs/A/inventory/item',previous);const st=s.data(statsPath);st['Áo thun|||M_balance']=1;s.seed(statsPath,st);assert(await denied(()=>c.svc.updateItem('item',{category:'Áo thun',size:'M'},{previous})));assert.equal(s.balance(),5);assert.equal(s.balance('Áo thun|||M'),1);assert.equal(s.data('clubs/A/inventory/item').category,'Võ phục');remember('E11_SKU_MOVE_DENY',s,[c]);});
await check('E12 covered SKU move updates both canonical ledger keys exactly',async()=>{const s=new Store(5),c=await client(root,s),previous=row('Xuất bán',2);s.seed('clubs/A/inventory/item',previous);const st=s.data(statsPath);st['Áo thun|||M_balance']=3;s.seed(statsPath,st);await c.svc.updateItem('item',{category:'Áo thun',size:'M'},{previous});assert.equal(s.balance(),7);assert.equal(s.balance('Áo thun|||M'),1);});
await check('R06 concurrent sales on disjoint SKUs preserve both balances', async () => {
 const s = new Store(5), a = await client(root, s, 'A'), b = await client(root, s, 'B');
 s.seed(statsPath, { ...s.data(statsPath), 'Áo thun|||M_balance': 5 });
 s.beforeCommit = barrier(2);
 await Promise.all([a.svc.addItem(row('Xuất bán', 4)), b.svc.addItem({ ...row('Xuất bán', 4), category: 'Áo thun', size: 'M' })]);
 assert.equal(s.balance(), 1);
 assert.equal(s.balance('Áo thun|||M'), 1);
 assert.equal(s.events.filter(event => event.kind === 'tx-read').length, 0);
 remember('R06_DIFFERENT_SKUS_CONTENTION', s, [a, b]);
});
await check('P01 unresolved primary ACK produces no early Inventory/Finance projection',async()=>{const s=new Store(5),c=await client(root,s);let release;const gate=new Promise(r=>release=r);s.afterAck=()=>gate;const promise=c.svc.commitPreparedAddItem({prepared:c.svc.prepareAddItemMutation(row()),financeTx:c.w.FinanceService.prepareTransactionMutation({amount:100})});await c.turn();assert.equal(c.events.filter(x=>x.kind.endsWith('-project')).length,0);release();await promise;assert.equal(c.events.filter(x=>x.kind.endsWith('-project')).length,2);});
await check('P02 SDK rejection yields no writes/projection and a human unconfirmed error',async()=>{const s=new Store(5),c=await client(root,s);s.rejectCommit=()=>true;let error;try{await c.svc.addItem(row());}catch(e){error=e;}assert.equal(error?.code,'INVENTORY_WRITE_UNCONFIRMED');assert.equal(commits(s).length,0);assert.equal(c.events.filter(x=>x.kind.endsWith('-project')).length,0);assert(!error.message.includes('injected'));});
await check('CTX02 Admission draft edit during registration preflight aborts entire uncommitted envelope',async()=>{const s=new Store(1),c=await client(root,s);c.w._ensureClubShiftsLoaded=async()=>{c.elements.get('add_phone').value='edited after approval';};await c.admission('New')();assert.equal(commits(s).length,0);assert.equal(s.balance(),1);assert.equal(s.rows('profiles').length,0);assert.equal(s.rows('transactions').length,0);});
await check('CTX03 MultiItem session invalidated during tuition evidence has zero business writes',async()=>{const s=new Store(5),c=await client(root,s);c.beforeTuitionEvidence(()=>{c.w.__verifiedAuthContextState.generation++;});await c.multi({qty:1,tuition:true,debt:true})();assert.equal(commits(s).length,0);assert.equal(s.balance(),5);assert.equal(s.data('clubs/A/inventory/debt').unpaid,true);});
await check('C12 invalid authoritative numeric field never becomes local unpaid/zero evidence',async()=>{const s=new Store(5),c=await client(root,s);s.seed(statsPath,{[base+'_balance']:'5'});assert(await denied(()=>c.svc.addItem(row())));assert.equal(s.balance(),'5');assert.equal(commits(s).length,0);});
for (const [id,balance] of [['C13',0],['C14',1]]) {
 await check(id+' actual zero-price gift preserves stock authority and one atomic Finance effect',async()=>{const s=new Store(balance),c=await client(root,s),submit=c.form();c.elements.get('inv_totalActual').value='0';await submit();remember(id,s,[c]);assert.equal(s.balance(),balance===1?0:balance);assert.equal(commits(s).length,balance===1?1:0);assert.equal(s.rows('transactions').length,balance===1?1:0);if(balance===1)assert.equal(s.rows('transactions')[0][1].amount,0);});
}
await check('C15 actual unpaid outbound cannot bypass insufficient stock',async()=>{const s=new Store(0),c=await client(root,s);await c.form({unpaid:true})();assert.equal(commits(s).length,0);assert.equal(s.rows('inventory').length,0);assert.equal(s.rows('transactions').length,0);remember('C15_UNPAID_SALE_DENY',s,[c]);});
await check('C16 actual inbound with missing stock field stays one cheap atomic item/Finance commit',async()=>{const s=new Store(undefined),c=await client(root,s);await c.form({type:'Nhập kho'})();assert.equal(s.balance(),1);assert.equal(commits(s).length,1);assert.equal(s.rows('inventory').length,1);assert.equal(s.rows('transactions').length,1);assert.equal(s.events.filter(x=>x.kind==='tx-read').length,0);remember('C16_INBOUND_NO_STOCK_READ',s,[c]);});
for (const [id,balance] of [['A05',0],['A06',1]]) {
 await check(id+' actual Admission gift and tuition remain one all-or-nothing stock command',async()=>{const s=new Store(balance),c=await client(root,s),submit=c.admission('Gift Student');c.elements.get('add_uniform_gift').checked=true;c.elements.get('add_uniform_actual').value='0';await submit();remember(id,s,[c]);assert.equal(s.balance(),0);assert.equal(commits(s).length,balance);assert.equal(s.rows('profiles').length,balance);assert.equal(s.rows('inventory').length,balance);assert.equal(s.rows('transactions').length,balance*2);if(balance===1)assert.deepEqual(s.rows('transactions').map(([,v])=>v.amount).sort((a,b)=>a-b),[0,100]);});
}
const failed=outcomes.filter(x=>x.result==='FAIL').length;
console.log('INVENTORY_STOCK_AUTHORITY_R1_RESULT',JSON.stringify({sourceRoot:root,evidenceLevel:'DETERMINISTIC_MVCC_CONFLICT_MODEL_ACTUAL_SOURCE',passed:outcomes.length-failed,failed,outcomes,samples}));
if(process.env.INVENTORY_STOCK_OUTPUT)fs.writeFileSync(process.env.INVENTORY_STOCK_OUTPUT,JSON.stringify({passed:outcomes.length-failed,failed,outcomes,samples},null,2)+'\n');
if(failed)process.exitCode=1;
