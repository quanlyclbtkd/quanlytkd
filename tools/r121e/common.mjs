import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const PROJECT_ID='demo-a9r18-r121e';
export const FIRESTORE_HOST='127.0.0.1:8180';
export const AUTH_HOST='127.0.0.1:9099';
export const STATIC_HOST='127.0.0.1';
export const STATIC_PORT=4173;
export const PASSWORD='R121E-Local-Only-2026!';
export const root=path.resolve(import.meta.dirname,'../..');
export const evidenceDir=path.join(root,'evidence','R121E');
export const rawDir=path.join(evidenceDir,'raw');
export const now=()=>new Date().toISOString();

export const sha256File=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function ensureLocalEnvironment(){
  assert.equal(process.env.GCLOUD_PROJECT,PROJECT_ID,'GCLOUD_PROJECT must be demo-a9r18-r121e');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,FIRESTORE_HOST,'Firestore must be 127.0.0.1:8180');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,AUTH_HOST,'Auth must be 127.0.0.1:9099');
  const tokens=[process.env.GCLOUD_PROJECT,process.env.FIREBASE_PROJECT_ID,root].join(' ');
  assert(!/quanly-tst/i.test(tokens),'Production project token detected');
  fs.mkdirSync(rawDir,{recursive:true});
}
export function writeJson(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
}
export function readJson(file){
  // Windows PowerShell 5.1 Set-Content -Encoding UTF8 writes a UTF-8 BOM.
  // JSON.parse does not accept U+FEFF at the beginning of the string, so
  // normalize only that optional marker before parsing. JSON semantics remain unchanged.
  const text=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  return JSON.parse(text);
}
export function percentile(values,p){
  const a=values.filter(Number.isFinite).slice().sort((x,y)=>x-y);
  if(!a.length)return null;
  const idx=(a.length-1)*p;
  const lo=Math.floor(idx),hi=Math.ceil(idx);
  if(lo===hi)return a[lo];
  return a[lo]+(a[hi]-a[lo])*(idx-lo);
}
export function summarize(values){
  const a=values.filter(Number.isFinite);
  if(!a.length)return {n:0,min:null,median:null,p90:null,p95:null,max:null,avg:null};
  const sum=a.reduce((x,y)=>x+y,0);
  return {
    n:a.length,
    min:Math.round(Math.min(...a)),
    median:Math.round(percentile(a,0.5)),
    p90:Math.round(percentile(a,0.9)),
    p95:Math.round(percentile(a,0.95)),
    max:Math.round(Math.max(...a)),
    avg:Math.round(sum/a.length)
  };
}
