import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { auditSyntheticFixture } from './coverage-audit.mjs';
import { FinanceService } from '../../js/services/finance.service.js';
import { TuitionCommandBoundary } from '../../js/core/tuitionCommandBoundary.js';
import { loadTransactionsForReportPeriod, readFinancialMonthEvidence } from '../../js/firebase/paginatedQuery.js';

const [host,port] = (process.env.FIRESTORE_EMULATOR_HOST || '').split(':');
const projectId = process.env.GCLOUD_PROJECT;
assert.equal(host,'127.0.0.1');
assert.match(projectId || '',/^demo-[a-z0-9-]+$/u);
const env = await initializeTestEnvironment({projectId,firestore:{host,port:+port,rules:fs.readFileSync('firestore.rules','utf8')}});
const cases=[];
const report=(name,fields={})=>{cases.push({name,status:'PASS',...fields});console.log(name);};
const tx=(id,fields)=>({id,data:{branch:'CS1',type:'Thu khác',amount:1000,date:'2026-11-05',txMonth:'2026-11',...fields}});
const old=tx('unindexed',{profileId:'person-a',type:'Học phí',amount:15000,date:'2026-10-05',txMonth:'2026-10',
    components:[{kind:'tuition',amount:15000,month:'2026-01'}]});
const named=tx('legacy-name',{description:'Demo Trùng Tên',type:'Học phí',amount:15000,date:'2026-07-05',txMonth:'2026-07'});
const packageRow=tx('legacy-package',{profileId:'person-a',type:'Học phí',amount:30000,date:'2026-12-05',txMonth:'2026-12',
    paymentComponents:[{kind:'tuition',type:'Học phí',amount:30000,month:'2026-12',packageMonths:['2026-12','2027-01']}]});
const legacyMonth=tx('cash-may',{amount:18000,date:'2026-04-12',txMonth:'',month:'2026-05'});
const legacyRows=[old,named,packageRow,legacyMonth,...Array.from({length:196},(_,i)=>tx('other-'+i))];
const smallClub='demo-coverage-small', largeClub='demo-coverage-large';
const largeMonths=['2026-01','2026-12','2027-01'];
const largeRows=Array.from({length:1500},(_,i)=>tx('p-'+String(i).padStart(4,'0'),{
    date:'2026-01-05',txMonth:'2026-01',accountingMonths:['2026-01'],branch:i%2 ? 'CS2':'CS1'}));
const canonicalBase={canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:largeMonths,branchCount:2};
const marker=auditSyntheticFixture(largeClub,'synthetic-proof-r1',largeMonths,largeRows).proposedMarker;
const largeConfig={...canonicalBase,financialMonthCoverage:marker};
const profile={displayName:'Demo Trùng Tên',status:'active',branch:'CS1',tuitionFee:15000,joinDate:'2026-01-01'};
const profiles={'person-a':{...profile,profileId:'person-a'},'person-b':{...profile,profileId:'person-b'}};
let generation=0;

async function seed(clubId,rows,config) {
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), root=sdk.doc(db,'clubs',clubId), uid=clubId+'-admin';
        const all=[
            [root,{clubName:'CLB demo',accountStatus:'active',expiryDate:'2030-12-31'}],
            [sdk.doc(db,'users',uid),{clubId,role:'admin',status:'active'}],
            [sdk.doc(root,'settings','main_config'),config],
            ...Object.entries(profiles).map(([id,row])=>[sdk.doc(root,'profiles',id),row]),
            ...rows.map(row=>[sdk.doc(root,'transactions',row.id),row.data]),
        ];
        for (let i=0;i<all.length;i+=400) {
            const batch=sdk.writeBatch(db);
            for (const [ref,value] of all.slice(i,i+400)) batch.set(ref,value);
            await batch.commit();
        }
    });
}

