import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const PROJECT_ID='demo-a9r18-r121cd';
export const FIRESTORE_HOST='127.0.0.1:8180';
export const AUTH_HOST='127.0.0.1:9099';
export const STATIC_HOST='127.0.0.1';
export const STATIC_PORT=4173;
export const CLUB_A='R121CD_CLUB_A';
export const CLUB_B='R121CD_CLUB_B';
export const PASSWORD='R121CD-Local-Only-2026!';
export const root=path.resolve(import.meta.dirname,'../..');
export const evidenceDir=path.join(root,'evidence','R121CD');
export const rawDir=path.join(evidenceDir,'raw');
export const now=()=>new Date().toISOString();
export const sha256File=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export function ensureLocalEnvironment(){
  assert.equal(process.env.GCLOUD_PROJECT,PROJECT_ID,'GCLOUD_PROJECT must be demo-a9r18-r121cd');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,FIRESTORE_HOST,'Firestore must be 127.0.0.1:8180');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,AUTH_HOST,'Auth must be 127.0.0.1:9099');
  assert(!/quanly-tst/i.test(String(process.env.GCLOUD_PROJECT||'')),'Production project token detected');
  fs.mkdirSync(rawDir,{recursive:true});
}
export function writeJson(file,data){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');}
export function readJson(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
export function result(name,status,details={}){return {name,status,...details};}
