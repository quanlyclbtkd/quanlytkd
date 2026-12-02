import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {buildImportGraph} from '../v11r2/import-graph.mjs';

const root=path.resolve(process.argv[2]??process.cwd());
const resultPath=process.argv[3];
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const moduleFor=name=>import(pathToFileURL(path.join(root,name.split('?')[0])).href+
    (name.includes('?')?'?'+name.split('?')[1]:''));
const sha=text=>createHash('sha256').update(text).digest('hex');
const {parse}=await moduleFor('tools/v11r2/vendor/acorn.mjs');
const {installVerifiedAdmin}=await moduleFor('tools/current-release-contract-adjudication-r1/synthetic-authority.mjs');
const cover='js/core/debtProfileReadBoundary.js';
const canonical='js/core/tuitionDebtCanonical.js';
const formatter='js/ui/render/computation/studentsRenderer.js';
const invalidation='js/ui/render/renderInvalidation.js';
const island='js/ui/render/renderStudents.js';
const importGraph=buildImportGraph(root);
const canonicalUrl=(from,to)=>{
    const edges=importGraph.edges.filter(edge=>edge.from===from&&edge.to===to);
    assert.equal(edges.length,1,to);
    const parsed=new URL(edges[0].url,'https://fixture.invalid/'+from);
    return parsed.pathname.slice(1)+parsed.search;
};
const names=['getDebtOverdueFilterValue','bindDebtOverdueFilter','ensureDebtProfilesReady',
    'loadMoreDebtRows','preserveScrollDuringListUpdate'];
const source=read('js/modules/students.js');
const ast=parse(source,{ecmaVersion:'latest',sourceType:'module'});
const exactFunctions=Object.fromEntries(names.map(name=>{
    const entries=ast.body.filter(statement=>statement.expression?.type==='AssignmentExpression'&&
        statement.expression.left.object?.name==='window'&&statement.expression.left.property?.name===name);
    assert.equal(entries.length,1,name);
    return [name,source.slice(entries[0].start,entries[0].end)];
}));
const app=read('app.js');
const from=app.indexOf('    function addMonthsToYYYYMM(');
const until=app.indexOf('    // Phase 4K-5M — formatTuitionMonthList',from);
assert(from>=0&&until>from);
const realMonthAdapter=app.slice(from,until);
const months='2026-10';
const sampleIds=['fixture-one','fixture-two','fixture-three','fixture-four','fixture-exempt','fixture-quit','fixture-paid'];
const profiles=Object.fromEntries(sampleIds.map((id,i)=>[id,{
    name:id, profileId:id, status:i===5?'quit':'active', branch:i===1||i===3?'CS2':'CS1', feeExempt:i===4, tuitionFee:100000,
    admissionDate:'2026-02-01', paidUntil:['2026-09','2026-08','2026-07','2026-06','2026-05','2026-04','2026-10'][i],
}]));
const element=new EventTarget();
element.value='all';
const elements={
    debtOverdueFilter:element,filterMonth:{value:months},filterBranch:{value:'all'},searchInput:{value:''},
    debtList:{html:'',replaceChildren(content=''){this.html=content;}},
};
let activeTab='debt';
const document={
    getElementById:key=>elements[key]??null,
    querySelector:query=>query==='.tab-content.active'?{id:'tab_'+activeTab}:null,
    createElement:tag=>{
        assert.equal(tag,'template');
        return {html:'',set innerHTML(value){this.html=value;},get content(){return this.html;}};
    },
};
const info={staticSampleIDs:sampleIds, sdkReads:[],sdkWrites:[],sdkListeners:[],backgroundMetadataUpdates:0,
    invalidations:[],renderCalls:0};
const sdkGroups={sdkReads:['getDoc','getDocs','getCountFromServer'],sdkWrites:['addDoc','setDoc','updateDoc','deleteDoc','runTransaction','writeBatch'],
    sdkListeners:['onSnapshot']};
