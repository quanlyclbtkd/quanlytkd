// Uses the same actual-source and held-SDK model as the archived RED probe.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256} from '../r13a-current-test/r13a2c-candidate-authority.mjs';
import {Store} from '../inventory-stock-r1/harness.mjs';
import {HANDLER_START,HANDLER_END} from './policy.mjs';
import {FIXTURE_USER_AGENT} from '../financial-audit-scheduling-optimization-r1-1/reference.mjs';

export const MONTH='2026-11';
export const STUDENT_A='Fixture A', STUDENT_B='Fixture B';
export const tick=()=>new Promise(resolve=>setImmediate(resolve));
export function barrier() {
    let resolve, reject;
    const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail;});
    return {promise,resolve,reject};
}
export async function until(check,label) {
    for(let step=0;step<60;step++) {
        if(check()) return;
        await tick();
    }
    assert.fail('Missing fixture transition: '+label);
}

export async function loadFixtureAuthority(root) {
    const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
    const load=(name,version='')=>import(pathToFileURL(path.join(root,name)).href+version);
    const source=(start,end)=>{
        const left=app.indexOf(start),right=app.indexOf(end,left);
        assert.ok(left>=0 && right>left,start);
        return app.slice(left,right);
    };
    globalThis.window=globalThis;
    process.env.TZ='Asia/Ho_Chi_Minh';
    const RealDate=globalThis.Date;
    const wallTime=RealDate.UTC(2026,10,26,10);
    globalThis.Date=class FixtureDate extends RealDate {
        constructor(...args) { super(...(args.length?args:[wallTime])); }
        static now() { return wallTime; }
    };
    Object.defineProperty(globalThis,'navigator',{configurable:true,
        value:Object.freeze({userAgent:FIXTURE_USER_AGENT})});
    window.userRole='admin';
    await load('js/core/transactionCanonicalBoundary.js');
    await load('js/core/tuitionDebtCanonical.js');
    const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
    const typed = html.match(/examFinancialDocument[.]js([?]v=[^'"]+)/u);
    const version=typed?.[1] || '?v=a9r18-inventory-stock-authority-r1-20261108';
    const financialDocument = typed ? await load('js/core/examFinancialDocument.js',version) : null;
    const {FinanceService}=await load('js/services/finance.service.js',version);
    const {InventoryService}=await load('js/services/inventory.service.js',version);
    const {TuitionCommandBoundary}=await load('js/core/tuitionCommandBoundary.js',version);
    const {initFinancialActionAuditGuard}=await load('js/core/financialActionAuditGuard.js','?v=a9r18-fin-delete-context-tail-r1-2a1-20261102');
    const format=await load('js/utils/format.js','?v=production-security-trust-boundary-release-assurance-20260816-v5u6h');
    const guard=initFinancialActionAuditGuard();
    assert.ok(guard.state.enabled && guard.state.persistEnabled);
    const handler=source(HANDLER_START,HANDLER_END);
    const code=[
        source('const _canonicalTxPayload =','// H8R2 F3: fail-closed local fallback only.'),
        source('window.buildPaymentBundleTransaction = function(payload) {','// Phase 12: expandTransactionComponentsForAccounting'),
        source('window.buildCanonicalExamPaymentLedger = function(options) {','// Phase 4K-5R — Helpers:'),
        source('window.buildMultiItemTuitionPackageMonths =','window.debugMultiItemTuitionPackageCoverage'),
        handler,
    ].join('\n');
    const sourceHash=runtimeHash(root);
    return {serverStockAuthority:sourceHash===R13A16_RUNTIME_SHA256,r13a4:[R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256].includes(sourceHash),handler,code,FinanceService,InventoryService,TuitionCommandBoundary,format,guard,financialDocument};
}

let scenarioGeneration=0;
const formKinds={
    tuition:['tuition'],exam:['exam'],inventory:['inventory'],inventoryDebt:['inventoryDebt'],other:['other'],
    tuitionExam:['tuition','exam'],tuitionInventory:['tuition','inventory'],mixedNonTuition:['exam','inventoryDebt','other'],
};
const amount={tuition:250000,exam:80000,inventory:150000,inventoryDebt:60000,other:30000};

export function openFixture(auth,id,options={}) {
    const {FinanceService,InventoryService,TuitionCommandBoundary,format,guard}=auth;
    const originalGeneration=++scenarioGeneration;
    const store=new Store(9);
    store.enforceStockRules=auth.serverStockAuthority;
    const db={fixture:true}, initialClub='A';
    const profiles=Object.fromEntries([STUDENT_A,STUDENT_B].map((name,index)=>[name,{
        profileId:'profile-'+index,displayName:name,branch:'CS1',joinDate:'2026-08-05',
        status:'active',tuitionFee:amount.tuition,paidUntil:'2026-10',paidMonths:[],
        ...(name===STUDENT_A ? options.profile : {}),
    }]));
    for(const [name,data] of Object.entries(profiles)) store.seed('clubs/A/profiles/'+name,data);
    store.seed('clubs/A/inventory/debt-1',{id:'debt-1',type:'Xuất bán',category:'Võ phục',size:'170',qty:1,amount:amount.inventoryDebt,unpaid:true});
    window.userRole='admin';
    const actor={uid:'fixture-admin',email:'admin@example.invalid'};
    const context=(club,user,generation,ready=true)=>{
        window.currentClubId=club;
        window.currentUserUid=user.uid;
        window.currentUserEmail=user.email;
        window.__verifiedAuthContextState={uid:user.uid,clubId:club,ready,generation,
            sessionEpoch:generation,authGeneration:generation,role:window.userRole};
    };
    context(initialClub,actor,originalGeneration);
    const supportsMonthProof=typeof FinanceService.getVerifiedFinancialMonthStamp==='function';
    const alwaysReadsMonth=typeof FinanceService.getCurrentMonthProjection==='function';
    if (supportsMonthProof) window.getCanonicalTransactionReadMode=()=>options.reads ? 'legacy' : 'canonical';
    const mode=window.getCanonicalTransactionReadMode(initialClub,MONTH);
    window.__store={db,clubId:initialClub,auth:{currentUser:actor},currentUser:actor,profiles,transactions:[],
        allTransactions:[],invRef:{path:'clubs/A/inventory'},colRef:{path:'clubs/A/transactions'},_activeTxReadMode:mode,
        _activeTxProjectionEpoch:originalGeneration,transactionCoverage:{clubId:initialClub,month:MONTH,ready:true,
            complete:!options.reads,pageServerComplete:!options.reads,readMode:mode,pageEvidence:{epoch:originalGeneration}}};
    if (supportsMonthProof && !options.reads) {
        const current=window.__verifiedAuthContextState;
        window.__receiptSettingsAuthority={
            ready:true, clubId:initialClub,
            principal:JSON.stringify([current.uid,current.clubId,current.generation,current.role,current.coachBranch,current.ready]),
            config:{canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[MONTH],
                financialMonthCoverage:{schema:'r14-financial-month-coverage-v1',clubId:initialClub,revision:'fixture-r823',
                    months:{[MONTH]:{receipts:0,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)}}}},
        };
        const evidence=window.__store.transactionCoverage.pageEvidence;
        evidence.meta={canonical:{trusted:true,financialMonthStamp:FinanceService.getVerifiedFinancialMonthStamp(MONTH)}};
        evidence.rows={canonical:[]};
    }
    window.allProfiles=profiles; window.allTransactions=[];
    if (FinanceService.stageExamReceipt) {
        window.__store.clubData = { examQuarterSealV1: { phase:'active', schema:'guarded-receipt-v1', revision:'fixture-r9',
            periods:{ '2026-Q4':{ unresolved:0, historyDigest:'a'.repeat(64) } } } };
        window.FinanceService = FinanceService;
    } else if (FinanceService.examWriteHoldMessage) {
        // The reference fixture exercises the existing component plans with a synthetic SDK.
        // Real quarter admission is covered by a separate fail-closed Emulator fixture.
        const { examWriteHoldMessage, ...planService } = FinanceService;
        window.FinanceService = { ...planService, async resolveExamPaymentForWrite({ month }) {
            const evidence = await planService.getCompleteMonthEvidence({ month });
            if (!evidence.serverComplete || !evidence.contextStillCurrent) return { status: 'UNKNOWN' };
            return { status: evidence.rows.some(row => planService.isExamPaymentRecord(row)) ? 'PAID' : 'VERIFIED_UNPAID' };
        }};
    } else window.FinanceService=FinanceService;
    window.InventoryService=InventoryService;
    window.formatMonthCompact=format.formatMonthCompact;
    window.formatTuitionMonthList=months=>format.formatMonthCompact(months.join(','));
    window.normalizeTuitionMonthForMultiItem=value=>format.normalizeYYYYMM(value);
    window.addMonthsForMultiItem=(...args)=>format.addMonthsToYYYYMM(...args);
    window.buildMultiItemTuitionPackageMonths=undefined;
    window.__miManualTuitionPackage=null;
    const started=performance.now(), events=[], pend=[], calls=[], receipts=[], audits=[];
    const scheduling = guard.state.beforeScheduling;
    const scheduledStart = scheduling?.eligible ?? 0;
    const operations=new AsyncLocalStorage();
    const auditFlags=()=>({persistEnabled:guard.state.persistEnabled,guardEnabled:guard.state.enabled});
    const emit=(kind,data={})=>events.push({seq:events.length+1,ms:Number((performance.now()-started).toFixed(5)),kind,
        operation:operations.getStore()??null,...data});
    const eventsOf=kind=>events.filter(e=>e.kind===kind);
    guard.state.auditTrail.push=function(record) {
        const result=Array.prototype.push.call(this,record);
        emit('logical-audit',{stage:record.stage,action:record.action,record:structuredClone(record)});
        return result;
    };
    if(scheduling) scheduling.recent.push=function(row) {
        const result=Array.prototype.push.call(this,row);
        emit('audit-disposition',{...row});
        return result;
    };
    const deniedApi=method=>()=>{emit('forbidden-io',{method});throw Error('Unhandled SDK call '+method);};
    store.beforeCommit=async({ops,attempt})=>{
        const gate=barrier();
        const plan=ops.map(([kind,ref,data,settings])=>({kind,path:ref.path,data,settings:settings??null}));
        pend.push({gate,plan,attempt,held:true,operation:operations.getStore()});
        emit('primary-plan-ready',{attempt,plan});
        await gate.promise;
    };
    store.afterAck=async()=>emit('primary-ack');
    const sdkBase=store.sdk('mi');
    const firstRead=options.readBarrier ? barrier() : null;
    const sdk={
        ...sdkBase,
        ...(supportsMonthProof ? {
            collection(db,...parts) {
                const ref=sdkBase.collection(db,...parts);
                return {...ref,parent:{id:parts[1],path:parts.slice(0,-1).join('/')}};
            },
            doc(first,...parts) {
                return first?.path && parts.length ? sdkBase.doc(db,first.path,...parts) : sdkBase.doc(first,...parts);
            },
        } : {}),
        query:(ref,...clauses)=>({ref,clauses}),
        where:(field,op,value)=>({field,op,value}),
        or:(...clauses)=>({operator:'or',clauses}),
        limit:value=>({limit:value}),
        getDoc:deniedApi('getDoc'),
        async getDocFromServer(ref) {
            if (supportsMonthProof && ref.path === 'clubs/A/settings/main_config') return Promise.resolve({
                exists:()=>true, metadata:{fromCache:false,hasPendingWrites:false},data:()=>window.__receiptSettingsAuthority?.config || {},
            });
            if (ref.path === 'clubs/A') return Promise.resolve({
                exists: () => true,
                metadata: { fromCache: false, hasPendingWrites: false },
                data: () => window.__store.clubData,
            });
            if (ref.path?.startsWith('clubs/A/profiles/')) {
                emit('evidence-getDocFromServer',{path:ref.path});
                if(firstRead && eventsOf('evidence-getDocFromServer').length + eventsOf('evidence-getDocsFromServer').length === 1) await firstRead.promise;
                const name=ref.path.slice('clubs/A/profiles/'.length), data=profiles[name];
                return {exists:()=>!!data,metadata:{fromCache:options.reads==='cache',hasPendingWrites:false},data:()=>data};
            }
            if (auth.financialDocument && ref.path === 'clubs/A/examObligations/2026-Q4') {
                // Test only the committed snapshot interface used by the actual FinanceService.
                return Promise.resolve({
                    exists: () => true,
                    metadata: { fromCache: false, hasPendingWrites: false },
                    data: () => ({
                        schema: 'trusted-exam-quarter-v2', financialSchema: 'typed-payment-parts-v2',
                        phase: 'ACTIVE', period: '2026-Q4', revision: 'fixture-r9',
                        unresolved: 0, blockedProfiles: {}, historyDigest: 'a'.repeat(64),
                    }),
                });
            }
            assert.match(ref.path,/^clubs\/A\/examObligations\/2026-Q4\/participants\//u);
            return sdkBase.getDoc(ref);
        },
        setDoc:deniedApi('setDoc'), updateDoc:deniedApi('updateDoc'), deleteDoc:deniedApi('deleteDoc'),
        onSnapshot:deniedApi('onSnapshot'),
        documentId:()=> '__name__', orderBy:(...args)=>({orderBy:args}), startAfter:value=>({startAfter:value}),
        getCountFromServer:async()=>({data:()=>({count:0})}),
        async getDocsFromServer(query) {
            if (query?.ref?.path === 'clubs/A/transactions') {
                emit('evidence-getDocsFromServer',{path:query.ref.path,clauses:query.clauses});
                if(firstRead && eventsOf('evidence-getDocFromServer').length + eventsOf('evidence-getDocsFromServer').length === 1) await firstRead.promise;
                return {docs:[],size:0,empty:true,metadata:{fromCache:false,hasPendingWrites:false}};
            }
            throw new assert.AssertionError({message:'Unexpected getDocsFromServer '+String(query?.ref?.path||'')});
        },
        async getDocs(query) {
            assert.ok(options.reads || alwaysReadsMonth,'Unexpected evidence query');
            emit('evidence-getDocs',{path:query.ref.path,clauses:query.clauses});
            if(firstRead && eventsOf('evidence-getDocs').length===1) await firstRead.promise;
            return {docs:[],empty:true,metadata:{fromCache:options.reads==='cache',hasPendingWrites:false}};
        },
        writeBatch(...args) {
            if(options.failPreparation) {emit('primary-preparation-rejected');throw Error('fixture native preparation exception');}
            const batch=sdkBase.writeBatch(...args), commit=batch.commit;
            batch.commit=()=>{
                emit('native-submit',{transport:'batch',returnedPromise:!options.syncCommitThrow});
                if(options.syncCommitThrow) throw Error('fixture synchronous native exception');
                return Reflect.apply(commit,batch,[]);
            };
            return batch;
        },
        runTransaction(...args) {
            emit('native-submit',{transport:'transaction'});
            return sdkBase.runTransaction(...args);
        },
        addDoc(ref,record) {
            assert.ok(/^clubs\/[^/]+\/(?:financial_audit|fee_audit)$/.test(ref.path));
            const isAudit=ref.path.endsWith('/financial_audit');
            emit(isAudit?'audit-addDoc':'fee-audit-addDoc',{path:ref.path,stage:record.stage,
                intentId:record.intentId,record:structuredClone(record),sdkClubs:[window.__store.clubId,window.currentClubId],
                activeUid:window.__store.auth?.currentUser?.uid,
                wasInMemory:isAudit?guard.state.auditTrail.includes(record):null});
            if(isAudit&&options.auditThrows===record.stage) throw Error('fixture synchronous audit exception');
            if(isAudit&&options.auditRejects===record.stage) return Promise.reject(Error('fixture audit rejection'));
            if(isAudit&&options.auditHeld===record.stage) {
                const gate=barrier();
                audits.push({gate,stage:record.stage});
                return gate.promise;
            }
            return Promise.resolve({id:'fixture-log'});
        },
    };
    window._fb_init=sdk;
    window.FinancialActionAuditGuard=options.withoutBeforeAPI
        ? {...guard,beginBoundedFinancialAuditBefore:undefined} : guard;
    window.guardFinancialWriteIntent=(...args)=>{
        emit('guard-call',{action:args[0]});
        const intent=guard.guardFinancialWriteIntent(...args);
        emit('guard-result',{intentId:intent.intentId,accepted:intent.ok,action:intent.action,club:intent.clubId,
            user:structuredClone(intent.user),student:intent.payload.studentName});
        return intent;
    };
    window.isFinancialWriteAllowed=guard.isAllowed;
    window.recordFinancialActionAudit=function(action,stage,payload,options) {
        const intent=options?.intent;
        emit('audit-stage-request',{action,stage,student:payload?.studentName,intentId:intent?.intentId,
            trusted:guard.state.guards.includes(intent)});
        return Reflect.apply(guard.recordFinancialActionAudit,this,arguments);
    };
    const heldSettlement=options.holdSettlement ? barrier() : null;
    window.TuitionCommandBoundary={
        ...TuitionCommandBoundary,
        async resolveTuitionSettlementForWrite(...args) {
            emit('settlement-entry',{student:args[0].studentName});
            if(heldSettlement) await heldSettlement.promise;
            const out=await TuitionCommandBoundary.resolveTuitionSettlementForWrite(...args);
            emit('settlement-result',{status:out.status,reason:out.reason,code:out.code});
            return out;
        }
    };
    window.showToast=message=>emit('toast',{message:String(message)});
    window.mergeTransactionIntoRuntimeStore=row=>{window.__store.transactions.push(row);emit('projection',{dataset:'transactions'});};
    window.mergeInventoryIntoRuntimeStore=()=>emit('projection',{dataset:'inventory'});
    window.notifyInventoryMutation=()=>emit('projection',{dataset:'inventory evidence'});
    window.exportReceipt=(...args)=>{
        const kind=args[7], student=args[0];
        const gate=options.receiptBarrier && kind==='BIÊN LAI THU TIỀN' ? barrier() : null;
        const row={held:!!gate,gate,student,kind};
        receipts.push(row);
        emit('receipt-invoked',{student,title:kind,rows:structuredClone(args[8])});
        return gate ? gate.promise : Promise.resolve({ok:true});
    };

    const form=Object.fromEntries(Object.entries({mi_name:STUDENT_A,mi_tuition_month:MONTH,mi_tuition_pkg:'1',
        mi_tuition_actual:'0',mi_inv_category:'Võ phục',mi_inv_size_select:'170',mi_inv_size_text:'170',
        mi_inv_qty:'1',mi_inv_price_actual:'0',mi_inv_total_actual:'0',mi_exam_title:'Fixture exam',
        mi_exam_actual:'0',mi_other_desc:'Fixture other',mi_other_actual:'0',multiItemModal:''})
        .map(([key,value])=>[key,{value,style:{display:'flex'},options:[],selectedIndex:0,getAttribute:()=>null}]));
    for(const key of ['mi_inv_toggle','mi_exam_toggle','mi_other_toggle','mi_tuition_enabled']) form[key]={checked:false};
    let debtChecked=false;
    const document={getElementById:id=>form[id]??null,querySelectorAll:selector=>
        selector==='.mi-inv-debt-check:checked'&&debtChecked?[{getAttribute:key=>({'data-inv-id':'debt-1',
            'data-amount':String(amount.inventoryDebt),'data-label':'Fixture debt'})[key]??null}]:[]};
    const sandbox=vm.createContext({window,document,db,allProfiles:profiles,collection:sdk.collection,doc:sdk.doc,
        writeBatch:sdk.writeBatch,arrayUnion:sdk.arrayUnion,normalizeYYYYMM:format.normalizeYYYYMM,
        getLocalToday:()=> '2026-11-26',alert:message=>emit('alert',{message:String(message)}),
        console:{error:error=>emit('handler-error',{code:error?.code??null,message:String(error?.message??error)}),warn(){},log(){}}});
    vm.runInContext(auth.code,sandbox,{filename:'app.js#exact-payment-fixture'});
    const pay=window.processMultiItem;
    if(options.preparationError) window.buildPaymentBundleTransaction=()=>{throw Error('fixture preparation error');};
    assert.equal(guard.state.persistEnabled,true);

    function select(name,kind,settings={}) {
        const flags=formKinds[kind];
        assert.ok(flags,kind);
        form.mi_name.value=settings.invalid?'':name;
        form.mi_tuition_pkg.value=String(settings.package??1);
        form.mi_tuition_enabled.checked=flags.includes('tuition');
        form.mi_exam_toggle.checked=flags.includes('exam');
        form.mi_inv_toggle.checked=flags.includes('inventory');
        form.mi_other_toggle.checked=flags.includes('other');
        debtChecked=flags.includes('inventoryDebt');
        form.mi_tuition_actual.value=String(flags.includes('tuition')?amount.tuition:0);
        form.mi_exam_actual.value=String(flags.includes('exam')?amount.exam:0);
        form.mi_inv_total_actual.value=String(flags.includes('inventory')?amount.inventory:0);
        form.mi_inv_price_actual.value=form.mi_inv_total_actual.value;
        form.mi_other_actual.value=String(flags.includes('other')?amount.other:0);
    }
    function invoke(name=STUDENT_A,mode='pay',kind='tuition',settings={}) {
        select(name,kind,settings);
        const op={order:calls.length+1,name,mode,settled:false};
        calls.push(op);
        operations.run(op.order,()=>{
            emit('invoked',{order:op.order,student:name,mode,club:window.__store.clubId,
                profileIdentity:profiles[name]?.profileId,actor:{uid:window.__store.auth.currentUser.uid,
                email:window.__store.auth.currentUser.email,role:window.userRole,coachBranch:''}});
            const result=mode==='quickpay'
                ? TuitionCommandBoundary.collectTuition({studentName:name,months:[MONTH],branch:'CS1',amount:amount.tuition,source:'finance.quickPay'})
                : pay(mode);
            op.done=result.then(result=>{
                op.settled=true;
                op.result=result&&{ok:result.ok,txId:result.txId,primaryCommitted:result.primaryCommitted,completedReplay:result.completedReplay};
                emit('owner-settled',{order:op.order,student:name,mode});
            });
        });
        return op;
    }
    function snapshot() {
        return {lock:pay.__atomicInFlight===true,guard:eventsOf('guard-call').length,
            before:eventsOf('audit-addDoc').filter(e=>e.stage==='before').length,native:eventsOf('native-submit').length,
            evidenceEntries:eventsOf('settlement-entry').length,
            evidenceReads:eventsOf('evidence-getDocs').length+eventsOf('evidence-getDocFromServer').length+eventsOf('evidence-getDocsFromServer').length,
            primaryAcks:eventsOf('primary-ack').length,receipts:receipts.length,
            warning:eventsOf('toast').filter(e=>e.message.includes('Giao dịch đang được xử lý')).length,
            success:eventsOf('toast').filter(e=>e.message.startsWith('✅')).length,
            heldPrimary:pend.filter(p=>p.held).length,activeCalls:calls.filter(o=>!o.settled).map(o=>o.order)};
    }
    function resolvePrimary(index,error=null) {
        const row=pend[index];
        assert.ok(row?.held);
        row.held=false;
        emit('fixture-ack-release',{index,rejection:!!error,operation:row.operation});
        if(error) row.gate.reject(error); else row.gate.resolve();
    }
    function resolveReceipt(index,error=null) {
        const row=receipts[index];
        assert.ok(row?.held);
        row.held=false;
        if(error) row.gate.reject(error); else row.gate.resolve({ok:true});
    }
    function changeContext(mode) {
        const next=originalGeneration+1000;
        const club=mode==='club'?'B':initialClub;
        const newActor=mode==='account'?{uid:'fixture-other-admin',email:'other@example.invalid'}:
            mode==='logout'?{uid:'',email:''}:actor;
        context(club,newActor,next,mode!=='logout');
        Object.assign(window.__store,{clubId:club,currentUser:newActor,auth:{currentUser:newActor}});
        emit('context-transition',{mode,club,generation:next});
    }
    async function drain() {
        for(let step=0;step<60;step++) {
            for(const [i,p] of pend.entries()) if(p.held) resolvePrimary(i);
            for(const [i,r] of receipts.entries()) if(r.held) resolveReceipt(i);
            if(calls.every(op=>op.settled)) break;
            await tick();
        }
        assert.ok(calls.every(op=>op.settled),id+' pending test actions');
        await Promise.all(calls.map(o=>o.done));
        await tick();
        assert.deepEqual(eventsOf('forbidden-io'),[]);
    }
    return {id,store,events,eventsOf,pend,receipts,profiles,form,invoke,snapshot,auditFlags,resolvePrimary,resolveReceipt,
        changeContext,drain,releaseRead:()=>firstRead.resolve(),releaseSettlement:()=>heldSettlement.resolve(),audits,
        scope:{auth,guard,sdk,db,actor},scheduler:()=>({eligible:(scheduling?.eligible??0)-scheduledStart,pending:scheduling?.pending??0}),
        resolveAudit(index,error=null) { const {gate}=audits[index]; if(error) gate.reject(error); else gate.resolve({id:'fixture-log'}); },
    };
}
