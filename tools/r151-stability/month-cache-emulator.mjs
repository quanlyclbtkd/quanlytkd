import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as sdk from 'firebase/firestore';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [source, variant, output] = process.argv.slice(2);
const port = Number(/^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1]);
const projectId = process.env.GCLOUD_PROJECT;
assert(output && port && projectId === 'demo-r151-stats' && ['red','green'].includes(variant));
const root = path.resolve(source), clubId = 'demo-r151-stats-club', uid = 'demo-r151-stats-admin';
const month = new Date(Date.now()+7*3600000).toISOString().slice(0,7);
const load = file => import(pathToFileURL(path.join(root,file)).href);
const marker = 'server-count-and-rows-v1';
const config = {canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[month],
    financialMonthCoverage:{schema:'r14-financial-month-coverage-v1',clubId,revision:'demo-first',
        months:{[month]:{receipts:2,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)}}}};
const env = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port,rules:fs.readFileSync(path.join(root,'firestore.rules'),'utf8')}});
const db = env.authenticatedContext(uid).firestore(), observer = env.authenticatedContext('demo-stats-observer',{role:'super_admin'}).firestore();
const actor = {ready:true,clubId,uid,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
const club = client => sdk.doc(client,'clubs',clubId);
const stats = client => sdk.doc(club(client),'stats',month.replace('-','_'));
const tx = (client,id) => sdk.doc(club(client),'transactions',id);
const cases = [];
let sdkCalls = [], commits = [], revision = 0, onStatsTransaction;
const trusted = {fromCache:false,hasPendingWrites:false};
const fixtureProfile = {profileId:'r151-stats-student',status:'active',branch:'CS1',tuitionFee:100000};
const payment = {type:'Học phí',amount:100000,txMonth:month,accountingMonths:[month],date:month+'-04',
    packageMonths:[month],profileId:fixtureProfile.profileId,branch:'CS1'};
globalThis.window = globalThis;
window.__store = {clubId,db,_activeTxListenerMonth:month,_activeTxProjectionEpoch:{},_activeTxReadMode:'canonical',
    currentUser:{uid},profiles:{[fixtureProfile.profileId]:fixtureProfile}};
window.__verifiedAuthContextState = actor;
window.getProfilesListenerMetrics = () => ({
    fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,
    fullAuthoritySnapshotCount:Object.keys(window.__store.profiles).length,authorityClubId:clubId,activeOwnerUid:actor.uid,
    authoritySessionEpoch:actor.generation,authoritySnapshotVersion:1,
});
window.__receiptSettingsAuthority = {ready:true,clubId,config,
    principal:JSON.stringify([actor.uid,actor.clubId,actor.generation,actor.role,actor.coachBranch,actor.ready])};
window.userRole = 'admin';
window.getAppContext = () => ({clubId,db});
window.getCanonicalTransactionReadMode = () => 'canonical';
window.ProductionAuthorityPolicy = {mode:'client-only',statsWriter:'client'};
const ui = new Map();
globalThis.document = { getElementById(id) {
    if (!ui.has(id)) ui.set(id,{value:id === 'filterMonth' ? month : '',innerText:'',style:{}});
    return ui.get(id);
} };

window._fb_init = {...sdk,
    async getDocFromServer(ref) { sdkCalls.push({kind:'point'}); return sdk.getDocFromServer(ref); },
    async getCountFromServer(ref) {
        const snap=await sdk.getCountFromServer(ref);
        sdkCalls.push({kind:'count',count:snap.data().count});
        return snap;
    },
    async getDocsFromServer(ref) {
        const snap=await sdk.getDocsFromServer(ref);
        sdkCalls.push({kind:'page',rows:snap.size,metadata:snap.metadata});
        return snap;
    },
    writeBatch(ref) {
        const batch=sdk.writeBatch(ref), sent=[];
        return { set(target,payload,options) { sent.push({target:target.path,payload}); batch.set(target,payload,options); },
            async commit() { await batch.commit(); commits.push(sent); } };
    },
    async runTransaction(client, run, options) {
        let applied;
        const result=await sdk.runTransaction(client, async operation => {
            const sent=[];
            applied=sent;
            const scope = { async get(...args) {
                sdkCalls.push({kind:'stats-point'});
                await onStatsTransaction?.();
                return operation.get(...args);
            }, set(target,payload,settings) { sent.push({target:target.path,payload}); operation.set(target,payload,settings); } };
            return run(scope);
        },options);
        if (applied.length) commits.push(applied);
        return result;
    },
};
const { FinanceService } = await load('js/services/finance.service.js');
window.FinanceService = FinanceService;
await load('js/core/tuitionDebtCanonical.js');
const { TuitionCommandBoundary } = await load('js/core/tuitionCommandBoundary.js');
const { computeClubStatsCache, syncClubStatsCache } = await load('js/core/clubStatsAutoCache.js');
const { updateSummaryNumbers } = await load('js/modules/dashboard.js');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const buildCoverage = new Function(app.slice(app.indexOf('    function _buildTransactionCoverage('),app.indexOf('    function _resetTransactionCoverage('))
    + '\nreturn _buildTransactionCoverage;')();
const setListener = (rows, metadata = trusted, overrides = {}) => {
    const epoch=window.__store._activeTxProjectionEpoch;
    const server=metadata.fromCache === false && metadata.hasPendingWrites === false;
    const raw=buildCoverage({clubId,month,readMode:'canonical',sourceSeen:{canonical:true},sourceCounts:{canonical:rows.length},mergedCount:rows.length});
    window.__store.transactions = rows;
    window.__store.transactionCoverage = {...raw,pageServerComplete:server && raw.complete,
        pageEvidence:{epoch,meta:{canonical:{trusted:server,financialMonthStamp:FinanceService.getVerifiedFinancialMonthStamp(month),revision:++revision}},
            rows:{canonical:rows}},...overrides};
    return window.__store.transactionCoverage;
};
const lastAmounts = async () => {
    const [a,b] = await Promise.all([sdk.getDocFromServer(club(observer)),sdk.getDocFromServer(stats(observer))]);
    const root = a.data(), doc = b.data();
    return { rootRevenue:root.cachedCurrentMonthRevenue ?? null, statsRevenue:doc?.income?.total ?? null,
        rootActive:root.cachedActiveCount ?? null, statsActive:doc?.activeCount ?? null,
        rootCoverage:root.cacheCoverage || null, statsCoverage:doc?.cacheCoverage || null };
};
function display(amount) {
    updateSummaryNumbers({selMonth:month,incTuition:amount,expTotal:0});
    return document.getElementById('totalIncomeDashboard').innerText;
}
const readRows = async () => (await sdk.getDocsFromServer(sdk.collection(club(observer),'transactions'))).docs
    .map(row => ({...row.data(),id:row.id}));
const resetCounters = () => { sdkCalls=[]; commits=[]; };
const verifiedWrites = () => commits.filter(items => items.some(entry=>entry.payload.cacheCoverage?.financeComplete === true)).length;
const record = (name, detail) => cases.push({name,status:'PASS',...detail});

async function checkSharedProof() {
    setListener(await readRows());
    let manual;
    if (process.env.R151_SYNC_SCOPED_OUTCOME==='1') {
        let reached,release;
        const insideTransaction=new Promise(resolve=>{reached=resolve;});
        const resume=new Promise(resolve=>{release=resolve;});
        onStatsTransaction=()=>{
            onStatsTransaction=null;
            reached();
            return resume;
        };
        const verifying=syncClubStatsCache('manual');
        await insideTransaction;
        const focus=syncClubStatsCache('window-focus');
        release();
        manual=await verifying;
        const trailing=await focus;
        assert.equal(trailing.reason,'unchanged-payload');
        record('Nút xác minh nhận đúng kết quả dù lượt focus chạy tiếp',{manual:manual.reason,trailing:trailing.reason});
    } else manual=await syncClubStatsCache('manual');
    assert.equal(manual.financialStatsWriteOk,true);
    const fromA=await lastAmounts();
    assert.equal(fromA.rootRevenue,200000);
    assert.deepEqual(fromA.rootCoverage,fromA.statsCoverage);
    const separateDb=env.authenticatedContext(uid).firestore();
    const separateWriter=await import(pathToFileURL(path.join(root,'js/core/clubStatsAutoCache.js')).href+'?native-session=B');
    window.__store.db=separateDb;
    window.getAppContext=()=>({clubId,db:separateDb});
    actor.sessionEpoch++;
    window.__store._activeTxProjectionEpoch={};
    FinanceService.invalidateMonthProjection();
    const syncB=separateWriter.syncClubStatsCache;
    const observe=async()=>{
        const rootSnap=await sdk.getDocFromServer(club(separateDb));
        syncB.observeFinancePublication?.(clubId,separateDb,rootSnap);
    };
    const emit=async(changes=[],metadata=trusted)=>{
        const serverRows=(await sdk.getDocsFromServer(sdk.query(sdk.collection(club(separateDb),'transactions'),
            sdk.where('accountingMonths','array-contains',month)))).docs.map(doc=>({...doc.data(),id:doc.id}));
        const coverage=setListener(serverRows,metadata);
        syncB.notifyFinanceCoverage?.(coverage,{trusted:!metadata.fromCache&&!metadata.hasPendingWrites,
            fromCache:metadata.fromCache,pending:metadata.hasPendingWrites,changes});
    };
    await observe();
    await emit();
    resetCounters();
    window.__store.profiles.second={status:'active'};
    await syncB('window-focus');
    const fromB=await lastAmounts();
    assert.equal(fromB.rootRevenue,200000);
    assert.equal(fromB.rootActive,2);
    assert.equal(fromB.statsActive,2);
    assert.equal(sdkCalls.length,0);
    assert.equal(fromB.rootCoverage.financeState,variant==='red'?'FINANCIAL_COVERAGE_UNVERIFIED':'VERIFIED_COMPLETE');
    assert.deepEqual(fromB.rootCoverage,fromB.statsCoverage);
    if (variant==='green') {
        assert.deepEqual(fromB.rootCoverage,fromA.rootCoverage);
        assert(commits.flat().every(({payload})=>!Object.hasOwn(payload,'cacheCoverage')));
    }
    record('SDK/Rules: B cập nhật 2 hội viên khi sổ thu không đổi',{before:fromA,after:fromB,sdkCalls,commits});
    if (variant==='red') return;

    for (const [type,id,value,amount] of [
        ['added','r151-03',{...payment,amount:90000},290000],
        ['modified','r151-02',{...payment,branch:'CS2',profileId:'r151-other-student'},290000],
        ['removed','r151-03',null,200000],
        ['removed','r151-02',{...payment,date:'2027-01-04',txMonth:'2027-01',accountingMonths:['2027-01'],
            packageMonths:['2027-01'],profileId:'r151-other-student'},100000],
    ]) {
        const before=await lastAmounts();
        await env.withSecurityRulesDisabled(ctx=>{
            const ref=tx(ctx.firestore(),id);
            return value ? sdk.setDoc(ref,value) : sdk.deleteDoc(ref);
        });
        resetCounters();
        await emit([[id,type]]);
        await syncB('window-focus');
        const invalidated=await lastAmounts();
        assert.equal(invalidated.rootCoverage.financeState,'FINANCIAL_COVERAGE_UNVERIFIED');
        assert.equal(invalidated.rootCoverage.financialPublicationId,before.rootCoverage.financialPublicationId);
        assert.equal(invalidated.rootRevenue,before.rootRevenue);
        assert.deepEqual(invalidated.rootCoverage,invalidated.statsCoverage);
        assert(sdkCalls.some(call=>call.kind==='stats-point'));
        assert(commits.some(commit=>commit.length===2 && commit.every(write=>write.payload.cacheCoverage?.financeComplete===false)));
        const invalidation={sdkCalls,commits};
        if (type!=='modified') {
            const entry=config.financialMonthCoverage.months[month];
            entry.receipts += type==='added' ? 1 : -1;
            config.financialMonthCoverage.revision += 'x';
            await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(sdk.doc(club(ctx.firestore()),'settings','main_config'),config));
        }
        await emit();
        resetCounters();
        const next=await syncB('manual');
        assert(next.financialStatsWriteOk,next.financeVerificationCode);
        const confirmed=await lastAmounts();
        assert.equal(confirmed.rootRevenue,amount);
        assert.equal(confirmed.statsRevenue,amount);
        assert.deepEqual(confirmed.rootCoverage,confirmed.statsCoverage);
        assert.notEqual(confirmed.rootCoverage.financialReceiptDigest,before.rootCoverage.financialReceiptDigest);
        assert.notEqual(confirmed.rootCoverage.financialPublicationId,before.rootCoverage.financialPublicationId);
        await observe();
        record('SDK/Rules: '+type+' '+id,{before,invalidated,confirmed,invalidation,verification:{sdkCalls,commits}});
    }
}