const w={location:{hostname:'fixture.invalid'}, getCurrentActiveTabId:()=>activeTab,
    scrollY:160,scrollTo:({top})=>{w.scrollY=top;},
    __store:{selectedMonth:months,profiles,clubConfig:{branchCount:2},_dataVersion:0,transactions:[]},
    studentProfileStore:{quitComplete:true,version:1},PerformanceMonitor:{record(){}},
    _fb_init:Object.fromEntries(Object.entries(sdkGroups).flatMap(([key,names])=>names.map(name=>{
        return [name,()=>{info[key].push(name);throw Error('Unexpected action-owned Firebase operation '+name);}];
    }))),
};
const {state,store}=installVerifiedAdmin(w,{uid:'fixture-uid',clubId:'fixture-club',generation:7});
const listener={activeListenerMounted:true,activeListenerFailed:false,activeListenerKey:'students:profiles:active:fixture-club:admin',
    authorityClubId:'fixture-club',fullAuthoritySnapshotSeen:false,fullAuthoritySnapshotCount:0,fullAuthorityComplete:false,
    authorityServerConfirmed:false,authorityFreshness:'cache',authorityHasPendingWrites:false,authoritySessionEpoch:7,
    activeOwnerUid:'fixture-uid',role:'admin',lastProfilesMode:'full-profiles-authoritative',quitComplete:true};
w.getProfilesListenerMetrics=()=>({...listener});
w.hasListener=key=>key===listener.activeListenerKey;
w.getProfileStatusConfig=()=>({activeQueryValues:['active','trial'],quitQueryValues:['quit']});
w.loadFullProfilesFallback=()=>{info.sdkReads.push('unexpected-fallback');throw Error('Competing Debt profile scan');};
const rafs=[];
Object.assign(globalThis,{window:w,document,requestAnimationFrame:fn=>{rafs.push(fn);return rafs.length;},cancelAnimationFrame(){}});
const tick=()=>{
    for(let step=0;rafs.length;step++){
        assert(step<30,'Unexpected repeated render loop');
        rafs.shift()(0);
    }
};
const {classifyProfileStatus}=await moduleFor('js/data/profileStatusConfig.js');
w.classifyProfileStatus=classifyProfileStatus;
const sandbox=vm.createContext({window:w,document,console,setTimeout,clearTimeout,
    requestAnimationFrame:callback=>rafs.push(callback),alert:()=>{throw Error('Unexpected alert');}});
vm.runInContext(read(canonical),sandbox,{filename:canonical});
vm.runInContext(realMonthAdapter,sandbox,{filename:'app-debt-month-adapter'});
vm.runInContext(read(cover),sandbox,{filename:cover});
for(const code of Object.values(exactFunctions))vm.runInContext(code,sandbox);
const boundary=w.DebtProfileReadBoundary;
w.loadAllProfilesForDebt=reason=>boundary.ensureDebtProfileCoverage(reason);
const {invalidateList}=await moduleFor(canonicalUrl('js/main.js',invalidation));
const {registerRender}=await moduleFor('js/ui/render/renderRegistry.js');
const {renderDebtIsland}=await moduleFor(canonicalUrl('js/main.js',island));
const renderer=await moduleFor(canonicalUrl(island,formatter));
w.invalidateList=(key,reason)=>{info.invalidations.push({key,reason});return invalidateList(key,reason);};
registerRender('students.debtList',()=>{info.renderCalls++;renderDebtIsland();});
const rowIds=html=>[...html.matchAll(/data-debt-id="([^"]+)"/g)].map(hit=>hit[1]);
const moment=()=>{
    const html=elements.debtList.html;
    const summary=renderer.getStudentsSummary();
    return {html,rowIds:rowIds(html),summary:summary?{debtCount:summary.debtCount,totalDebtEst:summary.totalDebtEst,
        debtSummaryPending:summary.debtSummaryPending,debtSummaryFresh:summary.debtSummaryFresh,branchMemberStats:summary.branchMemberStats}:null};
};

const beforeCoverage=await w.ensureDebtProfilesReady('fixture-cache-metadata');
renderDebtIsland();
const notReady=moment();
assert.equal(beforeCoverage.ready,false);
assert(notReady.html.includes('debt-syncing-row')&&!notReady.rowIds.length);
assert(notReady.summary===null||notReady.summary.debtCount===null||notReady.summary.debtSummaryPending===true);
Object.assign(listener,{authorityFreshness:'fresh',authorityServerConfirmed:true,fullAuthoritySnapshotSeen:true,
    fullAuthorityComplete:true,fullAuthoritySnapshotCount:1});
