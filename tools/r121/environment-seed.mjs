import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';

const output=process.argv[2];
assert(output,'output fixture path required');
const projectId=process.env.GCLOUD_PROJECT||'';
const fsHost=process.env.FIRESTORE_EMULATOR_HOST||'';
const authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST||'';
assert.match(projectId,/^demo-[a-z0-9-]+$/i);
assert.equal(fsHost,'127.0.0.1:8180');
assert.equal(authHost,'127.0.0.1:9099');
const rules=fs.readFileSync('firestore.rules','utf8');
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8180,rules}});
const suffix=Date.now().toString(36);
const password='R121-Local-Only-2026!';
async function signUp(prefix){
  const email=`${prefix}-${suffix}@example.test`;
  const r=await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),
  });
  const body=await r.json();
  assert(r.ok,`Auth Emulator signUp failed: ${JSON.stringify(body)}`);
  return {email,password,uid:body.localId};
}
const admin=await signUp('admin-r121');
const coach=await signUp('coach-r121');
const clubId='demo-r121-club';
await env.clearFirestore();
await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore(),b=sdk.writeBatch(db);
  b.set(sdk.doc(db,'users',admin.uid),{role:'admin',clubId,status:'active',branch:'CS1'});
  b.set(sdk.doc(db,'users',coach.uid),{role:'coach',clubId,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']});
  b.set(sdk.doc(db,'clubs',clubId),{clubName:'R12.1 Local Smoke',accountStatus:'active',expiryDate:'2099-12-31',examEnabled:true});
  b.set(sdk.doc(db,'clubs',clubId,'coaches',coach.uid),{role:'coach',clubId,status:'active',branch:'CS1',coachBranch:'CS1',allowedBranches:['CS1']});
  b.set(sdk.doc(db,'clubs',clubId,'profiles','R121 Smoke Student'),{profileId:'r121-smoke',displayName:'R121 Smoke Student',status:'active',branch:'CS1',paidUntil:'2026-10',paidMonths:['2026-10'],tuitionMutationRevision:'seed'});
  await b.commit();
});
await env.cleanup();
const fixture={projectId,firestoreHost:fsHost,authHost,clubId,profileDocId:'R121 Smoke Student',admin,coach,createdAt:new Date().toISOString()};
fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});
fs.writeFileSync(output,JSON.stringify(fixture,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',projectId,clubId,adminUid:admin.uid,coachUid:coach.uid},null,2));