try {
    await env.withSecurityRulesDisabled(async context => {
        const fixture = context.firestore(), batch=sdk.writeBatch(fixture);
        batch.set(club(fixture),{clubName:'Demo thống kê R15.1',accountStatus:'active',expiryDate:'2099-12-31'});
        batch.set(sdk.doc(fixture,'users',uid),{role:'admin',clubId,status:'active'});
        batch.set(sdk.doc(club(fixture),'settings','main_config'),config);
        batch.set(tx(fixture,'r151-01'),payment);
        batch.set(tx(fixture,'r151-02'),{...payment,profileId:'r151-other-student'});
        await batch.commit();
    });
    if (process.env.R151_NATIVE_PUBLICATION === '1') await checkSharedProof();
    else {
    const rows = await readRows(), before = await lastAmounts();
    setListener(rows);
    await syncClubStatsCache();
    assert.equal((await lastAmounts()).rootRevenue,200000);
    resetCounters();
    setListener(rows.slice(1));
    const tuition = await TuitionCommandBoundary.resolveTuitionSettlementForWrite({profile:fixtureProfile,studentName:fixtureProfile.profileId,
        targetMonths:[month],expectedContext:FinanceService.captureFinancialWriteContext()});
    assert.equal(tuition.status,'PAID');
    const incomplete = computeClubStatsCache(month);
    assert.equal(incomplete.financeComplete,variant === 'red');
    assert.equal(incomplete.monthlyIncome,variant === 'red' ? 100000 : null);
    await syncClubStatsCache();
    const after=await lastAmounts();
    assert.equal(after.rootRevenue,variant === 'red' ? 100000 : 200000);
    assert.equal(after.statsRevenue,after.rootRevenue);
    assert.deepEqual(after.rootCoverage,after.statsCoverage);
    assert.equal(verifiedWrites(),variant === 'red' ? 1 : 0);
    record('Listener thiếu đúng phiếu của võ sinh đã thu',{
        tuition:tuition.status,before,after,computed:incomplete.monthlyIncome,complete:incomplete.financeComplete,
        displayed:display(100000),sdkCalls,verifiedCommits:verifiedWrites(),
    });

    if (variant === 'green') {
        for (const [name,list,metadata,code] of [
            ['Đủ số lượng nhưng sai ID',[rows[0],{...rows[1],id:'another-id'}],trusted,'finance/projection-source-mismatch'],
            ['Cùng ID nhưng sai số tiền',[{...rows[0],amount:120000},rows[1]],trusted,'finance/projection-source-mismatch'],
            ['Cache',rows,{...trusted,fromCache:true},'finance/snapshot-unverified'],
            ['Pending',rows,{...trusted,hasPendingWrites:true},'finance/snapshot-unverified'],
        ]) {
            resetCounters();
            setListener(list,metadata);
            const result=await syncClubStatsCache();
            assert.equal(result.financeVerificationCode,code);
            assert.equal(verifiedWrites(),0);
            const preserved=await lastAmounts();
            assert.equal(preserved.rootRevenue,200000);
            assert.equal(preserved.rootActive,1);
            assert.equal(preserved.statsActive,1);
            assert.equal(display(100000),'—');
            record(name,{code,after:preserved,sdkCalls,verifiedCommits:0});
        }
        resetCounters();
        setListener(rows);
        await syncClubStatsCache();
        const verified=await lastAmounts();
        assert.equal(verified.rootCoverage.financialProof,marker);
        assert.equal(verified.statsRevenue,200000);
        assert.equal(display(100000),'200.000 ₫');
        assert.equal(verifiedWrites(),1);
        record('Máy chủ và listener khớp đủ hai phiếu',{after:verified,displayed:display(100000),sdkCalls,verifiedCommits:1});

        resetCounters();
        setListener(rows);
        onStatsTransaction = async () => {
            onStatsTransaction = null;
            window.__store._activeTxProjectionEpoch = {};
            setListener(rows);
        };
        const stale=await syncClubStatsCache();
        assert.equal(stale.stale,true);
        assert.equal(verifiedWrites(),0);
        record('Epoch đổi giữa bằng chứng và ghi cả hai tài liệu',{code:stale.reason,sdkCalls,verifiedCommits:0});

        setListener(rows,trusted,{reason:'financial-integrity-review',financialIntegrityIssues:[{id:'r151-review',code:'DEMO_REVIEW'}],pageServerComplete:false});
        await syncClubStatsCache('manual');
        assert.equal((await lastAmounts()).rootCoverage.financeState,'FINANCIAL_REVIEW_REQUIRED');
        resetCounters();
        setListener(rows);
        const recovered=await syncClubStatsCache();
        const published=await lastAmounts();
        assert(recovered.ok && recovered.financialStatsWriteOk);
        assert.equal(published.rootCoverage.financeState,'RECOVERED_COMPLETE');
        assert.deepEqual(published.rootCoverage,published.statsCoverage);
        record('Đối soát lại cache theo marker review',{after:published,sdkCalls,verifiedCommits:verifiedWrites()});

        resetCounters();
        FinanceService.invalidateMonthProjection();
        assert.equal(display(100000),'—');
        await syncClubStatsCache('window-focus');
        assert.equal(sdkCalls.length,0);
        assert.equal(verifiedWrites(),0);
        record('Lượt tự động sau khi bằng chứng trước ghi hết hiệu lực',{sdkCalls,verifiedCommits:0});
    }
    }
    fs.writeFileSync(output,JSON.stringify({status:'PASS',variant,runtimeSHA256:runtimeHash(root),month,cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(output,JSON.stringify({status:'FAIL',variant,runtimeSHA256:runtimeHash(root),month,cases,sdkCalls,commits,
        error:String(error.stack)},null,2)+'\n');
    throw error;
} finally { await env.cleanup(); }
