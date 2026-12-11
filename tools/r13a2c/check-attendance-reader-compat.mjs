#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.cwd();
globalThis.window=globalThis;
globalThis.document={getElementById(id){return elements.get(id)||null;}};
globalThis.alert=()=>{};
globalThis.showToast=()=>{};
const elements=new Map([
  ['att_month',{value:'2026-06'}],['att_month_branch',{value:'CS1'}],['toastMessage',{classList:{remove(){}}}],
]);
const report=await import(pathToFileURL(path.join(root,'js/modules/reports/attendanceExcelReport.js')).href+'?r13a2c='+Date.now());
const READER='qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029';
const APP='a9r18-r15-1-finance-delete-rules-r11-20261208';
const makeRows=(items=[])=>Object.assign(items,{pageCount:1,trustSummary:{serverVerified:true}});
const resetAdmin=()=>{
  globalThis.APP_BUILD_VERSION=APP;
  globalThis.userRole='admin';
  const db={};
  globalThis.__store={db,clubId:'club-a',currentClubId:'club-a',currentUser:{uid:'admin-1'},profiles:{}};
  globalThis.__verifiedAuthContextState={uid:'admin-1',role:'admin',clubId:'club-a',ready:true,generation:1,branchGeneration:1,assignmentVersion:1,allowedBranches:['CS1'],activeBranch:'CS1',coachBranch:'',branchSelectionPending:false,sessionEpoch:1,authGeneration:1};
  return db;
};
const owner=(over={})=>({buildTag:READER,authority:'history-authority-test',readMonth:async()=>makeRows([]),...over});
const expectDeny=async(label,fn,code)=>{let err;try{await fn();}catch(e){err=e;}assert.ok(err,label+' must deny');if(code)assert.equal(err.code,code,label+' code');};
const pass=[]; const ok=(name)=>{pass.push(name);console.log('PASS',name)};

// T1/T2: release identity is intentionally different from reader capability.
{
 const db=resetAdmin(); assert.notEqual(APP,READER); const o=owner({readMonth:async()=>makeRows([{id:'a',data:{profileId:'p1',status:1,branch:'CS1'}}])});
 globalThis.AttendanceModule={getHistoryReadOwner:()=>o};
 const r=await report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'});
 assert.equal(r.items.length,1); ok('T1 different application release + valid reader ACCEPT'); ok('T2 exact valid reader capability PASS');
}
{
 const db=resetAdmin(); globalThis.AttendanceModule={getHistoryReadOwner:()=>owner({buildTag:'wrong-reader'})};
 await expectDeny('T3',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'}),'attendance/reload-required'); ok('T3 wrong reader capability DENY');
}
{
 const db=resetAdmin(); globalThis.AttendanceModule={getHistoryReadOwner:()=>null};
 await expectDeny('T4',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'}),'attendance/reload-required'); ok('T4 missing reader DENY');
}
{
 const db=resetAdmin(); globalThis.AttendanceModule={getHistoryReadOwner:()=>owner({readMonth:null})};
 await expectDeny('T5',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'}),'attendance/reload-required'); ok('T5 missing readMonth DENY');
}
{
 const db=resetAdmin(); globalThis.AttendanceModule={getHistoryReadOwner:()=>owner({authority:''})};
 await expectDeny('T6',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'}),'attendance/reload-required'); ok('T6 invalid authority DENY');
}
{
 const db=resetAdmin(); const a=owner(),b=owner(); let calls=0; globalThis.AttendanceModule={getHistoryReadOwner:()=>++calls===1?a:b};
 await expectDeny('T7',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'}),'attendance/reload-required'); ok('T7 reader change mid-flight DENY');
}
{
 const db=resetAdmin(); const o=owner({readMonth:async()=>{globalThis.__store.clubId='club-b';return makeRows([])}}); globalThis.AttendanceModule={getHistoryReadOwner:()=>o};
 await expectDeny('T8',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'})); ok('T8 club change mid-flight DENY');
}
{
 const db=resetAdmin(); globalThis.userRole='coach'; globalThis.__verifiedAuthContextState={...globalThis.__verifiedAuthContextState,role:'coach',coachBranch:'CS1',activeBranch:'CS1',allowedBranches:['CS1']};
 const o=owner({readMonth:async()=>{globalThis.__verifiedAuthContextState={...globalThis.__verifiedAuthContextState,coachBranch:'CS2',activeBranch:'CS2',allowedBranches:['CS2'],branchGeneration:2};return makeRows([])}}); globalThis.AttendanceModule={getHistoryReadOwner:()=>o};
 await expectDeny('T9',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'})); ok('T9 coach branch change DENY');
}
{
 const db=resetAdmin(); const o=owner({readMonth:async()=>{globalThis.__verifiedAuthContextState={...globalThis.__verifiedAuthContextState,uid:'admin-2',authGeneration:2};globalThis.__store.currentUser={uid:'admin-2'};return makeRows([])}}); globalThis.AttendanceModule={getHistoryReadOwner:()=>o};
 await expectDeny('T10',()=>report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'})); ok('T10 auth principal change DENY');
}
{
 resetAdmin(); globalThis.userRole='viewer'; let xlsx=false; globalThis.ensureXlsxReady=async()=>{xlsx=true}; globalThis.AttendanceModule={getHistoryReadOwner:()=>owner()};
 await report.exportAttendanceExcel(); assert.equal(xlsx,false); ok('T11 viewer denied before XLSX/read');
}
// T12: actual AttendanceService pagination path, stable document-id order and no truncation/duplicates.
{
 const db=resetAdmin(); const total=2501; const docs=Array.from({length:total},(_,i)=>({id:'att-'+String(i).padStart(5,'0'),data:()=>({month:'2026-06',profileId:'p'+i,status:1,branch:'CS1'})}));
 globalThis._fb_init={collection:(...args)=>({args}),query:(ref,...constraints)=>({ref,constraints}),where:(...args)=>({kind:'where',args}),orderBy:(...args)=>({kind:'orderBy',args}),documentId:()=>'__name__',limit:size=>({kind:'limit',size}),startAfter:cursor=>({kind:'startAfter',cursor}),getDocs:async q=>{let out=docs.filter(d=>q.constraints.filter(c=>c.kind==='where').every(c=>{const [f,op,v]=c.args,a=d.data()[f];return op==='in'?v.includes(a):a===v}));const c=q.constraints.find(x=>x.kind==='startAfter');if(c)out=out.filter(d=>d.id>c.cursor.id);const l=q.constraints.find(x=>x.kind==='limit');if(l)out=out.slice(0,l.size);return{docs:out,metadata:{fromCache:false,hasPendingWrites:false}};}};
 const service=await import(pathToFileURL(path.join(root,'js/services/attendance.service.js')).href+'?r13a2c='+Date.now());
 globalThis.AttendanceModule={getHistoryReadOwner:()=>service.AttendanceHistoryReadOwner};
 const r=await report.loadAttendanceMonthPaginated({db,clubId:'club-a',month:'2026-06',branch:'CS1'});
 assert.equal(r.items.length,total); assert.equal(new Set(r.items.map(x=>x.id)).size,total); assert.equal(r.pages,3); assert.equal(r.truncated,false); ok('T12 pagination integrity PASS');
}
console.log(`RESULT ${pass.length}/12 PASS`);
