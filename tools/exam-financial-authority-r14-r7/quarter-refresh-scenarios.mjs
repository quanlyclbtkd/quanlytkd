import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildImportGraph} from '../v11r2/import-graph.mjs';

const output=process.argv[2];
assert(output);
const moduleUrl=new URL('../../js/services/finance.service.js',import.meta.url);
const sdkMetadata={fromCache:false,hasPendingWrites:false};
const profile={status:'active',branch:'CS1',belt:'Đai vàng'};
const cases=[];
const record=(id, details)=>cases.push({id,status:'PASS',...details});
const deferred=()=>{let resolve; const promise=new Promise(done=>{resolve=done;}); return {promise,resolve};};
const ticks=()=>new Promise(setImmediate);
let serial=0;
let clock=Date.UTC(2026,11,2);
const realNow=Date.now;
Date.now=()=>clock;
const token=buildImportGraph(process.cwd()).edges.find(edge=>edge.from==='js/listeners/exam.listeners.js'&&edge.to==='js/services/finance.service.js').url.split('?')[1];

async function fixture(useTabOwner=false){
    const {FinanceService:finance}=await import(moduleUrl.href+'?'+(useTabOwner?token:'s='+ ++serial));
    const m={month:'2026-12', club:'synthetic-a', uid:'owner-a', active:true, queryCount:0, inQueries:0,
        peakQueries:0, pending:[], failures:0, payments:[], firstQueryGate:null, rendered:[], raf:[]};
    const auth={ready:true,uid:m.uid,clubId:m.club,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
    const store={db:{},clubId:m.club,auth:{currentUser:{uid:m.uid}},profiles:{a:profile,b:profile,c:profile}};
    const doc=(_db,...parts)=>({path:parts.join('/')});
    const docSnapshot=value=>({data:()=>value, exists:()=>value!==undefined, metadata:sdkMetadata});
    const server=async ref=>{
        const parts=ref.path.split('/');
        if(parts.length===2)return docSnapshot({examEnabled:true});
        if(parts.length===4) return docSnapshot({schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
            phase:'ACTIVE',period:parts[3],revision:'test-authority',unresolved:0,blockedProfiles:{},historyDigest:'a'.repeat(64)});
        const row=m.payments.find(row=>row.club===parts[1]&&row.examPeriod===parts[3]&&row.profileId===parts.at(-1));
        return docSnapshot(row&&{receiptId:row.id,amount:row.amount,origin:'payment',authorityRevision:'test-authority'});
    };
    const sdk={doc, collection:doc,getDocFromServer:server,query:(ref,...filters)=>({ref,filters}),where:(key,op,value)=>({key,op,value}),
        limit:n=>({limit:n}),startAfter:ref=>({after:ref}), getDocsFromServer:async query=>{
            if(query.filters.some(item=>item.key==='examPeriod'))m.queryCount++;
            m.inQueries++;
            m.peakQueries=Math.max(m.peakQueries,m.inQueries);
            try {
                const quarter=query.filters.find(item=>item.key==='examPeriod')?.value;
                const club=query.ref.path.split('/')[1];
                const docs=m.payments.filter(row=>row.examPeriod===quarter&&row.club===club)
                    .map(row=>({id:row.id,data:()=>row}));
                if(quarter && m.firstQueryGate){ const gate=m.firstQueryGate; m.firstQueryGate=null; gate.entered.resolve(); await gate.release.promise; }
                if(m.failures>0){m.failures--;throw Object.assign(Error('controlled SDK read failure'),{code:'unavailable'});}
                return {metadata:sdkMetadata,docs};
            } finally { m.inQueries--; }
        }};
    const recordPending=promise=>{m.pending.push(promise);return promise;};
    globalThis.document={getElementById:()=>({value:m.month})};
    globalThis.window={__store:store,__verifiedAuthContextState:auth,userRole:'admin',_fb_init:sdk,
        addEventListener(){},getCurrentActiveTabId:()=>m.active?'exam':'tx',
        renderExamList:()=>m.rendered.push(finance.getExamQuarterView()?.ledger?.count||0),
        requestExamQuarterRefresh:(_reason,options)=>{if(m.active)recordPending(finance.loadExamQuarterEvidence(options));}};
    globalThis.requestAnimationFrame=fn=>m.raf.push(fn);
    if(useTabOwner){
        await import('../../js/listeners/exam.listeners.js?scenario=hidden');
        const real=finance.loadExamQuarterEvidence;
        finance.loadExamQuarterEvidence=function(options){return recordPending(real.call(this,options));};
    }
    const setPaid=(profileId, period='2026-Q4')=>m.payments.push({id:'receipt-'+m.club+'-'+profileId, club:m.club,
        profileId,type:'Lệ phí thi',amount:300000,examAmount:300000,examPeriod:period,
        examWriteRevision:'test-authority',financialSchemaR14:'typed-payment-parts-v2',branch:'CS1',date:'2026-12-02',txMonth:'2026-12'});
    const ack=(profileId,period='2026-Q4')=>{
        setPaid(profileId,period);
        finance.refreshExamAfterCollection({...finance.captureFinancialWriteContext(),scopeKey:JSON.stringify([finance.captureFinancialWriteContext(),'admin']),period,profileId});
    };
    const hold=()=>m.firstQueryGate={entered:deferred(),release:deferred()};
    const settle=async()=>{
        for(let i=0;i<m.pending.length;i++)await m.pending[i];
        await ticks();
        for(const frame of m.raf.splice(0))frame();
    };
    const switchActor=(club,uid)=>{
        m.club=store.clubId=auth.clubId=club;
        m.uid=store.auth.currentUser.uid=auth.uid=uid;
        auth.generation++;auth.sessionEpoch++;auth.authGeneration++;
    };
    setPaid('a');
    await finance.loadExamQuarterEvidence();
    assert.equal(finance.getExamQuarterView().ledger.count,1);
    return {m,finance,ack,hold,settle,switchActor};
}
try {
    {
        const {m,finance,ack,settle}=await fixture();
        ack('b');
        await settle();
        assert(finance.getExamQuarterView().ledger.byProfile.b);
        assert.equal(m.queryCount,2);
        record('S01',{quarterQueriesAfterAck:1});
    }
    for(const many of [false,true]){
        const {m,finance,ack,hold,settle}=await fixture();
        const gate=hold(), pending=finance.loadExamQuarterEvidence({refresh:true});
        await gate.entered.promise;
        ack('b');
        if(many) ack('c');
        gate.release.resolve();
        await pending; await settle();
        assert.equal(m.queryCount,3);
        assert.equal(m.peakQueries,1);
        assert.equal(finance.getExamQuarterView().ledger.count,many?3:2);
        record(many?'S03':'S02',{leadingReads:1,followupReads:1,peakConcurrentQueries:m.peakQueries});
    }
    {
        const {m,finance,ack,settle}=await fixture();
        const before=finance.getExamQuarterView().lastSuccessfulReadAt;
        clock+=5000;
        m.failures=4;
        ack('b');
        await settle();
        const retained=finance.getExamQuarterView();
        assert.equal(retained.freshnessState,'INCOMPLETE');
        assert.equal(retained.lastSuccessfulReadAt,before);
        assert.equal(retained.lastAttemptAt,clock);
        assert(retained.retainedEvidence && !retained.verifiedComplete);
        assert.equal(m.queryCount,3);
        assert.equal((await finance.resolveExamPaymentForWrite({studentName:'b',amount:300000})).status,'PAID');
        record('S04',{transientAttempts:2,lastSuccessPreserved:true,duplicateClaimDecision:'PAID'});
        clock+=1500;
        const refreshed=await finance.loadExamQuarterEvidence();
        assert.equal(refreshed.freshnessState,'CURRENT');
        assert.equal(refreshed.lastSuccessfulReadAt,clock);
        assert(refreshed.ledger.byProfile.b);
        assert.equal(m.queryCount,4);
        record('S05',{ordinaryReentryFetched:true,recovered:true});
    }
    {
        const {m,finance}=await fixture();
        m.month='2026-11';
        const same=await finance.loadExamQuarterEvidence();
        assert.equal(same.period,'2026-Q4');
        assert.equal(m.queryCount,1);
        record('S06',{additionalQuarterQueries:0});
    }
    for(const change of ['month','session']){
        const {m,finance,ack,hold,settle,switchActor}=await fixture();
        const gate=hold();
        void finance.loadExamQuarterEvidence({refresh:true});
        await gate.entered.promise;
        ack('b');
        if(change==='month')m.month='2027-01';
        else switchActor('synthetic-b','owner-b');
        const newer=finance.loadExamQuarterEvidence();
        gate.release.resolve();
        await newer; await settle();
        const view=finance.getExamQuarterView();
        assert.equal(view.period, change==='month'?'2027-Q1':'2026-Q4');
        assert.equal(view.ledger.count,0);
        record(change==='month'?'S07':'S09',{staleCompletionDidNotPublish:true});
    }
    {
        const {m,finance,ack,hold,settle}=await fixture(true);
        const gate=hold();
        void finance.loadExamQuarterEvidence({refresh:true});
        await gate.entered.promise;
        m.active=false;
        ack('b');
        assert.equal(m.rendered.length,0);
        m.active=true;
        window.requestExamQuarterRefresh('exam-tab-entry');
        gate.release.resolve();
        await settle();
        assert.equal(m.queryCount,3);
        assert.equal(m.rendered.at(-1),2);
        record('S08',{reopenedDuringOldRead:true,followupReads:1,visiblePaidCount:2});
    }
} finally { Date.now=realNow; }
fs.writeFileSync(output,JSON.stringify({status:'PASS',method:'actual FinanceService and exam listeners for tab lifecycle, deterministic fake transport',cases:cases.sort((a,b)=>a.id.localeCompare(b.id))},null,2)+'\n');