info.backgroundMetadataUpdates++;
const readiness=await w.ensureDebtProfilesReady('fixture-server-metadata');
assert.equal(readiness.ready,true);
tick();
const canonicalCases=Object.fromEntries(sampleIds.map(id=>[id,
    [...w.getChargeableTuitionMonths(profiles[id],months,{reason:'studentsRenderer.debt-list'})]]));
assert.deepEqual(Object.values(canonicalCases).map(x=>x.length),[1,2,3,4,0,0,0]);
for(let i=0;i<4;i++)w.bindDebtOverdueFilter();
const expected={all:sampleIds.slice(0,4),2:sampleIds.slice(1,4),3:sampleIds.slice(2,4)};
const fresh=moment();
assert.deepEqual(fresh.rowIds.sort(),expected.all.toSorted());
assert.equal(fresh.summary.totalDebtEst,1000000);
const transitions=[];
function requireResult(label, ids, total) {
    const state=moment();
    assert.deepEqual(state.rowIds.toSorted(),ids.toSorted(),label);
    assert.equal(state.summary.debtCount,ids.length,label);
    assert.equal(state.summary.totalDebtEst,total,label);
    assert.equal(state.summary.debtSummaryPending,false,label);
    for(const id of ids) {
        const token=canonicalCases[id].join('%2C');
        if(token) assert(state.html.includes(token),`${label}: missing owed periods for ${id}`);
    }
    return state;
}
const total={2:900000,3:700000,all:1000000};
function change(choice){
    element.value=choice;
    w.__debtRenderLimit=100;
    element.dispatchEvent(new Event('change'));
}
function refresh(reason){
    w.invalidateList('students.debtList',reason);
    tick();
}

for(const choice of ['2','3','all','3','2','all']){
    const pre={version:store._dataVersion, renders:info.renderCalls, metrics:renderer.getStudentsMetrics()};
    change(choice); tick();
    const data=requireResult(choice,expected[choice],total[choice]);
    assert(renderer.getStudentsCacheMetrics().paramsKey.includes('|overdue:'+(Number(choice)||0)+'|'),
        'Debt threshold must remain a semantic cache dimension');
    assert.equal(w.getDebtOverdueFilterValue(),Number(choice)||0);
    assert.equal(store._dataVersion,pre.version+1);
    assert.equal(w.__debtRenderLimit,50);
    assert.equal(info.renderCalls,pre.renders+1);
    const metrics=renderer.getStudentsMetrics();
    assert.equal(metrics.computations,pre.metrics.computations+1);
    transitions.push({choice,ids:data.rowIds,total:data.summary.totalDebtEst,computationDelta:metrics.computations-pre.metrics.computations});
}
const extras=[];
function record(id, value){extras.push({id,status:'PASS',value});}
change('2');tick();
const repeatEventBefore=renderer.getStudentsMetrics();
change('2');tick();
const repeatEventAfter=renderer.getStudentsMetrics();
assert.equal(repeatEventAfter.computations,repeatEventBefore.computations,'Global cache clear concealed stale Debt computation');
assert.equal(repeatEventAfter.cacheHits,repeatEventBefore.cacheHits,'A repeated unchanged filter event must remain a no-op');
const repeatBefore=renderer.getStudentsMetrics();
renderer.computeAndCacheStudents(profiles,{curTabId:'debt',selMonth:months,selBranch:'all',isSingleBranch:false,isAdmin:true});
const repeatAfter=renderer.getStudentsMetrics();
assert.equal(repeatAfter.computations,repeatBefore.computations,'Same key must remain a cache hit');
assert.equal(repeatAfter.cacheHits,repeatBefore.cacheHits+1,'Same key must remain a cache hit');
record('same-threshold',{ids:requireResult('repeat',expected[2],total[2]).rowIds,
    repeatedEventComputationDelta:repeatEventAfter.computations-repeatEventBefore.computations,cacheHitDelta:1});
