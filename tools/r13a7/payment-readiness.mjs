import { runtimeDependencyUrl } from '../r13a-current-test/runtime-dependency-url.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { quarter, period, records, setupQuarter, pause } from '../r151-exam/quarter-fixture.mjs';

const [source='.', output] = process.argv.slice(2);
const nativeNow=Date.now, nativeTimeout=globalThis.setTimeout;
const belt='Đai vàng - Cấp 7', target='Đai xanh lá - Cấp 6';
const tests=[];
const issue=code=>Object.assign(Error(code),{code});
const errorFor=key=>({source,docs})=>{if(source===key) throw issue('failed-precondition');return docs;};
const failExpense={page:errorFor('txMonth')};
async function setup(n=1,options={}) {
    const f=await setupQuarter(source,n,options);
    const authority={ fullAuthorityComplete:true, authorityServerConfirmed:true, authorityFreshness:'fresh',
        authorityHasPendingWrites:false, authoritySessionEpoch:f.principal.generation, authoritySnapshotVersion:1,
        activeOwnerUid:f.principal.uid, authorityClubId:f.principal.clubId };
    window.getProfilesListenerMetrics=()=>authority;
    for (const key of ['writeBatch','addDoc','setDoc','updateDoc','deleteDoc','runTransaction','onSnapshot']) {
        window._fb_init[key]=()=>{f.mock.ops.push({kind:key});throw Error('Unexpected '+key);};
    }
    window.requestExamQuarterRefresh=()=>{f.mock.ops.push({kind:'refresh'});throw Error('Unexpected refresh');};
    return {...f,authority,read:opts=>f.finance.loadExamQuarterEvidence(opts),ready:()=>f.finance.getExamAutoSelectReadiness(),
        label:id=>f.finance.examUnpaidLabel(id),project:()=>f.finance.refreshExamQuarterProfileProjection()};
}
function blocked(f, reason) {
    const value=f.ready();
    assert.equal(value.ready,false);
    assert.equal(value.reason,reason);
    assert.equal(value.positiveByProfile ?? null,null);
    return value;
}
function ready(f,count) {
    const value=f.ready();
    assert.equal(value.ready,true,value.reason);
    assert.equal(value.reason,'ready');
    assert.equal(value.positiveProfileCount,count);
    assert.equal(value.paymentSourcesComplete,true);
    assert.equal(value.profileAuthorityComplete,true);
    assert.equal(value.paymentFreshness,'CURRENT');
    return value;
}
function markCancelled(row) {
    row.examCancellationR15={receiptId:row.id,profileId:row.profileId,period,amount:row.examAmount,
        revision:row.examWriteRevision,actorUid:'demo-admin',reason:'Fixture',at:{seconds:1,nanoseconds:0}};
}
async function test(name,run) {
    try {
        const detail=await run();
        tests.push({name,status:'PASS',...detail});
        console.log('PASS',name);
    } finally {
        Date.now=nativeNow;
        globalThis.setTimeout=nativeTimeout;
    }
}

