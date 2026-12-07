import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [target, variant, output] = process.argv.slice(2);
assert(['red','green'].includes(variant)&&output);
const service = pathToFileURL(path.resolve(target,'js/services/finance.service.js'));
const {runtimeHash} = await import('../v11r2/cutover.mjs');
const cases=[];
const revision='demo-r14-rev';
const period='2026-Q4';
const profile={displayName:'Demo Profile',status:'active',branch:'CS1',belt:'Đai vàng - Cấp 7'};
const receipt={id:'r151-receipt',profileId:'p',type:'Lệ phí thi',amount:250000,examAmount:250000,
    date:'2026-10-05',txMonth:'2026-10',examPeriod:period,examWriteRevision:revision,
    financialSchemaR14:'typed-payment-parts-v2',branch:'CS1'};
const metadata={fromCache:false,hasPendingWrites:false};
const snap=value=>({exists:()=>value!==undefined,data:()=>value,metadata});
const doc=(_db,...parts)=>({path:parts.join('/')});
const clock=Date.now;
let serial=0;

async function fixture(options={}) {
    const {FinanceService:finance}=await import(service.href+'?test='+ ++serial);
    const m={points:0,pages:0,counts:0,month:'2026-12',certReads:0,rootReads:0,checkpointReads:0,firstPage:null};
    const auth={ready:true,uid:'demo-admin',clubId:'demo-club',role:options.role||'admin',generation:1,sessionEpoch:1,authGeneration:1};
    const store={db:{app:{options:{projectId:'demo-r151'}}},clubId:auth.clubId,auth:{currentUser:{uid:auth.uid}},
        profiles:options.late?{}:{p:profile}};
    const canonical=query=>query.filters.some(item=>item.key==='examPeriod'&&item.value===period);
    const sdk={ doc,collection:doc,query:(ref,...filters)=>({path:ref.path,filters:[...ref.filters||[],...filters]}),
        where:(key,op,value)=>({key,op,value}),orderBy:key=>({order:key}),documentId:()=> '__name__',
        limit:n=>({limit:n}),startAfter:ref=>({after:ref}),
        async getDocFromServer(ref) {
            const parts=ref.path.split('/');
            if (parts[2] === 'settings' && parts[3] === 'exam_export_checkpoint_r15') {
                m.checkpointReads++;
                return snap(options.checkpointMissing ? undefined : {
                    schema:options.checkpointV1?'exam-cancellation-checkpoint-v1':'exam-cancellation-checkpoint-v2',
                    period:'',receiptId:'',at:{toMillis:()=>clock()}
                });
            }
            m.points++;
            if (parts.length===2) {
                const read=++m.rootReads;
                const flag=!(options.optOut||options.revoked&&read>1);
                return snap({examEnabled:true,...flag&&{examCancellationR15:'test-only'}});
            }
            if (parts.length===4) {
                const read=++m.certReads;
                return snap({schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',phase:'ACTIVE',
                    period:parts[3],revision:options.changed&&read>1?'demo-new-revision':revision,unresolved:0,
                    blockedProfiles:options.blocked?{p:['demo review']}: {},historyDigest:'a'.repeat(64)});
            }
            return snap({receiptId:receipt.id,amount:250000,origin:'payment',authorityRevision:revision});
        },
        async getDocsFromServer(query) {
            m.pages++;
            if (options.readError) throw Object.assign(new Error('demo offline'),{code:'unavailable'});
            if (options.denied) throw Object.assign(new Error('demo denied'),{code:'permission-denied'});
            if (!canonical(query)) return {metadata,docs:[],size:0};
            if (m.firstPage) await m.firstPage();
            const records=options.fullPage ? Array.from({length:200},(_,i)=>({...receipt,id:`page-${String(m.pages).padStart(2,'0')}-${String(i).padStart(3,'0')}`}))
                : options.duplicate ? [receipt,{...receipt,id:'other-receipt'}]
                    : options.legacy ? [{...receipt,financialSchemaR14:undefined,examWriteRevision:undefined}] : [receipt];
            records.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
            return {metadata,size:records.length,docs:records.map(row=>({id:row.id,ref:{path:`${query.path}/${row.id}`},data:()=>row}))};
        },
        async getCountFromServer(query) {
            m.counts++;
            return {data:()=>({count:canonical(query)?options.duplicate?2:1:0})};
        }};
    globalThis.document={getElementById:id=>id==='filterMonth'?{value:m.month}:null};
    globalThis.location={protocol:options.website?'https:':'http:',hostname:options.website?'website.example.invalid':'127.0.0.1'};
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:!options.offline}});
    globalThis.window={__store:store,__verifiedAuthContextState:auth,userRole:auth.role,_fb_init:sdk};
    return {finance,m,store,auth};
}

