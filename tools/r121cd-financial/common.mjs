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
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,FIRESTORE_HOST,'Firestore must be localhost:8180');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,AUTH_HOST,'Auth must be localhost:9099');
  assert(!/quanly-tst/i.test(JSON.stringify(process.env)),'Production project token detected in environment');
  fs.mkdirSync(rawDir,{recursive:true});
}
export function writeJson(file,data){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');}
export function readJson(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
export function result(name,status,details={}){return {name,status,...details};}
export function monthRange(start,count){let [y,m]=start.split('-').map(Number);const out=[];for(let i=0;i<count;i++){out.push(`${y}-${String(m).padStart(2,'0')}`);if(++m===13){m=1;y++;}}return out;}
export function dateForMonth(month,day='08'){return `${month}-${day}`;}
export function continuousPaidUntil(months){const s=[...new Set(months)].sort();if(!s.length)return '';let prev=s[0];let end=prev;for(let i=1;i<s.length;i++){const [y,m]=prev.split('-').map(Number),d=new Date(Date.UTC(y,m,1));const next=d.toISOString().slice(0,7);if(s[i]!==next)break;end=s[i];prev=s[i];}return end;}