class Element {
    constructor() {
        this.children=[];
        this.dataset={};
        this.listeners={};
    }
    get firstChild() {return this.children[0];}
    append(...children) {this.children.push(...children);}
    replaceChildren(fragment) {this.children=fragment.children;}
    insertCell() {const td=new Element();this.append(td);return td;}
    setAttribute() {}
    addEventListener(name,method) {this.listeners[name]=method;}
    querySelector() {return this.pageStatus;}
    querySelectorAll() {return [];}
}
let rosterCase=0;
async function mountRoster(f,{search='',branch='all'}={}) {
    const elements=Object.fromEntries(['examList','examQuarterPaidRoster','exam_filter_belt','filterBranch',
        'checkAllExam','examProfilePages'].map(id=>[id,new Element()]));
    elements.examProfilePages.pageStatus=new Element();
    elements.exam_filter_belt.value=belt;
    elements.filterBranch.value=branch;
    elements.filterMonth={value:f.mock.month};
    const checkboxes=()=>elements.examList.children.flatMap(row=>row.children[0]?.children || []).filter(el=>el.type==='checkbox');
    Object.assign(document,{getElementById:id=>elements[id],createElement:()=>new Element(),
        createDocumentFragment:()=>new Element(),querySelectorAll:checkboxes});
    window.BranchIdentity={normalize:value=>value};
    window.BELT_NEXT={[belt]:target};
    window.isNewlyUpgradedExamStudent=(_id,p)=>p.justUpgraded===true;
    window.__store._globalSearchTerm=search;
    const url=new URL('../../js/ui/examRoster.js',import.meta.url);
    // The roster and service must share the exact FinanceService singleton.
    const {FinanceService:live}=await import(runtimeDependencyUrl(process.cwd(),'js/ui/examRoster.js','js/services/finance.service.js'));
    const originals=new Map();
    for(const key of ['getExamQuarterView','getExamAutoSelectReadiness','getExamProfilePaymentPresentation','getExamProfilePaymentState','getExamCancellationCheckpoint','examQuarterForMonth',
        'examUnpaidLabel','examWriteHoldMessage','examCancellationHoldMessage']) {
        originals.set(key,live[key]);
        live[key]=f.finance[key].bind(f.finance);
    }
    const {ExamRoster:roster}=await import(url.href+'?roster-proof='+ (++rosterCase));
    const render=()=>roster.render(f.store.profiles,{branchCount:2});
    window.showToast=()=>{};
    window.renderExamList=render;
    return {roster,elements,render,checkboxes,ids:()=>roster.getSelection().ids,
        restore:()=>{for(const [key,method] of originals)live[key]=method;}};
}
async function rosterTest(name,prepare,assertions) {
    await test(name,async()=>{
        const [f,config]=await prepare();
        await f.read();
        const r=await mountRoster(f,config);
        try {r.render();return await assertions(f,r);} finally {r.restore();}
    });
}
const basic=async()=>[await setup(3,failExpense)];
const mutate=(f,fn)=>{fn(f.seed);return f.read({refresh:true});};

function extendProfiles(f,id,bits={}) {
    f.store.profiles[id]={status:'active',displayName:id,branch:'CS1',belt,...bits};
}

