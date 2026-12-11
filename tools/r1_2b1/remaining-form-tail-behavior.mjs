import { usesQuarterReadOnlyContract } from '../exam-quarter-r4/scope.mjs';
import { usesTypedQuarterContract, typedQuarterSnapshot, serverSnapshot } from '../exam-financial-schema-r14/protected-contract.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const ROOT=process.env.ROOT||process.cwd();const currentQuarter=usesTypedQuarterContract(ROOT);const currentA2D=process.env.R13A_CURRENT_RUNTIME==='R13A2D';let pass=0,fail=0;
const check=(n,ok,d='')=>{console.log(`${ok?'PASS':'FAIL'} ${n}${d?` :: ${d}`:''}`);ok?pass++:fail++};
class El{constructor(id='',v=''){this.id=id;this.value=v;this.style={display:'flex'};this.dataset={};this.options=[];this.checked=false;this.textContent='';this.innerHTML='';}addEventListener(){}focus(){}reset(){globalThis.__effects.push({kind:'reset',club:window.__store.clubId,id:this.id})}}
function setCtx(club='A',generation=1){window.__store.clubId=club;window.__store.colRef={path:`clubs/${club}/transactions`,club};window.currentClubId=club;window.__verifiedAuthContextState={ready:true,uid:'u',clubId:club,role:'admin',generation,sessionEpoch:1,authGeneration:1}}
function env(){globalThis.__effects=[];globalThis.__writes=[];globalThis.__reads=[];const E=new Map(),put=(id,v='')=>{const e=new El(id,v);E.set(id,e);return e};global.document={getElementById:id=>E.get(id)||null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>new El()};global.prompt=()=> '250000';global.confirm=()=>true;global.alert=()=>{};global.window={location:{hostname:'prod'},userRole:'admin',currentUserEmail:'admin@test',__store:{db:{},clubId:'A',colRef:{path:'clubs/A/transactions',club:'A'},profiles:{S:{profileId:'pS',branch:'CS1',belt:'White'}},transactions:[],allTransactions:[],_activeTxReadMode:'legacy',_activeTxProjectionEpoch:1},__verifiedAuthContextState:{ready:true,uid:'u',generation:1,sessionEpoch:1,authGeneration:1},BranchIdentity:{isSameBranch:(a,b)=>a===b},ProfileCanonicalStore:{resolveDisplayName:()=> 'S'},BELT_NEXT:{White:'Yellow'},getClubExamFee:()=>250000,buildCanonicalExamPaymentLedger:()=>({byName:{}}),mergeTransactionIntoRuntimeStore:tx=>globalThis.__effects.push({kind:'txmerge',club:window.__store.clubId,id:tx.id}),guardFinancialWriteIntent:()=>({ok:true}),isFinancialWriteAllowed:x=>x?.ok===true,showToast:m=>globalThis.__effects.push({kind:'toast',club:window.__store.clubId,msg:String(m)}),toggleTxFormType:()=>globalThis.__effects.push({kind:'toggle',club:window.__store.clubId}),renderExamList:()=>globalThis.__effects.push({kind:'renderExam',club:window.__store.clubId}),canonicalizeTransactionForWrite:d=>({...d}),canonicalizeTransactionPatch:d=>({...d}),getCanonicalStudentName:n=>n};setCtx();return{E,put}}
function sdk({switchAfterAdd='',switchAfterUpdate='',switchOnRead=false,readReject=false,addReject=false,updateReject=false,paidExam=false}={}){
    let rc=0;
    window._fb_init={
        collection:(db,...p)=>({kind:'col',path:p.join('/'),club:p[1]}),
        where:(...a)=>({kind:'where',a}),
        limit:n=>({kind:'limit',n}),
        query:(ref,...rest)=>({kind:'query',col:ref.col||ref,path:ref.path,rest:[...ref.rest||[],...rest]}),
        documentId:()=> '__name__',
        orderBy:field=>({kind:'order',field}),
        startAfter:x=>({kind:'after',x}),
        async getDocs(q){
            const club=q?.col?.club||'A';
            globalThis.__reads.push(club);
            rc++;
            if(readReject) throw Object.assign(new Error('network'),{code:'unavailable'});
            if(switchOnRead&&rc===1){await Promise.resolve();setCtx('B',2);}
            return {docs:[],metadata:{fromCache:false,hasPendingWrites:false}};
        },
        async getDocsFromServer(){
            return {docs:[],size:0,metadata:{fromCache:false,hasPendingWrites:false}};
        },
        async getCountFromServer(){return {data:()=>({count:0})};},
        async getDocFromServer(ref){
            if(ref.path.endsWith('/examObligations/2026-Q4')) return typedQuarterSnapshot('2026-Q4');
            if(ref.path.endsWith('/participants/S')) {
                globalThis.__reads.push(ref.club);
                if(switchOnRead){await Promise.resolve();setCtx('B',2);}
                if(readReject) throw Object.assign(new Error('network'),{code:'unavailable'});
                return serverSnapshot(paidExam?{receiptId:'old',origin:'payment',authorityRevision:'fixture-r14',amount:250000}:undefined);
            }
            return serverSnapshot({});
        },
        async addDoc(col,payload){
            globalThis.__writes.push({op:'add',club:col?.club||String(col?.path||'').split('/')[1],payload});
            if(addReject) throw new Error('add failed');
            if(switchAfterAdd){await Promise.resolve();switchAfterAdd==='auth'?setCtx('A',2):setCtx('B',2);}
            return {id:'tx1'};
        },
        doc(db,...p){
            const full = p.length ? p.join('/') : db.path+'/tx1';
            return {kind:'doc',path:full,club:full.split('/')[1],id:full.split('/').at(-1)};
        },
        writeBatch(){
            const operations=[];
            return {
                set(ref,payload){operations.push({path:ref.path,payload});},
                async commit(){
                    const {path}=operations[0];
                    assertPrimaryExamPlan(operations);
                    globalThis.__writes.push({op:'atomic',club:path.split('/')[1],operations});
                    if(addReject) throw Error('add failed');
                    if(switchAfterAdd){await Promise.resolve();switchAfterAdd==='auth'?setCtx('A',2):setCtx('B',2);}
                },
            };
        },
        async updateDoc(ref,patch){
            globalThis.__writes.push({op:'update',club:ref.club,path:ref.path,patch});
            if(updateReject) throw new Error('update failed');
            if(switchAfterUpdate){await Promise.resolve();switchAfterUpdate==='auth'?setCtx('A',2):setCtx('B',2);}
        },
        async deleteDoc(){},
    };
}
function assertPrimaryExamPlan(operations) {
    if (operations.length!==2 || !operations[0].path.startsWith('clubs/A/transactions/')
        || operations[1].path!=='clubs/A/examObligations/2026-Q4/participants/S'
        || operations[1].payload?.receiptId!==operations[0].path.split('/').at(-1)
        || operations[1].payload?.authorityRevision!==(currentA2D?'direct-payment-v1':'fixture-r14')) throw Error('Unexpected Exam plan');
}
async function init(tag) {
    const file=path.join(ROOT,'js/modules/finance.js');
    const m=await import(pathToFileURL(file).href+'?r1_2b1-'+tag+'-'+Date.now()+'-'+Math.random());
    m.initFinance();
    if (currentQuarter && tag.startsWith('q-')) {
        const spec=fs.readFileSync(file,'utf8').match(/["'](\.\.\/services\/finance\.service\.js\?v=[^"']+)["']/u)[1];
        const {FinanceService}=await import(new URL(spec,pathToFileURL(file)));
        const view=await FinanceService.loadExamQuarterEvidence({refresh:true});
        check('DEMO_CERTIFIED_QUARTER_'+tag,view?.canCollect===true && view.period==='2026-Q4');
    }
    return m;
}
function setupExam(put){
    put('filterMonth','2026-11');
    put('exam_fee_all_actual','250000');
    window.__store.currentUser={uid:'u'};
    window.__store.profiles.S.status='active';
}
function setupOther(put){const f=put('transactionForm'),t=put('type','Thu khác');t.options=[{value:'Học phí'},{value:'Học phí + Lệ phí thi'},{value:'Thu khác'}];put('description','Thu khác A');put('amountActual','100000');put('date','2026-11-03');const b=put('branch','CS1');b.options=[{value:'CS1'}];const p=put('tx_package','1');p.options=[{value:'1'}];put('tx_exam_amountActual','0');put('tx_exam_title','');put('tx_discount','');put('tx_discount_pct','10');put('tx_discount_saved','');return f}
function setupExpense(put,exam){const f=put(exam?'examExpenseForm':'expenseForm');put('filterMonth','2026-11');if(exam){put('ee_desc','Exam cost');put('ee_amountActual','100000')}else{put('exp_date','2026-11-03');put('exp_branch','CS1');put('exp_desc','Cost A');put('exp_amountActual','100000')}return f}
async function qEvidenceStale(){const{put}=env();setupExam(put);sdk({switchOnRead:true});await init('q-stale');const ok=await window.quickCollectExam('S','CS1');return{ok,writes:[...__writes],effects:[...__effects],reads:[...__reads]}}
async function qAck(sw='B'){const{put}=env();setupExam(put);window.__store.transactionCoverage={clubId:'A',month:'2026-11',ready:true,complete:true,pageServerComplete:true,pageEvidence:{epoch:1},readMode:'legacy'};sdk({switchAfterAdd:sw==='none'?'':sw});await init('q-ack-'+sw);const ok=await window.quickCollectExam('S','CS1');return{ok,writes:[...__writes],effects:[...__effects]}}
async function qPaid(){const{put}=env();setupExam(put);window.buildCanonicalExamPaymentLedger=()=>({byName:{S:{id:'old'}}});sdk({paidExam:true});await init('q-paid');const ok=await window.quickCollectExam('S','CS1');return{ok,writes:[...__writes],effects:[...__effects]}}
async function qUnknown(){const{put}=env();setupExam(put);sdk({readReject:true});await init('q-unknown');const ok=await window.quickCollectExam('S','CS1');return{ok,writes:[...__writes],effects:[...__effects]}}
async function qError(){const{put}=env();setupExam(put);window.__store.transactionCoverage={clubId:'A',month:'2026-11',ready:true,complete:true,pageServerComplete:true,pageEvidence:{epoch:1},readMode:'legacy'};sdk({addReject:true});await init('q-error');const ok=await window.quickCollectExam('S','CS1');return{ok,writes:[...__writes],effects:[...__effects]}}
async function other(sw='B',reject=false){const{put}=env(),f=setupOther(put);sdk({switchAfterAdd:sw==='none'?'':sw,addReject:reject});await init('other-'+sw+'-'+reject);const ok=await f.onsubmit({preventDefault(){},target:f});return{ok,writes:[...__writes],effects:[...__effects]}}
async function expCreate(exam=false,sw='B',reject=false){const{put}=env(),f=setupExpense(put,exam);sdk({switchAfterAdd:sw==='none'?'':sw,addReject:reject});await init(`exp-${exam}-${sw}-${reject}`);const ok=await f.onsubmit({preventDefault(){},target:f});return{ok,writes:[...__writes],effects:[...__effects]}}
async function expEdit(sw='B',reject=false){const{put}=env();put('eexp_txId','e1');put('eexp_branch','CS1');put('eexp_desc','Edit A');put('eexp_amountActual','120000');put('eexp_date','2026-11-03');put('editExpModal').style.display='flex';window.__editingExpenseOriginal={id:'e1',branch:'CS1',description:'Old',amount:100000,date:'2026-11-02',type:'Chi phí'};sdk({switchAfterUpdate:sw==='none'?'':sw,updateReject:reject});await init(`edit-${sw}-${reject}`);const ok=await window.saveEditExpense();return{ok,writes:[...__writes],effects:[...__effects],editing:window.__editingExpenseOriginal,modal:document.getElementById('editExpModal').style.display}}
let r=await qEvidenceStale();check('QUICKEXAM_EVIDENCE_STALE_ZERO_WRITE',r.ok===false&&r.writes.length===0,JSON.stringify(r));
const r4 = usesQuarterReadOnlyContract(ROOT) && !currentQuarter;
let quickExamPrimaryOriginalClub=false;
if (r4) {
    for (const [name,test] of [['A-to-B',()=>qAck('B')],['A-to-A',()=>qAck('none')],
            ['paid',qPaid],['unknown',qUnknown],['writer-rejection-fixture',qError]]) {
        r=await test();
        check('QUICKEXAM_HELD_ZERO_WRITE_'+name,r.ok===false&&r.writes.length===0
            && !r.effects.some(x=>['txmerge','renderExam'].includes(x.kind))
            && r.effects.some(x=>x.kind==='toast'&&/tạm khóa|đã nộp|Quý thi chưa được đối soát|Chưa xác minh được quyền thu lệ phí của quý này từ máy chủ|chưa mở thu/.test(x.msg)));
    }
} else {
r=await qAck('B');quickExamPrimaryOriginalClub=r.writes.length===1&&r.writes[0].club==='A';check('QUICKEXAM_PRIMARY_ORIGINAL_CLUB',quickExamPrimaryOriginalClub,JSON.stringify(r.writes));check('QUICKEXAM_A_ACK_SWITCH_B_ZERO_B_RENDER',!r.effects.some(x=>x.kind==='renderExam'&&x.club==='B'),JSON.stringify(r.effects));check('QUICKEXAM_A_ACK_SWITCH_B_SUCCESS_REMAINS_SUCCESS',r.ok===true);
r=await qAck('none');check('QUICKEXAM_A_TO_A_NORMAL',r.ok===true&&r.effects.some(x=>x.kind==='renderExam'&&x.club==='A'));
r=await qPaid();check('QUICKEXAM_PAID_ZERO_WRITE',r.ok===false&&r.writes.length===0);
r=await qUnknown();check('QUICKEXAM_UNKNOWN_ZERO_WRITE',r.ok===false&&r.writes.length===0);
r=await qError();check('QUICKEXAM_REAL_FAILURE_REMAINS_FAILURE',r.ok===false&&r.effects.some(x=>x.kind==='toast'&&/Chưa lưu/.test(x.msg)));
}
r=await other('B');check('OTHER_INCOME_A_ACK_SWITCH_B_ZERO_B_RESET',r.ok===true&&!r.effects.some(x=>x.kind==='reset'&&x.club==='B'),JSON.stringify(r.effects));check('OTHER_INCOME_A_ACK_SWITCH_B_ZERO_B_TOGGLE',!r.effects.some(x=>x.kind==='toggle'&&x.club==='B'));check('OTHER_INCOME_A_ACK_SWITCH_B_PRIMARY_SUCCESS',r.ok===true);
r=await other('none');check('OTHER_INCOME_A_TO_A_NORMAL',r.ok===true&&r.effects.some(x=>x.kind==='reset'&&x.club==='A')&&r.effects.some(x=>x.kind==='toggle'&&x.club==='A'));
r=await other('auth');check(currentA2D?'OTHER_INCOME_SAME_PRINCIPAL_REVALIDATION_TAIL_CONTINUES':'OTHER_INCOME_SAME_CLUB_NEW_AUTH_GENERATION_TAIL_STALE',currentA2D ? (r.ok===true&&r.effects.some(x=>x.kind==='reset'&&x.club==='A')) : (r.ok===true&&!r.effects.some(x=>x.kind==='reset')));
r=await other('none',true);check('OTHER_INCOME_REAL_FAILURE_REMAINS_FAILURE',r.ok===false&&r.effects.some(x=>x.kind==='toast'&&/Không thể lưu/.test(x.msg)));
r=await expCreate(false,'B');check('EXPENSE_CREATE_A_ACK_SWITCH_B_ZERO_B_RESET',r.ok===true&&!r.effects.some(x=>x.kind==='reset'&&x.club==='B'));check('EXPENSE_CREATE_A_ACK_SWITCH_B_PRIMARY_SUCCESS',r.ok===true);
r=await expCreate(false,'none');check('EXPENSE_CREATE_A_TO_A_NORMAL',r.ok===true&&r.effects.some(x=>x.kind==='reset'&&x.club==='A'));
r=await expCreate(false,'none',true);check('EXPENSE_CREATE_REAL_FAILURE_REMAINS_FAILURE',r.ok===false&&r.effects.some(x=>x.kind==='toast'&&/Chưa lưu/.test(x.msg)));
r=await expCreate(true,'B');check('EXAM_EXPENSE_A_ACK_SWITCH_B_ZERO_B_RESET',r.ok===true&&!r.effects.some(x=>x.kind==='reset'&&x.club==='B'));
r=await expCreate(true,'none');check('EXAM_EXPENSE_A_TO_A_NORMAL',r.ok===true&&r.effects.some(x=>x.kind==='reset'&&x.club==='A'));
r=await expCreate(true,'none',true);check('EXAM_EXPENSE_REAL_FAILURE_REMAINS_FAILURE',r.ok===false);
r=await expEdit('B');check('EXPENSE_EDIT_A_ACK_SWITCH_B_ZERO_B_MODAL_CLOSE',r.ok===true&&r.modal==='flex',JSON.stringify(r));check('EXPENSE_EDIT_A_ACK_SWITCH_B_ZERO_B_EDIT_STATE_CLEAR',r.editing?.id==='e1');check('EXPENSE_EDIT_A_ACK_SWITCH_B_PRIMARY_SUCCESS',r.ok===true);
r=await expEdit('none');check('EXPENSE_EDIT_A_TO_A_NORMAL',r.ok===true&&r.modal==='none'&&r.editing===null);
r=await expEdit('none',true);check('EXPENSE_EDIT_REAL_FAILURE_REMAINS_FAILURE',r.ok===false&&r.modal==='flex'&&r.editing?.id==='e1');
console.log(`\nSTATUS QuickCollectExam primary: ${r4?'HELD':quickExamPrimaryOriginalClub?'NOT_REPRODUCED':'CHECK_RESULTS'}`);console.log(`STATUS QuickCollectExam tail: ${r4?'HELD':fail?'CHECK_RESULTS':'CLOSED'}`);console.log(`STATUS Other Income: ${fail?'CHECK_RESULTS':'CLOSED'}`);console.log(`STATUS Expense Create: ${fail?'CHECK_RESULTS':'CLOSED'}`);console.log(`STATUS Exam Expense Create: ${fail?'CHECK_RESULTS':'CLOSED'}`);console.log(`STATUS Expense Edit: ${fail?'CHECK_RESULTS':'CLOSED'}`);console.log('STATUS Admission: COVERED_BY_R1_2C_GATE');console.log(`R1.2B1 BEHAVIOR: ${pass} PASS / ${fail} FAIL`);if(fail)process.exitCode=1;
