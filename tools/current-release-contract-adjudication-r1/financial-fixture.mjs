import assert from 'node:assert/strict';
import {FinanceService} from '../../js/services/finance.service.js';
import {installVerifiedAdmin} from './synthetic-authority.mjs';

const authorityKeys=[
  'captureFinancialWriteContext','isFinancialWriteContextCurrent','financialWriteContextToken',
  'captureWriteEvidenceContext','isWriteEvidenceContextCurrent','getRuntimeTransactionRowsForEvidence',
  'getCurrentMonthEvidenceForWrite','getCompleteMonthEvidence',
];
export function bindFinancialFixture(w, {uid='admin-1',clubId=w.__store?.clubId,transactionRows=()=>[]}={}) {
  assert.equal(w,globalThis.window);
  assert.ok(w.FinanceService&&clubId);
  let current=installVerifiedAdmin(w,{uid,clubId});
  const reads=[];
  const sdk={
    collection(db,...parts){
      assert.equal(db,current.db,'Synthetic SDK database must belong to active club');
      assert.deepEqual(parts,['clubs',current.store.clubId,'transactions']);
      return parts;
    },
    where:(field,operation,value)=>({field,operation,value}),
    query:(collection,...terms)=>({collection,terms}),
    limit:limit=>({limit}),
    getDocs:async({collection,terms})=>{
      assert.equal(collection[1],current.store.clubId,'Synthetic SDK refuses a mismatched club');
      reads.push({clubId:collection[1],fields:terms.filter(t=>t.field).map(t=>t.field)});
      const rows=transactionRows().filter(row=>terms.every(({field,operation,value})=>{
        if(!field)return true;
        if(operation==='==')return row[field]===value;
        if(operation==='>=')return row[field]>=value;
        if(operation==='<=')return row[field]<=value;
        if(operation==='array-contains')return Array.isArray(row[field])&&row[field].includes(value);
        throw Error('Unsupported settlement fixture operation '+operation);
      }));
      return {metadata:{fromCache:false,hasPendingWrites:false},docs:rows.map(row=>({id:row.id,data:()=>row}))};
    },
  };
  w._fb_init={...(w._fb_init??{}),...sdk};
  for(const key of authorityKeys)w.FinanceService[key]=FinanceService[key];
  const switchClub=next=>{
    const generation=current.state.generation+1;
    current=installVerifiedAdmin(w,{uid,clubId:next,generation});
  };
  const context=w.FinanceService.captureFinancialWriteContext();
  assert.equal(w.FinanceService.isFinancialWriteContextCurrent(context),true);
  assert.equal(w.FinanceService.isFinancialWriteContextCurrent({...context,clubId:clubId+'-forged'}),false);
  assert.equal(w.FinanceService.isFinancialWriteContextCurrent({...context,authGeneration:context.authGeneration+1}),false);
  return {reads,switchClub};
}

export function deferredFixtureSignal() {
  let signal;
  const wait=new Promise(resolve=>{signal=resolve;});
  return {wait,signal};
}

