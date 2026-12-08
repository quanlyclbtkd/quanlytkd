import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] || '.');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const rules = read('firestore.rules');
const service = read('js/services/finance.service.js');
const cancelTx = read('js/services/examCancellationTransaction.js');
const listeners = read('js/listeners/exam.listeners.js');
const renderer = read('js/ui/render/computation/financeRenderer.js');
const renderFinance = read('js/ui/render/renderFinance.js');
const cases=[];
const ok=(name,cond)=>{assert(cond,name);cases.push(name);};

ok('tuition delete uses audit v2', service.includes("schema:'tuition-delete-audit-v2'") && service.includes("claimSchema:String(claimSchema || '')"));
ok('rules accept audit v2 for legacy/new pure tuition', rules.includes("data.schema == 'tuition-delete-audit-v2'") && rules.includes("data.claimSchema in ['', 'tuition-claim-v1']"));
ok('all tuition deletes require CAS companion', /resource\.data\.get\('type', ''\) == 'Học phí'[\s\S]*?tuitionDeleteCompanionR18\(transactionId\)/m.test(rules));
ok('tuition claim delete bound to same audit', rules.includes('tuitionClaimDeleteCompanionR18') && rules.includes("nextAudit.get('receiptId', '') == data.receiptId"));
ok('cancellation supports legacy claim absence but direct requires claim', rules.includes("let directPayment = marker.revision == 'direct-payment-v1'") && rules.includes('(!directPayment || existed)') && rules.includes('!existsAfter(claim)'));
ok('cancellation supports legacy sentinel', rules.includes("marker.revision == 'legacy-receipt-v1'") && rules.includes('legacyQ42026ReceiptPeriodR18'));
ok('cancellation supports history claim', rules.includes("|| claim.origin == 'history'"));
ok('client has no cancellation transaction.get', !cancelTx.includes('runTransaction') && !cancelTx.includes('.get('));
ok('finance Huy passes revision and amount', renderer.includes('cancelExamReceiptFromFinance') && renderer.includes('_actionToken(revision)') && renderer.includes('examAmount'));
ok('cancelled receipt hidden from active finance rows', renderer.includes('isExamCancellationObserved') && renderer.includes('!cancelledExamReceipt') && renderFinance.includes('isExamCancellationObserved'));
ok('exam roster passes record revision/amount', listeners.includes('revision: record.paymentRevision') && listeners.includes('amount: record.amount'));
ok('service auto-detects legacy claim presence', service.includes('EXAM_LEGACY_CANCELLATION_REVISION') && service.includes("claimMode = revision === DIRECT_EXAM_REVISION ? 'required' : 'auto'"));

// Runtime parser/ledger: current typed receipt and a legacy receipt must both become
// cancelled history instead of remaining active or turning into reconciliation errors.
globalThis.window=globalThis;
const cancelMod = await import(pathToFileURL(path.join(root,'js/core/examCancellation.js')).href+`?r8=${Date.now()}`);
const ledgerMod = await import(pathToFileURL(path.join(root,'js/core/examQuarterLedger.js')).href+`?r8=${Date.now()}`);
const { receiptExamCancellation, EXAM_LEGACY_CANCELLATION_REVISION } = cancelMod;
const { buildExamQuarterLedger } = ledgerMod;
const ts={seconds:1796680000,nanoseconds:123};
const typed={id:'tx-new',financialSchemaR14:'typed-payment-parts-v2',type:'Lệ phí thi',amount:300000,ordinaryAmountR14:0,examAmount:300000,paymentPartsR14:{tuition:[],inventory:[],inventoryDebt:[],other:[]},profileId:'Võ Sinh A',studentName:'Võ Sinh A',examPeriod:'2026-Q4',examWriteRevision:'direct-payment-v1',date:'2026-12-08'};
typed.examCancellationR15={receiptId:'tx-new',profileId:'Võ Sinh A',period:'2026-Q4',revision:'direct-payment-v1',amount:300000,actorUid:'admin-1',reason:'sai phiếu',at:ts};
assert(receiptExamCancellation(typed));
cases.push('typed cancellation parser');

const legacy={id:'tx-old',type:'Lệ phí thi',amount:300000,examAmount:300000,studentName:'Võ Sinh B',description:'Võ Sinh B',examPeriod:'2026-Q4',date:'2026-12-07'};
legacy.examCancellationR15={receiptId:'tx-old',profileId:'Võ Sinh B',period:'2026-Q4',revision:EXAM_LEGACY_CANCELLATION_REVISION,amount:300000,actorUid:'admin-1',reason:'sai phiếu cũ',at:ts};
assert(receiptExamCancellation(legacy));
cases.push('legacy cancellation parser');

const profiles={'Võ Sinh B':{displayName:'Võ Sinh B'}};
const ledger=buildExamQuarterLedger('2026-Q4',[legacy],{profiles,verifiedSeal:true,sealedHistorical:true});
assert.equal(ledger.byProfile['Võ Sinh B'],undefined);
assert.equal(ledger.cancelledByProfile['Võ Sinh B']?.id,'tx-old');
assert.equal(ledger.issues.some(x=>x.reason==='EXAM_CANCELLATION_RECONCILIATION_REQUIRED'),false);
cases.push('legacy cancellation ledger projection');

const legacyActive={id:'tx-active-old',type:'Lệ phí thi',amount:300000,examAmount:300000,studentName:'Võ Sinh B',description:'Võ Sinh B',examPeriod:'2026-Q4',date:'2026-12-07'};
const activeLedger=buildExamQuarterLedger('2026-Q4',[legacyActive],{profiles,verifiedSeal:true,sealedHistorical:true});
assert.equal(activeLedger.byProfile['Võ Sinh B']?.id,'tx-active-old');
assert.equal(activeLedger.byProfile['Võ Sinh B']?.paymentRevision,EXAM_LEGACY_CANCELLATION_REVISION);
cases.push('legacy active receipt cancellation identity');

console.log(JSON.stringify({status:'PASS',cases},null,2));
