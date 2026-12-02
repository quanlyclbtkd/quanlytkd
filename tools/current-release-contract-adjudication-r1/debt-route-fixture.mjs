import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from '../v11r2/vendor/acorn.mjs';
import {installVerifiedAdmin,withFixtureWindow} from './synthetic-authority.mjs';
import {buildImportGraph} from '../v11r2/import-graph.mjs';
const root=process.cwd();
const graph=buildImportGraph(root);
function activeSpecifier(from,to) {
  const hits=graph.edges.filter(edge=>edge.from===from&&edge.to===to);
  assert.equal(hits.length,1);
  const url=new URL(hits[0].url,'https://fixture.invalid/'+from);
  return '../..'+url.pathname+url.search;
}
const {invalidateList}=await import(activeSpecifier('js/main.js','js/ui/render/renderInvalidation.js'));
import {registerRender,cleanupRender} from '../../js/ui/render/renderRegistry.js';
const renderer=await import(activeSpecifier('js/ui/render/renderInvalidation.js','js/ui/render/computation/studentsRenderer.js'));

function readinessAssignment(text) {
  const ast=parse(text,{ecmaVersion:'latest',sourceType:'module'});
  const hits=ast.body.filter(statement=>{
    const exp=statement.expression;
    return exp?.type==='AssignmentExpression'&&exp.left.object?.name==='window'&&
      exp.left.property?.name==='ensureDebtProfilesReady';
  });
  assert.equal(hits.length,1,'Expected one production Debt readiness owner');
  const {start,end}=hits[0];
  return text.slice(start,end);
}
export async function observeDebtReadiness(studentsSource) {
  const elements={filterMonth:{value:'2026-10'},filterBranch:{value:'all'},searchInput:{value:''}};
  const document={getElementById:id=>elements[id]??null,querySelector:q=>q==='.tab-content.active'?{id:'tab_debt'}:null};
  const profiles={A:{status:'active',branch:'CS1',tuitionFee:100000,paidUntil:'2026-09',paidMonths:['2026-09'],admissionDate:'2026-09-01'}};
  const w={location:{hostname:'fixture.invalid'},getDebtOverdueFilterValue:()=>0,getCurrentActiveTabId:()=>'debt',
    __store:{selectedMonth:'2026-10',profiles,clubConfig:{branchCount:1}},studentProfileStore:{quitComplete:true,version:1},
    PerformanceMonitor:{record(){}}};
  const {state,store}=installVerifiedAdmin(w,{uid:'uid-A',clubId:'club-A',generation:7});
  let listener={
    activeListenerMounted:true,activeListenerFailed:false,activeListenerKey:'students:profiles:active:club-A:admin',
    authorityClubId:'club-A',fullAuthoritySnapshotSeen:false,fullAuthoritySnapshotCount:0,fullAuthorityComplete:false,
    authorityServerConfirmed:false,authorityFreshness:'cache',authorityHasPendingWrites:false,
    authoritySessionEpoch:7,activeOwnerUid:'uid-A',role:'admin',lastProfilesMode:'full-profiles-authoritative',quitComplete:true,
  };
  let fallback=0;
  w.getProfilesListenerMetrics=()=>({...listener});
  w.hasListener=key=>key===listener.activeListenerKey;
  w.getProfileStatusConfig=()=>({activeQueryValues:['active','trial'],quitQueryValues:['quit']});
  w.loadFullProfilesFallback=async()=>{fallback++;throw Error('Unexpected read fallback');};
  const rendered=[],keys=[],rafs=[];
  w.invalidateList=(key,reason)=>{keys.push(key);return invalidateList(key,reason);};
  const previousDoc=globalThis.document, previousRAF=globalThis.requestAnimationFrame, previousCancel=globalThis.cancelAnimationFrame;
  Object.assign(globalThis,{document,requestAnimationFrame:fn=>rafs.push(fn),cancelAnimationFrame(){}});
  try {
    return await withFixtureWindow(w,async()=>{
      await import('../../js/core/debtProfileReadBoundary.js?release-contract-adjudication');
      const boundary=w.DebtProfileReadBoundary;
      w.loadAllProfilesForDebt=reason=>boundary.ensureDebtProfileCoverage(reason);
      vm.runInNewContext(readinessAssignment(studentsSource),{window:w,document});
      registerRender('students.debtList',()=>rendered.push(renderer.getStudentsCachedHtml('debtRows')));
      const pending=await w.ensureDebtProfilesReady('local-fixture-cache');
      const before=[...keys];
      const pendingSummary=renderer.getStudentsSummary();
      Object.assign(listener,{authorityFreshness:'fresh',authorityServerConfirmed:true,fullAuthoritySnapshotSeen:true,
        fullAuthorityComplete:true,fullAuthoritySnapshotCount:1});
      const ready=await w.ensureDebtProfilesReady('local-fixture-server');
      while(rafs.length)rafs.shift()(0);
      const fresh=renderer.getStudentsSummary();
      await w.ensureDebtProfilesReady('duplicate-fresh-callback');
      const op=boundary.beginSyncOperation({action:'fixture.tuition',profileId:'A',affectsDebt:true});
      boundary.markSyncStage(op,'primaryWriteStart');
      Object.assign(listener,{authorityFreshness:'stale',authorityHasPendingWrites:true});
      boundary.markActiveSyncStage('profilePendingSnapshotAt',{clubId:'club-A'});
      const transient=renderer.getStudentsSummary();
      const transientHtml=renderer.getStudentsCachedHtml('debtRows');
      elements.filterMonth.value='2026-11';
      const otherMonth=renderer.getStudentsSummary();
      elements.filterMonth.value='2026-10';
      store.clubId='club-B';
      state.clubId='club-B';
      const otherClub=renderer.getStudentsSummary();
      assert.equal(fallback,0);
      return {pending, pendingSummary, before, ready, fresh, transient, transientHtml, otherMonth, otherClub, keys, rendered};
    });
  } finally {
    cleanupRender('students.debtList');
    Object.assign(globalThis,{document:previousDoc,requestAnimationFrame:previousRAF,cancelAnimationFrame:previousCancel});
  }
}