function enter(clubId,readMode='legacy') {
    const uid=clubId+'-admin', db=env.authenticatedContext(uid).firestore();
    const colRef=sdk.collection(db,'clubs',clubId,'transactions');
    globalThis.window={
        FinanceService, userRole:'admin', __store:{db,colRef,clubId,currentUser:{uid},profiles,transactions:[]},
        __verifiedAuthContextState:{ready:true,uid,clubId,role:'admin',generation:++generation,sessionEpoch:generation},
        getCanonicalTransactionReadMode:()=>readMode, _fb_init:{...sdk},
        getProfilesListenerMetrics:()=>({fullAuthorityComplete:true,authorityServerConfirmed:true}),
    };
    return {db,colRef,scope:window};
}

async function change(clubId,relative,data) {
    await env.withSecurityRulesDisabled(context=>sdk.setDoc(sdk.doc(context.firestore(),'clubs',clubId,...relative),data));
}

const monthView = options=>FinanceService.getCompleteMonthEvidence(options);
const expectedFinance = ({rows,verifiedMonths,serverComplete})=>({ids:rows.map(x=>x.id),verifiedMonths,serverComplete});
const evidenceMetrics = ({verifiedMonths,blocked,rawDocsRead,distinctDocs,pageCount,pointReadCount,countQueryCount,sources})=>
    ({verifiedMonths,blocked,rawDocsRead,distinctDocs,pageCount,pointReadCount,countQueryCount,pages:sources.map(x=>x.pageSizes)});