for(const value of ['all','3','2','3']) change(value);
tick();
record('rapid-last-intent',requireResult('rapid',expected[3],total[3]).rowIds);
for(const tab of ['active','quit']){
    activeTab=tab;
    refresh('fixture-tab-transition');
    change(tab==='active'?'2':'3');tick();
    activeTab='debt';
    refresh('fixture-debt-tab-return');
    const choice=tab==='active'?2:3;
    record('debt-hidden-'+tab+'-return',requireResult(tab,expected[choice],total[choice]).rowIds);
}
change('2');tick();
elements.searchInput.value='fixture-three';
refresh('fixture-debt-search');
record('overdue-with-search',requireResult('search',['fixture-three'],300000).rowIds);
elements.searchInput.value='';
elements.filterBranch.value='CS2';
refresh('fixture-debt-branch');
record('overdue-with-branch',requireResult('branch',['fixture-two','fixture-four'],600000).rowIds);
elements.filterBranch.value='all';
elements.filterMonth.value='2026-09';
refresh('fixture-debt-month');
const older=moment();
assert.deepEqual(older.rowIds.toSorted(),['fixture-four','fixture-three']);
assert.equal(older.summary.totalDebtEst,500000);
record('overdue-with-month',older.rowIds);
elements.filterMonth.value=months;
refresh('fixture-debt-month-back');
const loading=w.loadMoreDebtRows({preventDefault(){},stopPropagation(){}},50);
await Promise.resolve();tick();
await loading;tick();
assert.equal(w.__debtRenderLimit,100);
assert.equal(w.scrollY,160);
record('overdue-with-load-more',requireResult('load-more',expected[2],total[2]).rowIds);
change('all');tick();
requireResult('restore-all',expected.all,total.all);
const operation=boundary.beginSyncOperation({action:'fixture.tuition',profileId:sampleIds[0],affectsDebt:true});
boundary.markSyncStage(operation,'primaryWriteStart');
Object.assign(listener,{authorityFreshness:'stale',authorityHasPendingWrites:true});
info.backgroundMetadataUpdates++;
boundary.markActiveSyncStage('profilePendingSnapshotAt',{clubId:'fixture-club'});
renderDebtIsland();
const transient=moment();
assert(transient.html.includes('debt-updating-row'));
assert.deepEqual(transient.rowIds.toSorted(),fresh.rowIds.toSorted());
assert.equal(transient.summary.totalDebtEst,fresh.summary.totalDebtEst);
elements.filterMonth.value='2026-11';
renderDebtIsland();
const formerMonth=moment();
assert(formerMonth.html.includes('debt-syncing-row')&&!formerMonth.rowIds.length);
assert(formerMonth.summary.debtSummaryPending===true);
elements.filterMonth.value=months;
store.clubId='fixture-other-club';
state.clubId='fixture-other-club';
renderDebtIsland();
const formerClub=moment();
assert(formerClub.html.includes('debt-syncing-row')&&!formerClub.rowIds.length);
assert(formerClub.summary.debtSummaryPending===true);
const scoped=info.invalidations.filter(item=>item.reason==='debt-overdue-filter-change');
assert(scoped.length>=16&&scoped.every(item=>item.key==='students.debtList'));
assert(Object.keys(sdkGroups).every(key=>info[key].length===0));
const result={status:'PASS', selectedMonth:months, staleTransitions:0,manualCacheClearUsed:false,
    cases:canonicalCases,notReady,fresh,transitions,extras,transient,formerMonth,formerClub,
    invarianceHashes:{canonical:sha(read(canonical)),coverage:sha(read(cover)),appMonthAdapter:sha(realMonthAdapter),
      functions:Object.fromEntries(Object.entries(exactFunctions).map(([name,body])=>[name,sha(body)]))},
    trace:info,validCacheHitsPreserved:true,
    runtimeUrls:{renderer:canonicalUrl(island,formatter),invalidation:canonicalUrl('js/main.js',invalidation)}};
if(resultPath)fs.writeFileSync(resultPath,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',profiles:sampleIds.length,changedThresholdCases:transitions.length,
    extraCases:extras.length,validCacheHit:true,filterIO:[0,0,0]}));
