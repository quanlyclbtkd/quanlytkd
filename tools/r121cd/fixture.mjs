import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
import {PROJECT_ID,AUTH_HOST,CLUB_A,CLUB_B,PASSWORD,root,ensureLocalEnvironment,writeJson,now} from './common.mjs';
ensureLocalEnvironment();
const output=process.argv[2]||path.join(root,'evidence/R121CD/R121CD_FIXTURE.json');
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
const env=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
async function signUp(label,emailOverride=''){
  const suffix=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const email=emailOverride||`${label.toLowerCase()}-${suffix}@example.test`;
  const r=await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password:PASSWORD,returnSecureToken:true})});
  const body=await r.json(); assert(r.ok,`Auth Emulator signup failed: ${JSON.stringify(body)}`);
  return {label,email,password:PASSWORD,uid:body.localId};
}
const users={
  adminA:await signUp('adminA'), adminB:await signUp('adminB'),
  coachA:await signUp('coachA'), coachB:await signUp('coachB'),
  superAdmin:await signUp('superAdmin','admin@tstquynhon.com'),
};
const av='r121cd-assignment-20261210-v1';
await env.clearFirestore();
await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore(),b=sdk.writeBatch(db);
  const club=(id,name)=>({clubName:name,accountStatus:'active',expiryDate:'2099-12-31',createdAt:now(),examEnabled:true});
  b.set(sdk.doc(db,'clubs',CLUB_A),club(CLUB_A,'R121CD Club A'));
  b.set(sdk.doc(db,'clubs',CLUB_B),club(CLUB_B,'R121CD Club B'));
  b.set(sdk.doc(db,'clubs',CLUB_A,'settings','main_config'),{branchCount:2,branchNames:['CS1','CS2'],location:'Local Test',bankId:'',accountNo:'',accountName:''});
  b.set(sdk.doc(db,'clubs',CLUB_B,'settings','main_config'),{branchCount:2,branchNames:['CS1','CS2'],location:'Local Test',bankId:'',accountNo:'',accountName:''});
  b.set(sdk.doc(db,'users',users.adminA.uid),{email:users.adminA.email,role:'admin',clubId:CLUB_A,status:'active',branch:'CS1'});
  b.set(sdk.doc(db,'users',users.adminB.uid),{email:users.adminB.email,role:'admin',clubId:CLUB_B,status:'active',branch:'CS1'});
  for(const [key,cid,primary] of [['coachA',CLUB_A,'CS1'],['coachB',CLUB_B,'CS1']]){
    const u=users[key]; const data={email:u.email,role:'coach',clubId:cid,status:'active',branch:primary,coachBranch:primary,defaultBranch:primary,primaryCoachBranch:primary,allowedBranches:['CS1','CS2'],assignmentVersion:av};
    b.set(sdk.doc(db,'users',u.uid),data); b.set(sdk.doc(db,'clubs',cid,'coaches',u.uid),data);
  }
  b.set(sdk.doc(db,'users',users.superAdmin.uid),{email:users.superAdmin.email,role:'super_admin',clubId:'',status:'active'});
  b.set(sdk.doc(db,'super_admins',users.superAdmin.uid),{enabled:true,email:users.superAdmin.email,createdAt:Date.now(),source:'bootstrap-email-v1'});
  const profiles=[
    ['Admin Student A1',CLUB_A,'CS1','2026-10'],['Admin Student A2',CLUB_A,'CS2','2026-11'],['Coach Student A1',CLUB_A,'CS1','2026-10'],
    ['Coach Student A2',CLUB_A,'CS2','2026-10'],['Admin Student B1',CLUB_B,'CS1','2026-10']
  ];
  for(const [name,cid,branch,paidUntil] of profiles)b.set(sdk.doc(db,'clubs',cid,'profiles',name),{profileId:name,displayName:name,status:'active',branch,belt:name.includes('A2')?'Đai vàng - Cấp 7':'Đai trắng - Cấp 10',paidUntil,paidMonths:[paidUntil],tuitionFee:100000,tuitionMutationRevision:'r121cd-seed'});
  b.set(sdk.doc(db,'clubs',CLUB_A,'inventory','INV_A'),{type:'Nhập kho',category:'Võ phục',size:'M',qty:5,amount:500000,branch:'CS1',date:'2026-12-10'});
  // Synthetic current-month tuition receipt: keeps November debt visible while
  // providing a real December financial row for Dashboard regression.
  b.set(sdk.doc(db,'clubs',CLUB_A,'profiles','Admin Student A1'),{paidUntil:'2026-10',paidMonths:['2026-10','2026-12']},{merge:true});
  b.set(sdk.doc(db,'clubs',CLUB_A,'transactions','TX_CD_TUITION_A1'),{
    type:'Học phí',description:'Admin Student A1',studentName:'Admin Student A1',profileId:'Admin Student A1',branch:'CS1',
    amount:100000,tuitionAmount:100000,date:'2026-12-10',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12'],tuitionClaimSchema:'tuition-claim-v1'
  });
  b.set(sdk.doc(db,'clubs',CLUB_A,'tuitionClaims','Admin Student A1__2026-12'),{receiptId:'TX_CD_TUITION_A1',profileDocId:'Admin Student A1',profileId:'Admin Student A1',month:'2026-12',amount:100000,branch:'CS1',schema:'tuition-claim-v1'});
  // One verified-shape current-quarter receipt for Exam list/report rendering.
  b.set(sdk.doc(db,'clubs',CLUB_A,'transactions','TX_CD_EXAM_A2'),encodeFinancialDocument({
    type:'Lệ phí thi',description:'Admin Student A2',studentName:'Admin Student A2',profileName:'Admin Student A2',profileId:'Admin Student A2',branch:'CS2',
    amount:250000,examAmount:250000,date:'2026-12-10',txMonth:'2026-12',paymentMonth:'2026-12',examPeriod:'2026-Q4',examWriteRevision:'direct-payment-v1',examTitle:'R121CD Q4',currentBeltAtPayment:'Đai vàng - Cấp 7',examTargetBelt:'Đai xanh lá - Cấp 6'
  }));
  // Canonical current-quarter certificate. The browser regression expects the
  // registered-list export to become available only after the quarter is fully
  // verified. Without this parent certificate, the real UI correctly remains
  // PARTIAL and keeps #examPaidExport disabled.
  b.set(sdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4'),{
    schema:'trusted-exam-quarter-v2',
    financialSchema:'typed-payment-parts-v2',
    phase:'ACTIVE',
    period:'2026-Q4',
    revision:'r121cd-q4-cert-v1',
    unresolved:0,
    blockedProfiles:{},
    historyDigest:'a'.repeat(64)
  });
  b.set(sdk.doc(db,'clubs',CLUB_A,'examObligations','2026-Q4','participants','Admin Student A2'),{receiptId:'TX_CD_EXAM_A2',amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});
  await b.commit();
});
await env.cleanup();
const fixture={projectId:PROJECT_ID,clubA:CLUB_A,clubB:CLUB_B,users,assignmentVersion:av,createdAt:now()};
writeJson(output,fixture); console.log(JSON.stringify({status:'PASS',projectId:PROJECT_ID,clubA:CLUB_A,clubB:CLUB_B,uids:Object.fromEntries(Object.entries(users).map(([k,v])=>[k,v.uid]))},null,2));
