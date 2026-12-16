import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2]||'.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
globalThis.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};
window.__verifiedAuthContextState={uid:'admin',role:'admin',clubId:'club',generation:1,authGeneration:1,ready:true};
window.__store={clubId:'club',currentClubId:'club',currentUser:{uid:'admin'},profiles:{}};
window.classifyProfileStatus=p=>String(p?.status||'active').toLowerCase();

const mh=await import(pathToFileURL(path.join(root,'js/utils/monthlyHelpers.js')).href+'?r13a12-members=1');
const dash=await import(pathToFileURL(path.join(root,'js/modules/dashboard.js')).href+'?r13a12-members=1');
let passed=0; const pass=n=>{passed++;console.log('PASS',n)};
const months=['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'];
const profiles={
 A:{status:'active',joinDate:'10/07/2026'},
 B:{status:'active',joinedAt:'2026-08-01'},
 C:{status:'active',admissionDate:new Date('2026-08-17T00:00:00')},
 D:{status:'active',dateJoin:'2026-10-05'},
 E:{status:'active',enrollDate:'2026-12-01'},
 Q:{status:'quit',joinDate:'2026-01-01',quitDate:'15/08/2026'},
 R:{status:'quit',joinDate:'2026-02-01',stoppedAt:{toMillis:()=>Date.parse('2026-09-10T00:00:00Z')}},
 S:{status:'quit',joinDate:'2026-03-01',ngayNghi:'2026-12-20'},
};
let proj=mh.buildDashboardMemberHistory({profiles,months,classifyStatus:window.classifyProfileStatus});
assert.equal(proj.months['2026-07'].newMembers,1);pass('01 July new-member count recovered');
assert.equal(proj.months['2026-08'].newMembers,2);pass('02 August new-member count recovered');
assert.equal(proj.months['2026-10'].newMembers,1);pass('03 October new-member count recovered');
assert.equal(proj.months['2026-12'].newMembers,1);pass('04 December new-member count recovered');
assert.equal(proj.months['2026-08'].quitMembers,1);assert.equal(proj.months['2026-09'].quitMembers,1);assert.equal(proj.months['2026-12'].quitMembers,1);pass('05 historical quit-member counts recovered');
assert.equal(proj.undatedJoinProfiles,0);assert.equal(proj.undatedQuitProfiles,0);pass('06 dated fixture is complete');
assert.equal(mh.getStudentQuitMonth({quitAt:Date.parse('2026-10-02')}),'2026-10');assert.equal(mh.getStudentQuitMonth({leftDate:'02/11/2026'}),'2026-11');assert.equal(mh.getStudentQuitMonth({inactiveDate:new Date('2026-12-02')}),'2026-12');pass('07 quit date normalization supports legacy formats');
const merged=dash.mergeDashboardMemberHistoryProjection({'2026-08':{newMembers:3,quitMembers:0,coverage:{newMembers:true,quitMembers:false}}},['2026-08'],{fullProfileAuthority:true,months:{'2026-08':{newMembers:2,quitMembers:1,newComplete:true,quitComplete:true}}});
assert.equal(merged['2026-08'].newMembers,2);assert.equal(merged['2026-08'].newMembersSource,'admission-profile-authority');assert.equal(merged['2026-08'].newMembersStatsCrossCheck,'STATS_MISMATCH');assert.equal(merged['2026-08'].quitMembers,1);assert.equal(merged['2026-08'].quitMembersSource,'profiles-ram');pass('08 admission authority owns new count; stats cross-check only');
const missingQuit={...profiles,T:{status:'quit',joinDate:'2026-05-01'}};proj=mh.buildDashboardMemberHistory({profiles:missingQuit,months,classifyStatus:window.classifyProfileStatus});assert.equal(proj.undatedQuitProfiles,1);assert.equal(proj.months['2026-08'].quitComplete,false);pass('09 missing quit date remains UNKNOWN');
const missingJoin={...profiles,U:{status:'active'}};proj=mh.buildDashboardMemberHistory({profiles:missingJoin,months,classifyStatus:window.classifyProfileStatus});assert.equal(proj.undatedJoinProfiles,1);assert.equal(proj.months['2026-08'].newComplete,false);pass('10 missing join date remains UNKNOWN');
window.__store.profiles=profiles;window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,authorityClubId:'club',activeOwnerUid:'admin'});proj=dash.getDashboardMemberHistoryProjection(months);assert.equal(proj.fullProfileAuthority,true);assert.equal(proj.months['2026-08'].newMembers,2);pass('11 full profile authority enables RAM projection');
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:false,authorityServerConfirmed:false,authorityFreshness:'pending',authorityHasPendingWrites:false,authorityClubId:'club',activeOwnerUid:'admin'});proj=dash.getDashboardMemberHistoryProjection(months);assert.equal(proj.fullProfileAuthority,false);pass('12 profile authority not ready does not claim completeness');
let reads=0;window._fb_init=new Proxy({}, {get(){reads++;return()=>{reads++}}});window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,authorityClubId:'club',activeOwnerUid:'admin'});proj=dash.getDashboardMemberHistoryProjection(months);assert.equal(reads,0);pass('13 member history performs zero Firestore reads');
window.__store={clubId:'club',currentClubId:'club',currentUser:{uid:'admin'},profiles:{A:{status:'active',joinDate:'2026-12-01'},Q:{status:'quit',joinDate:'2026-01-01',quitDate:'2026-12-02'}},transactions:[],transactionCoverage:null};
window.getAppContext=()=>({clubId:'club',uid:'admin',generation:1,sessionEpoch:1,authGeneration:1});
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,fullAuthoritySnapshotCount:2,authorityClubId:'club',activeOwnerUid:'admin',authoritySessionEpoch:1,authoritySnapshotVersion:3});
window.FinanceService={getCurrentMonthProjection:()=>({complete:false}),getDashboardMonthProjection:()=>({complete:false})};
const cacheModule=await import(pathToFileURL(path.join(root,'js/core/clubStatsAutoCache.js')).href+'?r13a12-members=1');
const cacheStats=cacheModule.computeClubStatsCache('2026-12');assert.equal(cacheStats.monthlyNewMembers,1);assert.equal(cacheStats.monthlyQuitMembers,1);assert.equal(cacheStats.monthlyNewMembersComplete,true);assert.equal(cacheStats.monthlyQuitMembersComplete,true);pass('14 existing stats writer computation publishes monthly member events from same helpers');
const source=fs.readFileSync(path.join(root,'js/core/clubStatsAutoCache.js'),'utf8');assert.match(source,/members:\s*\{/);assert.match(source,/new:\s*stats\.monthlyNewMembers/);assert.match(source,/quit:\s*stats\.monthlyQuitMembers/);assert.match(source,/monthlyNewMembersComplete/);assert.match(source,/monthlyQuitMembersComplete/);pass('15 writer payload distinguishes zero from missing coverage');
const dashboardSource=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');assert.match(dashboardSource,/—<\/td>/);assert.doesNotMatch(dashboardSource,/coverage\?\.newMembers \? Number\(stats\.newMembers\) : 0/);pass('16 UNKNOWN member fields are not rendered as +0/-0');

console.log(`R13-A12 DASHBOARD MEMBER HISTORY PASS ${passed}/16`);