try {
    await seed(smallClub,legacyRows,{branchCount:2});
    const small=enter(smallClub);
    await import('../../js/core/tuitionDebtCanonical.js');
    const jan=await monthView({month:'2026-01'});
    assert.deepEqual(expectedFinance(jan),{serverComplete:true,verifiedMonths:['2026-01'],ids:['unindexed']});
    report('200-legacy-corpus-proves-unindexed-component',{...evidenceMetrics(jan),money:15000});

    const activeProjection={};
    Object.assign(window.__store,{_activeTxProjectionEpoch:activeProjection,_activeTxReadMode:'legacy',
        transactionCoverage:{clubId:smallClub,month:'2026-01',readMode:'legacy',ready:true,complete:true,
            pageServerComplete:true,pageEvidence:{epoch:activeProjection,rows:{byDate:[]}}}});
    assert.equal(FinanceService.getCurrentMonthProjection({month:'2026-01'}).complete,false);
    report('legacy-RAM-empty-metadata-cannot-prove-absence');

    const decide=(person,months)=>TuitionCommandBoundary.resolveTuitionSettlementForWrite({
        studentName:person,profile:profiles[person],targetMonths:months,
        expectedContext:FinanceService.captureFinancialWriteContext(),
    });
    assert.equal((await decide('person-a',['2026-01'])).status,'PAID');
    assert.equal((await decide('person-b',['2026-01'])).status,'VERIFIED_UNPAID');
    assert.equal((await decide('person-a',['2026-07'])).code,'TUITION_PARTICIPANT_UNVERIFIED');
    report('authoritative-component-paid-and-identical-names-stay-separate');

    let reads=0;
    window._fb_init.getDocsFromServer=ref=>{reads++;return sdk.getDocsFromServer(ref);};
    const across=await decide('person-a',['2026-12','2027-01']);
    assert.equal(across.status,'PAID');
    assert.equal(reads,1);
    report('old-paymentComponents-package-cross-year-one-bounded-read',{readCalls:reads});

    const apr=await loadTransactionsForReportPeriod({colRef:small.colRef,months:['2026-04']});
    const may=await loadTransactionsForReportPeriod({colRef:small.colRef,months:['2026-05']});
    assert.deepEqual(apr.cashTransactions,[]);
    assert.deepEqual(may.cashTransactions.map(row=>[row.id,row.amount]),[['cash-may',18000]]);
    report('legacy-month-booking-apr-empty-may-18000');

    await change(smallClub,['transactions','out-of-period-extra'],tx('extra').data);
    const before=reads;
    const over=await monthView({month:'2026-01'});
    assert.equal(over.serverComplete,false);
    assert.equal(over.code,'finance/report-coverage-unverified');
    assert.equal((await decide('person-b',['2026-01'])).status,'UNKNOWN');
    assert.equal(reads,before);
    report('201-legacy-count-blocks-without-document-scan',evidenceMetrics(over));

    await seed(largeClub,largeRows,largeConfig);
    const large=enter(largeClub,'canonical');
    // The UI debt calculator was loaded above. A real browser keeps its global across club changes.
    window.TuitionDebtCanonical=small.scope.TuitionDebtCanonical;
    const canonical=await loadTransactionsForReportPeriod({colRef:large.colRef,months:['2026-01']});
    assert.deepEqual(canonical.sources[0].pageSizes,[500,500,500]);
    assert.equal(canonical.countQueryCount,1);
    assert.equal(canonical.transactions.length,1500);
    assert.equal(canonical.transactions.reduce((sum,r)=>sum+r.amount,0),1500000);
    report('1500-certified-narrow-pages',evidenceMetrics(canonical));

    const mediumClub='demo-coverage-one-thousand';
    const mediumRows=largeRows.slice(0,1000);
    const mediumConfig={...canonicalBase,financialMonthCoverage:
        auditSyntheticFixture(mediumClub,'synthetic-proof-1000',largeMonths,mediumRows).proposedMarker};
    await seed(mediumClub,mediumRows,mediumConfig);
    const medium=enter(mediumClub,'canonical');
    const thousand=await loadTransactionsForReportPeriod({colRef:medium.colRef,months:['2026-01']});
    assert.deepEqual(thousand.sources[0].pageSizes,[500,500]);
    assert.equal(thousand.countQueryCount,1);
    assert.equal(thousand.distinctDocs,1000);
    report('1000-certified-narrow-pages',evidenceMetrics(thousand));

    globalThis.window=large.scope;
    for (const kind of ['session','club']) {
        let pageCalls=0;
        const start=window.__verifiedAuthContextState;
        window._fb_init.getDocsFromServer=async ref=>{
            pageCalls++;
            const snapshot=await sdk.getDocsFromServer(ref);
            if (kind==='session') window.__verifiedAuthContextState={...start,sessionEpoch:start.sessionEpoch+1};
            else globalThis.window=medium.scope;
            return snapshot;
        };
        const stale=await monthView({month:'2026-01'});
        assert.equal(stale.code,'FINANCE_EVIDENCE_CONTEXT_STALE');
        assert.deepEqual(stale.rows,[]);
        assert.equal(pageCalls,1);
        report(kind+'-switch-stops-after-first-server-page',{pageCalls});
        globalThis.window=large.scope;
        window.__verifiedAuthContextState=start;
        window._fb_init.getDocsFromServer=sdk.getDocsFromServer;
    }

    const mixed=await loadTransactionsForReportPeriod({colRef:large.colRef,months:['2026-01','2026-02'],allowPartial:true});
    assert.deepEqual(mixed.verifiedMonths,['2026-01']);
    assert.equal(mixed.serverComplete,false);
    assert.equal(mixed.blocked['2026-02'],'finance/report-coverage-unverified');
    await assert.rejects(loadTransactionsForReportPeriod({colRef:large.colRef,months:['2026-01','2026-02']}),
        {code:'finance/report-coverage-unverified'});
    report('mixed-period-retains-only-certified-month-and-refuses-official-export',evidenceMetrics(mixed));

    const year=await loadTransactionsForReportPeriod({colRef:large.colRef,months:['2026-12','2027-01']});
    assert.deepEqual(year.verifiedMonths,['2026-12','2027-01']);
    assert.equal(year.transactions.length,0);
    report('empty-confirmed-two-months-cross-year',evidenceMetrics(year));

    const first=largeRows[0];
    await change(largeClub,['transactions',first.id],{...first.data,amount:1100});
    const latest=await loadTransactionsForReportPeriod({colRef:large.colRef,months:['2026-01']});
    assert.equal(latest.transactions.reduce((sum,row)=>sum+row.amount,0),1500100);
    report('legitimate-receipt-update-after-coverage-audit',evidenceMetrics(latest));

    window._fb_init.getDocsFromServer=async ref=>{
        const snap=await sdk.getDocsFromServer(ref);
        window.__verifiedAuthContextState.branchGeneration=5;
        return snap;
    };
    const changedContext=await monthView({month:'2026-01'});
    assert.equal(changedContext.contextStillCurrent,false);
    assert.equal(changedContext.code,'FINANCE_EVIDENCE_CONTEXT_STALE');
    assert.deepEqual(changedContext.rows,[]);
    report('branch-context-switch-drops-between-pages');

    let sawPage=false;
    window._fb_init.getDocsFromServer=async ref=>{
        const snap=await sdk.getDocsFromServer(ref);
        if (!sawPage) {
            sawPage=true;
            await change(largeClub,['settings','main_config'],{
                ...largeConfig,financialMonthCoverage:{...marker,revision:'synthetic-proof-r2'},
            });
        }
        return snap;
    };
    await assert.rejects(readFinancialMonthEvidence({colRef:large.colRef,months:['2026-01']}),
        {code:'finance/coverage-changed'});
    report('coverage-revision-changes-mid-read-no-result');
    window._fb_init.getDocsFromServer=sdk.getDocsFromServer;

    await change(largeClub,['settings','main_config'],largeConfig);
    const auth=window.__verifiedAuthContextState, epoch={};
    const stampContext={ready:true,clubId:largeClub,principal:JSON.stringify([auth.uid,auth.clubId,auth.generation,auth.role,auth.coachBranch,auth.ready]),config:largeConfig};
    window.__receiptSettingsAuthority=stampContext;
    const stamp=FinanceService.getVerifiedFinancialMonthStamp('2026-01');
    Object.assign(window.__store,{_activeTxProjectionEpoch:epoch,_activeTxReadMode:'canonical',
        transactionCoverage:{clubId:largeClub,month:'2026-01',readMode:'canonical',ready:true,complete:true,pageServerComplete:true,
            pageEvidence:{epoch,meta:{canonical:{trusted:true,financialMonthStamp:stamp}},rows:{canonical:latest.transactions}}}});
    assert.equal(FinanceService.getCurrentMonthProjection({month:'2026-01'}).complete,false);
    assert.equal((await FinanceService.verifyCurrentMonthProjection({month:'2026-01'})).complete,true);
    const currentProof = await monthView({month:'2026-01'});
    assert.equal(currentProof.serverComplete,true);
    assert.equal(currentProof.countQueryCount,1);
    window.__store.transactionCoverage.pageEvidence.meta.canonical.trusted=false;
    assert.equal(FinanceService.getCurrentMonthProjection({month:'2026-01'}).complete,false);
    window.__store.transactionCoverage.pageEvidence.meta.canonical.trusted=true;
    window.__receiptSettingsAuthority={...stampContext,config:{...largeConfig,financialMonthCoverage:{...marker,revision:'synthetic-proof-r2'}}};
    assert.equal(FinanceService.getCurrentMonthProjection({month:'2026-01'}).complete,false);
    report('Listener projection retains same-scope and stamp checks; write uses an independent count');

    await change(largeClub,['settings','main_config'],canonicalBase);
    const noMarker=await monthView({month:'2026-01'});
    assert.equal(noMarker.serverComplete,false);
    report('legacy-listener-switch-alone-does-not-prove-cutover',evidenceMetrics(noMarker));

    const preview=auditSyntheticFixture(smallClub,'test-audit-read-only',['2026-01','2026-05'],legacyRows);
    assert.equal(preview.checks['2026-01'].status,'FAIL');
    assert.deepEqual(preview.checks['2026-01'].missing,['unindexed']);
    assert.equal(preview.checks['2026-05'].status,'FAIL');
    report('offline-audit-rejects-missing-index-proof');
    fs.writeFileSync(process.argv[2],JSON.stringify({status:'PASS',projectId,cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(process.argv[2],JSON.stringify({status:'FAIL',projectId,cases,error:error.message},null,2)+'\n');
    throw error;
} finally {
    await env.cleanup();
}
