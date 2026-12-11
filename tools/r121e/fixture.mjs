import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
import {PROJECT_ID,AUTH_HOST,PASSWORD,root,ensureLocalEnvironment,writeJson,now} from './common.mjs';

ensureLocalEnvironment();
const output=process.argv[2]||path.join(root,'evidence/R121E/R121E_FIXTURE.json');
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
const env=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});

async function signUp(label){
  const suffix=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  const email=`${label.toLowerCase()}-${suffix}@example.test`;
  const r=await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({email,password:PASSWORD,returnSecureToken:true})
  });
  const body=await r.json();
  assert(r.ok,`Auth Emulator signup failed: ${JSON.stringify(body)}`);
  return {label,email,password:PASSWORD,uid:body.localId};
}

const scales=[100,500,1000,1500];
const admins={};
for(const n of scales)admins[n]=await signUp(`perfAdmin${n}`);
const coach=await signUp('perfCoach1500');

await env.clearFirestore();

async function ownerWrite(ops){
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    for(let i=0;i<ops.length;i+=400){
      const b=sdk.writeBatch(db);
      for(const op of ops.slice(i,i+400)){
        const ref=sdk.doc(db,...op.path);
        if(op.kind==='delete')b.delete(ref);
        else b.set(ref,op.data,op.options||{});
      }
      await b.commit();
    }
  });
}

const ops=[];
const clubIds={};
for(const n of scales){
  const clubId=`R121E_SCALE_${n}`;
  clubIds[n]=clubId;
  ops.push({path:['clubs',clubId],data:{clubName:`R121E Scale ${n}`,accountStatus:'active',expiryDate:'2099-12-31',createdAt:now(),examEnabled:true}});
  ops.push({path:['clubs',clubId,'settings','main_config'],data:{branchCount:2,branchNames:['CS1','CS2'],location:'Local Performance Test',bankId:'',accountNo:'',accountName:''}});
  ops.push({path:['users',admins[n].uid],data:{email:admins[n].email,role:'admin',clubId,status:'active',branch:'CS1'}});

  for(let i=1;i<=n;i++){
    const id=`Perf Student ${String(i).padStart(4,'0')}`;
    const branch=i%2?'CS1':'CS2';
    const paidUntil=i%4===0?'2026-12':(i%3===0?'2026-11':'2026-10');
    const paidMonths=paidUntil==='2026-12'?['2026-10','2026-11','2026-12']:[paidUntil];
    ops.push({path:['clubs',clubId,'profiles',id],data:{
      profileId:id,displayName:id,fullName:id,status:'active',branch,
      belt:i%5===0?'Đai vàng - Cấp 7':'Đai trắng - Cấp 10',
      paidUntil,paidMonths,tuitionFee:100000,
      searchName:id.toLowerCase(),searchPhone:`090${String(i).padStart(7,'0')}`.slice(0,10),
      tuitionMutationRevision:'r121e-seed'
    }});
  }
}

const bigClub=clubIds[1500];
const av='r121e-assignment-v1';
const coachData={email:coach.email,role:'coach',clubId:bigClub,status:'active',branch:'CS1',coachBranch:'CS1',defaultBranch:'CS1',primaryCoachBranch:'CS1',allowedBranches:['CS1','CS2'],assignmentVersion:av};
ops.push({path:['users',coach.uid],data:coachData});
ops.push({path:['clubs',bigClub,'coaches',coach.uid],data:coachData});

// Current-month financial rows for the large-club tab/read baseline.
for(let i=1;i<=240;i++){
  const profileId=`Perf Student ${String(i).padStart(4,'0')}`;
  ops.push({path:['clubs',bigClub,'transactions',`TX_TUITION_${String(i).padStart(4,'0')}`],data:{
    type:'Học phí',description:profileId,studentName:profileId,profileId,
    branch:i%2?'CS1':'CS2',amount:100000,tuitionAmount:100000,
    date:'2026-12-10',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12']
  }});
}
for(let i=1;i<=120;i++){
  ops.push({path:['clubs',bigClub,'inventory',`INV_${String(i).padStart(4,'0')}`],data:{
    type:'Nhập kho',category:i%2?'Võ phục':'Bảo hộ',size:['S','M','L','XL'][i%4],
    qty:5+(i%7),amount:300000+(i%5)*50000,branch:i%2?'CS1':'CS2',date:'2026-12-10'
  }});
}

// Current-quarter exam data for real Exam rendering/export cost.
ops.push({path:['clubs',bigClub,'examObligations','2026-Q4'],data:{
  schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',phase:'ACTIVE',
  period:'2026-Q4',revision:'r121e-q4-cert-v1',unresolved:0,blockedProfiles:{},historyDigest:'b'.repeat(64)
}});
for(let i=1;i<=100;i++){
  const profileId=`Perf Student ${String(i).padStart(4,'0')}`;
  const receiptId=`TX_EXAM_${String(i).padStart(4,'0')}`;
  ops.push({path:['clubs',bigClub,'transactions',receiptId],data:encodeFinancialDocument({
    type:'Lệ phí thi',description:profileId,studentName:profileId,profileName:profileId,profileId,
    branch:i%2?'CS1':'CS2',amount:250000,examAmount:250000,date:'2026-12-10',
    txMonth:'2026-12',paymentMonth:'2026-12',examPeriod:'2026-Q4',
    examWriteRevision:'direct-payment-v1',examTitle:'R121E Q4',
    currentBeltAtPayment:'Đai trắng - Cấp 10',examTargetBelt:'Đai vàng - Cấp 7'
  })});
  ops.push({path:['clubs',bigClub,'examObligations','2026-Q4','participants',profileId],data:{
    receiptId,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'
  }});
}

await ownerWrite(ops);
await env.cleanup();

const result={
  projectId:PROJECT_ID,scales,clubIds,admins,coach,
  largeClubId:bigClub,assignmentVersion:av,
  seeded:{profiles:scales.reduce((a,b)=>a+b,0),largeClubTransactions:340,largeClubInventory:120,largeClubExamParticipants:100},
  createdAt:now()
};
writeJson(output,result);
console.log(JSON.stringify({status:'PASS',...result.seeded,clubIds},null,2));
