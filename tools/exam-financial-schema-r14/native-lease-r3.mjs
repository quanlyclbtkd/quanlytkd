import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { certifyExamQuarter, pauseExamQuarterCertification, readExamHistoryCollection } from '../../js/services/examQuarterCertification.js';
import { examCollectionStatus } from '../../js/core/examCollectionAuthority.js';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
const output = process.argv[2];
assert(port && output);
const projectId = 'demo-exam-history-r14-r3';
const env = await initializeTestEnvironment({
    projectId, firestore: { host:'127.0.0.1', port:Number(port), rules:fs.readFileSync('firestore.rules','utf8') },
});
const operator = 'operator-a', successor = 'operator-b', admin = 'club-admin', wrongTenant = 'other-club-admin';
const reader = env.authenticatedContext(operator,{role:'super_admin'}).firestore();
const incoming = env.authenticatedContext(successor,{role:'super_admin'}).firestore();
const ordinary = env.authenticatedContext(admin).firestore();
const elsewhere = env.authenticatedContext(wrongTenant).firestore();
const period='2026-Q4';
const root=(db,club)=>sdk.doc(db,'clubs',club);
const quarter=(db,club)=>sdk.doc(root(db,club),'examObligations',period);
const receipt=(db,club,id)=>sdk.doc(root(db,club),'transactions',id);
const collection=(db,club,kind)=>sdk.collection(root(db,club),kind);
const member=(db,club,id)=>sdk.doc(collection(db,club,'profiles'),id);
const claim=(db,club,id)=>sdk.doc(sdk.collection(quarter(db,club),'participants'),id);
const data=async ref => (await sdk.getDocFromServer(ref)).data();
const observe = async club => ({
    fence:(await data(root(reader,club))).examHistoryFenceR14,
    certificate:await data(quarter(reader,club)),
});
const proof={status:'PASS',projectId,lease:[],pagination:[]};
const accepted=(ids,name,metrics={})=>{
    proof.lease.push({ids,name,status:'PASS',...metrics});
    console.log(ids.join(' '),name);
};
const inspect=(club,options={})=>certifyExamQuarter({db:reader,sdk,clubId:club,period,operatorUid:operator,...options});
const elapsedFence=async (club, revision)=>env.withSecurityRulesDisabled(async test=>{
    const ref = root(test.firestore(),club);
    assert.equal((await data(ref)).examHistoryFenceR14.revision,revision);
    // Advance the synthetic stored deadline without sleeping or modifying production expiry semantics.
    await sdk.updateDoc(ref,{'examHistoryFenceR14.expiresAt':sdk.Timestamp.fromMillis(Date.now()-60_000)});
});

function fixtures(n) {
    return Array.from({length:n},(_,index)=>{
        const id='p'+String(index).padStart(5,'0');
        return [id,{displayName:'Demo '+id,branch:'CS1',status:'active',memberId:'member-'+id}];
    });
}
async function seed(club,n=1,receiptCount=1) {
    await env.withSecurityRulesDisabled(async test=>{
        const db=test.firestore(), start=sdk.writeBatch(db);
        start.set(root(db,club),{clubName:'Demo '+club,accountStatus:'active',examEnabled:true});
        start.set(sdk.doc(db,'users',admin),{clubId:club,role:'admin',status:'active'});
        start.set(sdk.doc(db,'users',wrongTenant),{clubId:'different-club',role:'admin',status:'active'});
        await start.commit();
        const profiles=fixtures(n);
        for(let i=0;i<profiles.length;i+=400) {
            const batch=sdk.writeBatch(db);
            for (const [id,fields] of profiles.slice(i,i+400)) batch.set(member(db,club,id),fields);
            await batch.commit();
        }
        if (!receiptCount) return;
        const batch=sdk.writeBatch(db);
        for (const [id] of profiles.slice(0,receiptCount)) batch.set(receipt(db,club,id),{
            type:'Lệ phí thi', profileId:id, amount:250000, examTitle:'Thi Quý 4/2026',date:'2026-11-20',txMonth:'2026-11',branch:'CS1',
        });
        await batch.commit();
    });
}