try {
    await test('00 Quarter boundaries map to the required quarter',async()=>{
        const f=await setup(0);
        for (const [month,expected] of [
            ['2026-01','2026-Q1'],['2026-02','2026-Q1'],['2026-03','2026-Q1'],
            ['2026-04','2026-Q2'],['2026-05','2026-Q2'],['2026-06','2026-Q2'],
            ['2026-07','2026-Q3'],['2026-08','2026-Q3'],['2026-09','2026-Q3'],
            ['2026-10','2026-Q4'],['2026-11','2026-Q4'],['2026-12','2026-Q4'],
        ]) assert.equal(f.finance.examQuarterForMonth(month),expected);
    });
    await test('01 Complete payment plus a failed expense source is ready',async()=>{
        const f=await setup(3,failExpense);
        const view=await f.read();
        assert.deepEqual([view.state,view.verifiedComplete,view.queryComplete,view.readFailureStep],['PARTIAL',false,false,'exam-expense-month/page']);
        assert.equal(f.mock.maxInFlight,1);
        assert.deepEqual(f.mock.ops.map(op=>op.kind),['point','point','page','count','point','point','page']);
        ready(f,3);
    });
    await test('02 Expense ledger issues still block the full report',async()=>{
        const f=await setup(1,{expenseOverlap:true,prepareRows:rows=>{rows.at(-1).amount=-1;}});
        const view=await f.read();
        assert.equal(view.ledger.issues.length,1);
        assert.deepEqual([view.queryComplete,view.verifiedComplete],[true,false]);
        ready(f,1);
    });
    await test('02A Mandatory proof: full report partial plus one ambiguous issue still selects three positive profiles',async()=>{
        const f=await setup(4,{...failExpense,prepareRows:rows=>{
            Object.assign(rows[3],{financialIntegrityR14:{code:'R14_AMBIGUOUS_FIXTURE',possibleExamPayment:true}});
        }});
        const view=await f.read();
        assert.equal(view.verifiedComplete,false);
        assert(view.ledger.issues.length>0);
        const value=ready(f,3);
        assert.equal(value.ambiguousIssueCount,1);
        assert.equal(value.positiveProfileCount,3);
        return {proof:{fullQuarterVerifiedComplete:view.verifiedComplete,ledgerIssueCount:view.ledger.issues.length,
            paymentSourcesComplete:value.paymentSourcesComplete,profileAuthorityComplete:value.profileAuthorityComplete,
            positiveProfileCount:value.positiveProfileCount,ambiguousIssueCount:value.ambiguousIssueCount,autoSelectReady:value.ready}};
    });
    await test('03 An incomplete payment source cannot prove absence',async()=>{
        const f=await setup(1,{page:errorFor('examPeriod')});
        await f.read();
        assert.equal(blocked(f,'payment-source-incomplete').paymentSourcesComplete,false);
    });
    for(const [name,change,reason] of [
        ['04 Incomplete Profiles',{fullAuthorityComplete:false},'profiles-loading'],
        ['05 Pending profile writes',{authorityHasPendingWrites:true},'profiles-pending-write'],
        ['31 Cached Profiles',{authorityServerConfirmed:false,authorityFreshness:'stale'},'profiles-stale'],
        ['32 Profiles belong to a different account',{activeOwnerUid:'demo-other'},'profiles-context-mismatch'],
        ['33 Profiles are from a previous authority generation',{authoritySessionEpoch:0},'profiles-context-mismatch'],
    ]) await test(name,async()=>{
        const f=await setup(1);
        Object.assign(f.authority,change);
        await f.read();
        assert.equal(blocked(f,reason).paymentSourcesComplete,true);
    });
    await test('06 The payment proof expires at the inherited TTL',async()=>{
        const f=await setup(1,failExpense);
        await f.read();
        const value=ready(f,1);
        Date.now=()=>value.paymentCheckedAt+60_001;
        blocked(f,'quarter-stale');
    });
    await test('07 Retained payment display evidence never authorizes selection',async()=>{
        let fail=false;
        const f=await setup(2,{page:({source,docs})=>{if(fail&&source==='examPeriod')throw issue('unavailable');return docs;}});
        await f.read();
        ready(f,2);
        fail=true;
        const view=await f.read({refresh:true});
        assert.equal(view.retainedEvidence,true);
        assert.equal(view.ledger.count,2);
        blocked(f,'payment-source-incomplete');
    });
    await test('08 Valid duplicate receipts stay READY and both remain positive evidence',async()=>{
        const f=await setup(1,{prepareRows:rows=>rows.push({...rows[0],id:'tx-receipt-duplicate',examTargetBelt:'Đai đỏ - Cấp 4'})});
        await f.read();
        const value=ready(f,1);
        assert.equal(value.duplicateCount,1);
        assert.deepEqual(value.positiveByProfile['p-0001'].map(row=>row.id).sort(),['tx-0001','tx-receipt-duplicate']);
    });
    await test('09 Issue-only and ambiguous rows are unpaid but never block the action',async()=>{
        for (const [prepareRows,dropProfile] of [
            [rows=>Object.assign(rows[0],{financialIntegrityR14:{code:'R14_DEMO',possibleExamPayment:true}}),false],
            [rows=>Object.assign(rows[0],{amount:-1,examAmount:-1}),false],
            [rows=>Object.assign(rows[0],{profileId:'p-missing'}),true],
        ]) {
            const f=await setup(1,{prepareRows});
            if (dropProfile) delete f.store.profiles['p-missing'];
            await f.read();
            const value=ready(f,0);
            assert.equal(Object.keys(value.positiveByProfile).length,0);
        }
    });
    await rosterTest('09A Mandatory proof: ambiguous-only evidence is READY, unpaid and selects zero',async()=>{
        const f=await setup(1,{prepareRows:rows=>Object.assign(rows[0],{financialIntegrityR14:{code:'R14_AMBIGUOUS_ONLY',possibleExamPayment:true}})});
        return [f];
    },(f,r)=>{
        const value=ready(f,0);
        assert.equal(value.ambiguousIssueCount,1);
        assert.equal(f.label('p-0001'),'Chưa đóng phí');
        assert.equal(r.roster.selectPaid(),true);
        assert.deepEqual(r.ids(),[]);
        return {proof:{positiveProfileCount:value.positiveProfileCount,ambiguousIssueCount:value.ambiguousIssueCount,
            paymentSourcesComplete:value.paymentSourcesComplete,profileAuthorityComplete:value.profileAuthorityComplete,
            autoSelectReady:value.ready,selectedCount:r.ids().length,label:f.label('p-0001')}};
    });
    await test('10 A cancelled receipt counts physically and shows verified unpaid',async()=>{
        const f=await setup(1,{prepareRows:rows=>markCancelled(rows[0])});
        assert.equal((await f.read()).queries[0].unique,1);
        assert.equal(ready(f,0).positiveByProfile['p-0001'],undefined);
        assert.equal(f.label('p-0001'),'Chưa đóng phí');
    });
    await test('11 Recollecting after cancellation restores paid status',async()=>{
        const f=await setup(1,{prepareRows:rows=>{rows.push({...rows[0],id:'tx-recollected'});markCancelled(rows[0]);}});
        await f.read();
        assert.equal(ready(f,1).positiveByProfile['p-0001'][0].id,'tx-recollected');
        assert.equal(f.label('p-0001'),'Đã nộp');
    });
    await test('12 An athlete without a receipt is verified unpaid after reconciliation',async()=>{
        const f=await setup(0,failExpense);
        extendProfiles(f,'manual');
        await f.read();
        ready(f,0);
        assert.equal(f.label('manual'),'Chưa đóng phí');
    });
    await test('13 An unconfirmed athlete is shown as reconciling',async()=>{
        const f=await setup(0);
        extendProfiles(f,'manual');
        assert.equal(f.label('manual'),'Đang xác minh trạng thái phí');
    });
    await test('14 A mixed tuition and exam payment is recognized',async()=>{
        const f=await setup(1,{prepareRows:rows=>Object.assign(rows[0],{type:'Thu gộp',paymentKind:'bundle',amount:350000})});
        await f.read();
        assert.equal(ready(f,1).positiveByProfile['p-0001'][0].amount,250000);
    });
    for(const [name,change,skip] of [
        ['15 Wrong source belt',{currentBeltAtPayment:'Đai trắng - Cấp 10'},false],
        ['16 Wrong target belt',{examTargetBelt:'Đai đỏ - Cấp 4'},false],
        ['17 Newly upgraded athlete',{},true],
    ]) await rosterTest(name,async()=>{
        const f=await setup(1,{prepareRows:rows=>Object.assign(rows[0],change)});
        f.store.profiles['p-0001'].justUpgraded=skip;
        return [f];
    },(f,r)=>{
        ready(f,1);
        assert.equal(r.roster.selectPaid(),true);
        assert.deepEqual(r.ids(),[]);
    });
    await test('18 The immutable payment index holds no expense documents',async()=>{
        const f=await setup(1,{expenseOverlap:true,...failExpense});
        await f.read();
        const value=ready(f,1);
        assert.deepEqual(Object.keys(value.positiveByProfile),['p-0001']);
        assert(Object.isFrozen(value)&&Object.isFrozen(value.positiveByProfile)&&Object.isFrozen(value.positiveByProfile['p-0001']));
        assert.throws(()=>{value.positiveByProfile.extra={};},TypeError);
    });
    await test('19 Late full Profiles unlock payment from RAM without promoting the report',async()=>{
        const f=await setup(3,failExpense);
        f.authority.fullAuthorityComplete=false;
        await f.read();
        blocked(f,'profiles-loading');
        const before=f.mock.ops.length;
        f.authority.fullAuthorityComplete=true;
        f.authority.authoritySnapshotVersion++;
        f.project();
        ready(f,3);
        assert.equal(f.finance.getExamQuarterView().verifiedComplete,false);
        assert.equal(f.mock.ops.length,before);
    });
    await test('20 App action stays detached from full-report authority',async()=>{
        const app=fs.readFileSync('app.js','utf8').split('function getExamAutoSelectActionState()')[1].split('window.toggleAllExam =')[0];
        assert.doesNotMatch(app,/verifiedComplete|getExamQuarterView|getExamAutoSelectReadiness\(\)/);
        assert.match(app,/getExamProfilePaymentPresentation/);
    });
    await rosterTest('21 The roster selects all matching paid athletes while the report is partial',basic,(f,r)=>{
        assert.equal(f.finance.getExamQuarterView().verifiedComplete,false);
        assert.equal(r.roster.selectPaid(),true);
        assert.deepEqual(r.ids(),['p-0001','p-0002','p-0003']);
        const selection=r.roster.getSelection();
        assert(selection.canUse(selection.ids));
    });
    await rosterTest('22 Expense-only mutations do not invalidate paid selection authority',basic,(f,r)=>{
        assert(r.roster.selectPaid());
        const saved=r.roster.getSelection();
        const before=f.ready();
        const previous=[...f.seed,{id:'exp-only',type:'Chi phí kỳ thi',amount:1000,txMonth:'2026-10'}];
        const next=previous.map(row=>row.id==='exp-only'?{...row,amount:2000}:row);
        assert.equal(f.finance.examEvidenceAffectedBy(previous,next),true);
        const after=f.ready();
        assert.equal(after.ready,true);
        assert.equal(after.paymentObservation,before.paymentObservation);
        assert.equal(after.evidenceRevision,before.evidenceRevision);
        r.render();
        assert(saved.canUse(saved.ids));
        assert.deepEqual(r.ids(),saved.ids);
    });
    await rosterTest('23 Changed receipt invalidates affected paid selection while preserving still-valid paid entries',basic,async(f,r)=>{
        assert(r.roster.selectPaid());
        const previous=r.roster.getSelection();
        const revision=f.ready().evidenceRevision;
        await mutate(f,rows=>{rows[0].examTargetBelt='Đai đỏ - Cấp 4';});
        r.render();
        assert.notEqual(f.ready().evidenceRevision,revision);
        assert.equal(previous.canUse(previous.ids),false);
        assert.deepEqual(r.ids(),['p-0002','p-0003']);
    });
    await rosterTest('24 Pending Profiles do not erase known-positive paid selections and keep manual checkboxes',async()=>{
        const f=await setup(2,failExpense);
        extendProfiles(f,'p-manual');
        return [f];
    },(f,r)=>{
        assert(r.roster.selectPaid());
        const checkbox=r.checkboxes().find(box=>box.value==='p-manual');
        checkbox.checked=true;
        checkbox.listeners.change();
        f.authority.authorityHasPendingWrites=true;
        f.project();
        r.render();
        assert.deepEqual(r.ids(),['p-0001','p-0002','p-manual']);
        f.authority.authorityHasPendingWrites=false;
        f.authority.authoritySnapshotVersion++;
        f.project();
        assert.deepEqual(r.ids(),['p-0001','p-0002','p-manual']);
    });
    await rosterTest('25 Click, renders and selection reads add zero SDK calls',basic,(f,r)=>{
        const before=f.mock.ops.length;
        assert(r.roster.selectPaid());
        assert.equal(r.ids().length,3);
        assert.equal(f.mock.ops.length,before);
        return {readDelta:0};
    });
    await rosterTest('26 Click adds zero writes and zero listener/refresh triggers',basic,(f,r)=>{
        const before=f.mock.ops.length;
        assert(r.roster.selectPaid());
        assert.deepEqual(f.mock.ops.slice(before),[]);
        return {writeDelta:0,listenerDelta:0,refreshDelta:0};
    });
    await rosterTest('27 Selection spans all pages of the 1500-profile fixture',async()=>[await setup(1500)],(f,r)=>{
        assert.equal(r.checkboxes().length,40);
        assert.equal(r.elements.examProfilePages.pageStatus.textContent,'Trang 1/38 · 1500');
        assert(r.roster.selectPaid());
        assert.equal(r.ids().length,1500);
        assert.equal(f.mock.maxInFlight,1);
    });
    await rosterTest('28 Current branch limits auto-select across multiple receipts',async()=>{
        const f=await setup(2);
        f.store.profiles['p-0002'].branch='CS2';
        return [f,{branch:'CS1'}];
    },(f,r)=>{
        assert(r.roster.selectPaid());
        assert.deepEqual(r.ids(),['p-0001']);
    });
    await rosterTest('29 Search can show across belts but selection still requires source belt',async()=>{
        const f=await setup(3);
        f.store.profiles['p-0001'].displayName='Demo Khanh';
        f.store.profiles['p-0003']={...f.store.profiles['p-0003'],displayName:'Demo Khanh',belt:target};
        return [f,{search:'Khanh'}];
    },(f,r)=>{
        assert.equal(r.checkboxes().length,2);
        assert(r.roster.selectPaid());
        assert.deepEqual(r.ids(),['p-0001']);
    });
    await test('30 The report keeps its original full-query and expense gate',async()=>{
        const f=await setup(2,{expenseOverlap:true});
        const view=await f.read();
        assert.equal(view.verifiedComplete,true);
        assert.equal(view.ledger.expenseTotal,45000);
        assert.equal(await f.finance.loadExamQuarterForReport(quarter,()=>{}),view);
        ready(f,2);
    });
    await test('34 Wrong sealed count and incomplete required legacy lane fail closed',async()=>{
        const sealed=await setup(1,{sealed:2});
        await sealed.read();
        blocked(sealed,'payment-source-count-mismatch');
        const legacy=await setup(1,{legacyOverlap:true,page:errorFor('examTitle')});
        await legacy.read();
        blocked(legacy,'payment-source-incomplete');
    });
    await test('35 An expense-only deadline leaves a verified payment proof',async()=>{
        const hold=pause();
        globalThis.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===20_000?20:ms,...args);
        const f=await setup(1,{page:async({source,docs})=>{if(source==='txMonth')await hold.wait();return docs;}});
        window.requestExamQuarterRefresh=()=>{};
        const read=f.read();
        await hold.started;
        const view=await read;
        assert.equal(view.sdkDraining,true);
        assert.equal(view.verifiedComplete,false);
        ready(f,1);
        hold.release();
        assert.equal(f.mock.maxInFlight,1);
    });
    await test('36 An actual payment deadline holds both the reader and the action',async()=>{
        const hold=pause();
        globalThis.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===20_000?20:ms,...args);
        const f=await setup(1,{page:async({source,docs})=>{if(source==='examPeriod')await hold.wait();return docs;}});
        window.requestExamQuarterRefresh=()=>{};
        const read=f.read();
        await hold.started;
        await read;
        blocked(f,'quarter-timeout-draining');
        assert.equal(f.mock.inFlight,1);
        hold.release();
    });
    await test('37 Offline, changed account, changed quarter and DB invalidate old readiness',async()=>{
        const f=await setup(1);
        await f.read();
        ready(f,1);
        navigator.onLine=false;
        blocked(f,'quarter-offline');
        navigator.onLine=true;
        const db=f.store.db;
        f.store.db={};
        blocked(f,'quarter-loading');
        f.store.db=db;
        f.mock.month='2027-01';
        blocked(f,'quarter-loading');
        f.mock.month='2026-12';
        f.principal.sessionEpoch++;
        blocked(f,'quarter-loading');
    });
    await test('38 A changed receipt with unchanged count invalidates proof',async()=>{
        const f=await setup(2);
        await f.read();
        ready(f,2);
        assert(f.finance.examEvidenceAffectedBy(records(2),records(2).map(row=>({...row,examTargetBelt:'Đai đỏ - Cấp 4'}))));
        blocked(f,'payment-changed');
    });
    if(output) fs.writeFileSync(output,JSON.stringify({status:'PASS',runtimeSHA256:runtimeHash(source),tests},null,2)+'\n');
    console.log('R13-A7 PAYMENT READINESS PASS '+tests.length);
} catch(error) {
    if(output) fs.writeFileSync(output,JSON.stringify({status:'FAIL',runtimeSHA256:runtimeHash(source),tests,failure:String(error.stack)},null,2)+'\n');
    throw error;
}
