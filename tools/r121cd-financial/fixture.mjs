import assert from 'node:assert/strict';
import fs from 'node:fs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
import {PROJECT_ID,FIRESTORE_HOST,AUTH_HOST,CLUB_A,CLUB_B,PASSWORD,ensureLocalEnvironment,writeJson,monthRange,dateForMonth,now} from './common.mjs';

ensureLocalEnvironment();
const output=process.argv[2]; assert(output,'fixture output required');
const rules=fs.readFileSync('firestore.rules','utf8');
const env=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
async function signUp(email){
  const r=await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password:PASSWORD,returnSecureToken:true})});
  const body=await r.json(); assert(r.ok,`Auth signup failed ${email}: ${JSON.stringify(body)}`); return {email,password:PASSWORD,uid:body.localId};
}
const users={
  adminA:await signUp('r121cd-admin-a@example.test'), adminB:await signUp('r121cd-admin-b@example.test'),
  coachA:await signUp('r121cd-coach-a@example.test'), coachB:await signUp('r121cd-coach-b@example.test'),
  superadmin:await signUp('r121cd-superadmin@example.test'),
};
const tuitionCases=[
  ['TUITION_DELETE_1_MONTH','2026-12',1],['TUITION_DELETE_2_MONTHS','2026-11',2],['TUITION_DELETE_3_MONTHS','2026-10',3],
  ['TUITION_DELETE_6_MONTHS','2026-07',6],['TUITION_DELETE_9_MONTHS','2026-04',9],['TUITION_DELETE_12_MONTHS','2026-01',12],
  ['TUITION_DELETE_CROSS_YEAR','2026-11',4],
].map(([id,start,count])=>({id,profileId:id,receiptId:`TX_${id}`,months:monthRange(start,count),claimSchema:'tuition-claim-v1'}));
const specialCases=[
  {id:'TUITION_DELETE_LEGACY_MONTH',profileId:'TUITION_DELETE_LEGACY_MONTH',receiptId:'TX_LEGACY_MONTH',months:['2026-12'],legacyField:'month'},
  {id:'TUITION_DELETE_LEGACY_PAYMENT_MONTH',profileId:'TUITION_DELETE_LEGACY_PAYMENT_MONTH',receiptId:'TX_LEGACY_PAYMENT',months:['2026-12'],legacyField:'paymentMonth'},
  {id:'TUITION_DELETE_LEGACY_TX_MONTH',profileId:'TUITION_DELETE_LEGACY_TX_MONTH',receiptId:'TX_LEGACY_TX',months:['2026-12'],legacyField:'txMonth'},
  {id:'TUITION_DELETE_NON_LATEST',profileId:'TUITION_DELETE_NON_LATEST',receiptId:'TX_NONLATEST_11',months:['2026-11'],seedMonths:['2026-10','2026-11','2026-12'],extraReceipts:[{id:'TX_NONLATEST_10',months:['2026-10']},{id:'TX_NONLATEST_12',months:['2026-12']}]},
  {id:'TUITION_DELETE_OVERLAPPING_COVERAGE',profileId:'TUITION_DELETE_OVERLAPPING_COVERAGE',receiptId:'TX_OVERLAP_A',months:['2026-10','2026-11','2026-12'],seedMonths:['2026-09','2026-10','2026-11','2026-12'],extraReceipts:[{id:'TX_OVERLAP_BASE',months:['2026-09']},{id:'TX_OVERLAP_B',months:['2026-12']}]},
  {id:'TUITION_DELETE_PARTIALLY_OVERLAPPED',profileId:'TUITION_DELETE_PARTIALLY_OVERLAPPED',receiptId:'TX_PARTIAL_A',months:['2026-11','2026-12'],seedMonths:['2026-10','2026-11','2026-12'],extraReceipts:[{id:'TX_PARTIAL_BASE',months:['2026-10']},{id:'TX_PARTIAL_B',months:['2026-12']}]},
];
const allTuition=[...tuitionCases,...specialCases];
function tuitionReceipt(profileId,receiptId,months,{claimSchema='',legacyField=''}={}){
  const amount=months.length*100000,base={type:'Học phí',description:profileId,studentName:profileId,profileId,branch:'CS1',amount,date:dateForMonth(months[0]),tuitionAmount:amount};
  if(claimSchema)base.tuitionClaimSchema=claimSchema;
  if(legacyField){base[legacyField]=months[0];}
  else {base.packageMonths=months.slice();base.paymentMonth=months[0];base.txMonth=months[0];}
  return base;
}
function examReceipt(profileId,id,{mixed=false,period='2026-Q4',revision='direct-payment-v1',month='2026-12'}={}){
  const examAmount=250000,ordinary=mixed?300000:0;
  const input={
    type:mixed?'Học phí + Lệ phí thi':'Lệ phí thi',
    description:profileId,
    studentName:profileId,
    profileName:profileId,
    profileId,
    branch:'CS1',
    amount:ordinary+examAmount,
    examAmount,
    packageMonths:mixed?[month]:[],
    paymentMonth:month,
    txMonth:month,
    date:dateForMonth(month),
    examPeriod:period,
    examWriteRevision:revision,
    examTitle:`Thi ${period}`,
    currentBeltAtPayment:'Đai xanh',
    examTargetBelt:'Đai đỏ',
  };
  // Firestore rejects explicit undefined fields. Pure exam receipts must omit
  // tuitionAmount entirely; mixed receipts keep the real tuition amount.
  if(mixed) input.tuitionAmount=ordinary;
  return encodeFinancialDocument(input);
}
await env.clearFirestore();
await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore(); const b=sdk.writeBatch(db);
  const userDocs=[
    [users.adminA,{role:'admin',clubId:CLUB_A,status:'active',branch:'CS1'}],[users.adminB,{role:'admin',clubId:CLUB_B,status:'active',branch:'CS1'}],
    [users.coachA,{role:'coach',clubId:CLUB_A,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']}],
    [users.coachB,{role:'coach',clubId:CLUB_B,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']}],
    [users.superadmin,{role:'super_admin',clubId:'',status:'active',branch:''}],
  ];
  for(const [u,data] of userDocs)b.set(sdk.doc(db,'users',u.uid),data);
  b.set(sdk.doc(db,'super_admins',users.superadmin.uid),{enabled:true});
  for(const cid of [CLUB_A,CLUB_B]) b.set(sdk.doc(db,'clubs',cid),{clubName:cid,accountStatus:'active',status:'active',expiryDate:'2099-12-31',examEnabled:true,examCancellationR15:'test-only'});
  b.set(sdk.doc(db,'clubs',CLUB_A,'coaches',users.coachA.uid),{role:'coach',clubId:CLUB_A,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']});
  b.set(sdk.doc(db,'clubs',CLUB_B,'coaches',users.coachB.uid),{role:'coach',clubId:CLUB_B,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']});
  for(const c of allTuition){
    const paid=c.seedMonths||c.months; const profile={profileId:c.profileId,displayName:c.profileId,status:'active',branch:'CS1',tuitionFee:100000,paidMonths:paid.slice(),paidUntil:paid[paid.length-1]||'',tuitionMutationRevision:`SEED_${c.id}`};
    b.set(sdk.doc(db,'clubs',CLUB_A,'profiles',c.profileId),profile);
    const raw=tuitionReceipt(c.profileId,c.receiptId,c.months,c); b.set(sdk.doc(db,'clubs',CLUB_A,'transactions',c.receiptId),raw);
    if(c.claimSchema==='tuition-claim-v1') for(const m of c.months)b.set(sdk.doc(db,'clubs',CLUB_A,'tuitionClaims',`${c.profileId}__${m}`),{receiptId:c.receiptId,profileDocId:c.profileId,profileId:c.profileId,month:m,amount:raw.amount,branch:'CS1',schema:'tuition-claim-v1'});
    for(const x of c.extraReceipts||[])b.set(sdk.doc(db,'clubs',CLUB_A,'transactions',x.id),tuitionReceipt(c.profileId,x.id,x.months,{}));
  }
  const examCases=[
    ['EXAM_PURE','EXAM_TX_PURE',false,'2026-Q4'],['EXAM_MIXED','EXAM_TX_MIXED',true,'2026-Q4'],['EXAM_ROLLOVER','EXAM_TX_ROLLOVER',false,'2026-Q4'],
    ['EXAM_HISTORICAL','EXAM_TX_HIST',false,'2026-Q3'],['EXAM_DUPLICATE','EXAM_TX_DUP',false,'2026-Q4'],['EXAM_CONCURRENT','EXAM_TX_CONC',false,'2026-Q4'],['EXAM_RECOLLECT','EXAM_TX_RECOLLECT',false,'2026-Q4'],
  ];
  for(const [pid,rid,mixed,period] of examCases){
    b.set(sdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1',paidUntil:mixed?'2026-12':'',paidMonths:mixed?['2026-12']:[],tuitionMutationRevision:`EXAM_${pid}`});
    b.set(sdk.doc(db,'clubs',CLUB_A,'transactions',rid),examReceipt(pid,rid,{mixed,period,month:period==='2026-Q3'?'2026-09':'2026-12'}));
    b.set(sdk.doc(db,'clubs',CLUB_A,'examObligations',period,'participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});
  }
  b.set(sdk.doc(db,'clubs',CLUB_A,'settings','exam_export_checkpoint_r15'),{schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp()});
  await b.commit();
});
const fixture={projectId:PROJECT_ID,firestoreHost:FIRESTORE_HOST,authHost:AUTH_HOST,clubA:CLUB_A,clubB:CLUB_B,users,tuitionCases:allTuition.map(c=>({id:c.id,profileId:c.profileId,receiptId:c.receiptId,months:c.months,seedMonths:c.seedMonths||c.months,claimSchema:c.claimSchema||'',legacyField:c.legacyField||'',extraReceipts:c.extraReceipts||[]})),examCases:{pure:{profileId:'EXAM_PURE',receiptId:'EXAM_TX_PURE',period:'2026-Q4'},mixed:{profileId:'EXAM_MIXED',receiptId:'EXAM_TX_MIXED',period:'2026-Q4'},rollover:{profileId:'EXAM_ROLLOVER',receiptId:'EXAM_TX_ROLLOVER',period:'2026-Q4'},historical:{profileId:'EXAM_HISTORICAL',receiptId:'EXAM_TX_HIST',period:'2026-Q3'},duplicate:{profileId:'EXAM_DUPLICATE',receiptId:'EXAM_TX_DUP',period:'2026-Q4'},concurrent:{profileId:'EXAM_CONCURRENT',receiptId:'EXAM_TX_CONC',period:'2026-Q4'},recollect:{profileId:'EXAM_RECOLLECT',receiptId:'EXAM_TX_RECOLLECT',period:'2026-Q4'}},createdAt:now()};
writeJson(output,fixture); console.log(JSON.stringify({status:'PASS',profiles:allTuition.length+7,users:Object.fromEntries(Object.entries(users).map(([k,v])=>[k,v.uid]))},null,2));
await env.cleanup();