function gate() {
    let open;
    const until = new Promise(resolve=>{open=resolve;});
    return {until,open};
}
const denied = {code:'permission-denied'};
const interrupted = Error('Controlled test interruption');
const checkPaused = async club => {
    const {fence,certificate}=await observe(club);
    assert.equal(fence.state,'NORMALIZING');
    assert.equal(certificate.phase,'PREPARING');
    assert.equal(certificate.revision,fence.revision);
    return fence;
};

try {
    await env.clearFirestore();

    {
        const club='live-interruption';
        await seed(club,7,7);
        await assert.rejects(inspect(club,{async onStage(stage,v){
            if(stage==='fence-acquired') {
                const fence=await checkPaused(club);
                assert.equal(fence.revision,v.revision);
                assert.equal(fence.ownerUid,operator);
                await assert.rejects(sdk.updateDoc(member(ordinary,club,'p00000'),{memberId:'demonstration'}),denied);
            }
            if(stage==='inventory-page') throw interrupted;
        }}),error=>error===interrupted);
        const first=await checkPaused(club);
        const resumed=await inspect(club,{resumeRevision:first.revision,onStage(stage,v){if(process.env.R14_TRACE_LOCAL) console.log(stage,v);}});
        assert.equal(resumed.certificate.phase,'ACTIVE');
        assert.equal(resumed.certificate.revision,first.revision);
        assert.equal((await observe(club)).fence.state,'RELEASED');
        assert.equal((await data(member(reader,club,'p00000'))).memberId,'member-p00000');
        accepted(['L01','L02','L03','L06','L15'],'Fence precedes the first page and protects source identity through resumption',{
            readQueries:resumed.readPages, documents:resumed.documentsReturned, writes:resumed.writes,
        });
    }

    for (const [club,stage,id] of [
        ['stamp-interruption','before-stamp-batch','L04'],
        ['claim-interruption','before-claim-batch','L05'],
    ]) {
        await seed(club,7,7);
        await assert.rejects(inspect(club,{onStage(name,value){
            if(name===stage && value.offset===6) throw interrupted;
        }}),error=>error===interrupted);
        const prior=await checkPaused(club);
        assert.equal((await data(receipt(reader,club,'p00000'))).financialClassificationR14.revision,prior.revision);
        const inspected = stage==='before-stamp-batch' ? receipt : claim;
        const decision = stage==='before-stamp-batch' ? 'financialClassificationR14' : 'verifiedR14';
        const before=(await data(inspected(reader,club,'p00000')))[decision];
        const untouched=await data(inspected(reader,club,'p00006'));
        assert.equal(untouched?.[decision],undefined);
        const finished=await inspect(club,{resumeRevision:prior.revision});
        assert.equal(finished.certificate.phase,'ACTIVE');
        assert.deepEqual((await data(inspected(reader,club,'p00000')))[decision],before);
        assert((await data(inspected(reader,club,'p00006')))[decision]);
        const all=await sdk.getDocsFromServer(sdk.collection(quarter(reader,club),'participants'));
        assert.equal(all.size,7);
        assert(all.docs.every(item=>item.data().verifiedR14===prior.revision && item.data().amount===250000));
        accepted([id],'Partial batches resume once with the same physical receipt and claim',{writes:finished.writes,writeBatches:finished.writeBatches});
    }

    {
        const club='expire-before-page';
        await seed(club,251,0);
        const now=Date.now;
        let pages=0;
        try {
            await assert.rejects(inspect(club,{async onStage(name,v){
                if(name==='inventory-page'){
                    pages++;
                    assert.equal(v.returned,250);
                    await elapsedFence(club,v.revision);
                    Date.now=()=>now()+21*60*1000;
                }
            }}),{code:'exam/history-fence-stale'});
        } finally {
            Date.now=now;
        }
        assert.equal(pages,1);
        const lease=await checkPaused(club);
        assert.equal(examCollectionStatus({examHistoryFenceR14:lease},period).code,'exam/history-preparing');
        await assert.rejects(sdk.updateDoc(member(ordinary,club,'p00000'),{memberId:'before-pause'}),denied);
        await assert.rejects(inspect(club,{resumeRevision:lease.revision}),{code:'exam/history-takeover-required'});
        const paused=await pauseExamQuarterCertification({
            db:incoming,sdk,clubId:club,period,operatorUid:successor,expectedRevision:lease.revision,
        });
        assert.equal(paused.phase,'PAUSED');
        assert.equal((await observe(club)).fence.state,'RELEASED');
        await sdk.updateDoc(member(ordinary,club,'p00000'),{memberId:'after-pause'});
        const reopened=await inspect(club);
        assert.notEqual(reopened.certificate.revision,lease.revision);
        assert.equal(reopened.certificate.phase,'ACTIVE');
        accepted(['L07'],'Expired inventory stops before the next page and only explicit pause releases ordinary writes',{queriesBeforeStop:pages});
    }

    {
        const club='expire-before-stamp';
        await seed(club);
        let touched=false;
        await assert.rejects(inspect(club,{async onStage(name,v){
            if(name==='before-stamp-batch') {
                touched=true;
                await elapsedFence(club,v.revision);
            }
        }}),denied);
        assert(touched);
        const {revision}=await checkPaused(club);
        assert.equal((await data(receipt(reader,club,'p00000'))).examPeriod,undefined);
        const next=await inspect(club,{db:incoming,operatorUid:successor,takeoverRevision:revision});
        assert.equal(next.certificate.phase,'ACTIVE');
        assert.equal((await data(claim(reader,club,'p00000'))).verifiedR14,next.certificate.revision);
        accepted(['L08','L10'],'Rules deny a normalization write after the stored deadline and a new revision takes over');
    }

    {
        const club='stale-write';
        await seed(club);
        const entered=gate(), release=gate();
        let revision;
        const action=inspect(club,{async onStage(stage,v){
            if (stage==='before-stamp-batch') {
                revision=v.revision;
                entered.open();
                await release.until;
            }
        }});
        const rejected=assert.rejects(action,denied);
        try {
            await Promise.race([entered.until,action]);
            await elapsedFence(club,revision);
            await assert.rejects(inspect(club,{db:elsewhere,operatorUid:wrongTenant,takeoverRevision:revision}),denied);
            await assert.rejects(inspect(club,{db:ordinary,operatorUid:admin,takeoverRevision:revision}),denied);
            const result=await inspect(club,{db:incoming,operatorUid:successor,takeoverRevision:revision});
            assert.notEqual(result.certificate.revision,revision);
            assert.equal(result.certificate.phase,'ACTIVE');
        } finally { release.open(); }
        await rejected;
        const active=(await observe(club)).certificate;
        assert.notEqual(active.revision,revision);
        assert.equal((await data(receipt(reader,club,'p00000'))).financialClassificationR14.revision,active.revision);
        accepted(['L11','L13','L14'],'Stale normalizer, wrong tenant, and Club Admin each fail without changing the new certified receipt');
    }

    for(const [club,id,takeover] of [['expire-before-final','L09',false],['stale-final','L12',true]]) {
        await seed(club);
        let replacement;
        await assert.rejects(inspect(club,{async onStage(stage,v){
            if (stage!=='before-certification') return;
            await elapsedFence(club,v.revision);
            if(takeover) replacement=await inspect(club,{db:incoming,operatorUid:successor,takeoverRevision:v.revision});
        }}),{code:'exam/history-fence-stale'});
        const state=await observe(club);
        if(replacement) {
            assert.equal(state.certificate.revision,replacement.certificate.revision);
            assert.equal(state.certificate.phase,'ACTIVE');
        } else {
            assert.equal(state.certificate.phase,'PREPARING');
            assert.equal(examCollectionStatus({examHistoryFenceR14:state.fence},period,state.certificate).code,'exam/history-preparing');
        }
        accepted([id],'Final publication fails when the server fence is expired or has been replaced');
    }

    async function addProfiles(club, start, count) {
        const batcher = fixtures(start+count).slice(start);
        await env.withSecurityRulesDisabled(async test=>{
            const db=test.firestore();
            for(let i=0;i<batcher.length;i+=400) {
                const batch=sdk.writeBatch(db);
                for (const [id,fields] of batcher.slice(i,i+400)) batch.set(member(db,club,id),fields);
                await batch.commit();
            }
        });
    }
    const large='actual-page-cap';
    await seed(large,0,0);
    let previousSize=0;
    for(const [size, expectedQueries] of [[0,1],[1,1],[250,2],[7999,32],[8000,33],[8001,33]]) {
        await addProfiles(large,previousSize,size-previousSize);
        previousSize=size;
        let documents=0,queries=0;
        let stopped;
        try {
            const rows=await readExamHistoryCollection({sdk,ref:collection(reader,large,'profiles'),guard:()=>{},
                onPage(page){queries++;documents+=page.returned;}});
            assert.equal(rows.length,size);
        } catch(error) {
            assert.equal(size,8001);
            assert.equal(error.code,'exam/history-inventory-limit');
            assert.equal(error.inventory.verifiedDocuments,8000);
            assert.equal(error.inventory.additionalDocumentsObserved,1);
            stopped=error.code;
        }
        assert.equal(queries,expectedQueries);
        assert.equal(documents,size);
        proof.pagination.push({size,queries,documents,outcome:stopped||'COMPLETE'});
        console.log('PAGINATION',size,queries,documents,stopped||'COMPLETE');
    }
    const segmented = await inspect(large);
    assert.equal(segmented.certificate.phase, 'ACTIVE');
    assert.equal(segmented.certificate.proof.profiles, 8001);
    assert.equal(segmented.inventoryEvidence.profiles.stats.newSegments, 2);
    accepted(['P7'],'An exact 8001-row corpus completes under two server-owned segments', {
        proof: segmented.certificate.proof, checkpoint: segmented.inventoryEvidence.profiles,
        reads: segmented.readPages, documents: segmented.documentsReturned,
    });

    {
        const club='operator-review';
        await seed(club,3,1);
        await env.withSecurityRulesDisabled(async test=>{
            const db=test.firestore();
            const batch=sdk.writeBatch(db);
            batch.set(receipt(db,club,'outside'),{type:'Lệ phí thi',examTitle:'Thi Quý 3/2026',amount:260000,profileId:'p00001'});
            batch.set(receipt(db,club,'unclear'),{type:'Lệ phí thi',examTitle:'Thi Quý 4/2026',amount:270000});
            await batch.commit();
        });
        const requests=[
            {receiptId:'p00000',profileId:'p00000',decision:'CONFIRM_VERIFIED_EXAM',evidenceRef:'DEMO-ORIGINAL-01'},
            {receiptId:'outside',profileId:'p00001',decision:'CONFIRM_UNRELATED_PERIOD',evidenceRef:'DEMO-OTHER-02'},
            {receiptId:'unclear',profileId:'',decision:'KEEP_UNRESOLVED',evidenceRef:'DEMO-HOLD-03'},
        ];
        await assert.rejects(inspect(club,{reviewRequests:[{...requests[0],profileId:'p00002'}]}),
            {code:'exam/review-evidence-mismatch'});
        const held=await checkPaused(club);
        const inspected=await inspect(club,{resumeRevision:held.revision,reviewRequests:requests});
        assert.equal(inspected.certificate.phase,'REVIEW_REQUIRED');
        assert.equal(inspected.certificate.unresolved,1);
        assert.equal(inspected.reviewDecisions.length,3);
        assert.equal(inspected.reviewReads,3);
        for (const request of requests) {
            const ref=sdk.doc(quarter(reader,club),'reviewRuns',held.revision,'receipts',request.receiptId);
            const stored=await data(ref);
            assert.equal(stored.decision,request.decision);
            assert.equal(stored.profileId,request.profileId);
            assert.equal(stored.evidenceRef,request.evidenceRef);
            assert.equal(stored.operatorUid,operator);
            assert.match(stored.sourceDigest,/^[a-f0-9]{64}$/u);
            await assert.rejects(sdk.updateDoc(ref,{evidenceRef:'DEMO-IMMUTABLE'}),denied);
        }
        const known=await data(claim(reader,club,'p00000'));
        assert.equal(known.receiptId,'p00000');
        assert.equal((await sdk.getDocFromServer(claim(reader,club,'p00001'))).exists(),false);
        assert.equal((await sdk.getDocFromServer(claim(reader,club,'p00002'))).exists(),false);
        accepted(['R01'],'Privileged review records three verified server scopes, keeps unknown ownership on hold and preserves decision records');
    }

    assert.deepEqual([...new Set(proof.lease.flatMap(x=>x.ids).filter(id=>id.startsWith('L')))].sort(),
        Array.from({length:15},(_,index)=>'L'+String(index+1).padStart(2,'0')));
} catch (error) {
    proof.status='FAIL';
    proof.error=String(error);
    console.error(error);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await env.cleanup();
}