function snapshot(finance,m) {
    const view=finance.getExamQuarterView();
    return {points:m.points,pages:m.pages,counts:m.counts,checkpointReads:m.checkpointReads,complete:view?.verifiedComplete===true,trial:view?.cancellationTrial===true,
        buttonEligible:finance.examCancellationCandidate('p')?.id===receipt.id,period:view?.period,
        readFailure:view?.readFailure,issues:view?.ledger?.issues.map(row=>row.reason),sources:view?.queries};
}
function pass(test,values) {
    cases.push({test,status:'PASS',...values});
    console.log('PASS',test);
}

try {
    const {finance,m,store}=await fixture({late:true});
    await finance.loadExamQuarterEvidence();
    if (variant==='green') {
        assert.equal(finance.getExamCancellationCheckpoint().state,'unchecked');
        assert.equal((await finance.ensureExamCancellationCheckpoint()).state,'ready');
        assert.equal(m.checkpointReads,1);
    }
    const before=snapshot(finance,m);
    assert(!before.complete&&!before.buttonEligible);
    assert(before.issues.includes('CANONICAL_EXAM_PROFILE_UNAVAILABLE'));
    assert.deepEqual([before.points,before.pages],[4,2]);
    store.profiles={p:profile};
    finance.refreshExamQuarterProfileProjection();
    const after=snapshot(finance,m);
    assert(after.complete);
    assert.equal(after.buttonEligible,variant==='green');
    assert.deepEqual([after.points-before.points,after.pages-before.pages,after.counts-before.counts,after.checkpointReads-before.checkpointReads],[0,0,0,0]);
    pass('Receipt arrives before Profiles authority',{before,after,missingButtonReproduced:!after.buttonEligible});
    if (variant==='red') {
        await finance.loadExamQuarterEvidence({refresh:true});
        const regained=snapshot(finance,m);
        assert(regained.buttonEligible);
        assert.deepEqual([regained.points-after.points,regained.pages-after.pages],[4,2]);
        pass('Legacy manual quarter refresh exposes button again',{regained});
    } else {
        for (const [name,opt,expected] of [
            ['Profiles first',{},true],['Owner first',{role:'owner'},true],['Website holds',{website:true},false],
            ['Viewer holds',{role:'viewer'},false],['Demo lacks opt-in',{optOut:true},false],
            ['Opt-in revoked during read',{revoked:true},false],['Certificate revision changes',{changed:true},false],
            ['Unreachable server',{readError:true},false],['Offline device',{offline:true},false],
            ['Rules deny quarter',{denied:true},false],['Read ceiling keeps quarter partial',{fullPage:true},false],
            ['Legacy receipt holds',{legacy:true},false],['Duplicate active receipt holds',{duplicate:true},false],
            ['Blocked profile holds',{blocked:true},false],['Missing checkpoint holds',{checkpointMissing:true},false],['V1 checkpoint holds',{checkpointV1:true},false],
        ]) {
            const test=await fixture(opt);
            await test.finance.loadExamQuarterEvidence();
            await test.finance.ensureExamCancellationCheckpoint();
            const observed=snapshot(test.finance,test.m);
            assert.equal(observed.buttonEligible,expected,name);
            pass(name,{observed});
        }
        const old=await fixture({});
        await old.finance.loadExamQuarterEvidence();
        assert.equal((await old.finance.ensureExamCancellationCheckpoint()).state,'ready');
        Date.now=()=>clock()+61000;
        old.finance.refreshExamQuarterProfileProjection();
        assert(!snapshot(old.finance,old.m).buttonEligible);
        pass('Stale quarter keeps write closed',{observed:snapshot(old.finance,old.m)});
        Date.now=clock;
        old.m.month='2026-11';
        await old.finance.loadExamQuarterEvidence();
        assert.deepEqual([old.m.points,old.m.pages],[4,2]);
        pass('Same quarter uses verified evidence',{observed:snapshot(old.finance,old.m)});
        old.m.month='2027-01';
        assert(!snapshot(old.finance,old.m).buttonEligible);
        await old.finance.loadExamQuarterEvidence();
        assert.equal(old.finance.getExamQuarterView().period,'2027-Q1');
        assert.equal(old.finance.getExamQuarterView().ledger.count,0);
        pass('Quarter switch clears old evidence',{observed:snapshot(old.finance,old.m)});
        const actor=await fixture({late:true});
        await actor.finance.loadExamQuarterEvidence();
        assert.equal((await actor.finance.ensureExamCancellationCheckpoint()).state,'ready');
        actor.auth.sessionEpoch++;
        actor.store.profiles={p:profile};
        actor.finance.refreshExamQuarterProfileProjection();
        assert(!snapshot(actor.finance,actor.m).buttonEligible);
        pass('Late Profiles cannot revive old session evidence',{observed:snapshot(actor.finance,actor.m)});
    }
    fs.writeFileSync(output,JSON.stringify({status:'PASS',variant,runtimeSHA256:runtimeHash(target),cases},null,2)+'\n');
} catch (error) {
    fs.writeFileSync(output,JSON.stringify({status:'FAIL',variant,runtimeSHA256:runtimeHash(target),cases,failure:String(error.stack||error)},null,2)+'\n');
    throw error;
} finally { Date.now=clock; }
