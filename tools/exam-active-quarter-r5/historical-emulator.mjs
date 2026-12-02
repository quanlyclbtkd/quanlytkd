import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [sdkRoot,output]=process.argv.slice(2);
assert(path.isAbsolute(sdkRoot || '') && output, 'Provide SDK installation directory and output path');
const require=createRequire(path.join(sdkRoot,'package.json'));
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
const projectId=process.env.GCLOUD_PROJECT;
assert.equal(host,'127.0.0.1');
assert.equal(projectId,'demo-a9r18-exam-r5-history');
const env=await initializeTestEnvironment({projectId,firestore:{host,port:Number(port),rules:fs.readFileSync('firestore.rules','utf8')}});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'exam-history-r5-'));
const uid='demo-operator', actor={uid:'demo-admin'}, revised='demo-reviewed-1', q='2026-Q4';
const primary='historical-valid', blocked='historical-blocked', stale='historical-changed';
const phase={phase:'normalizing',revision:revised};
const titles={hard:'thi quý 4 / 2026',normal:'Thi Quý 4/2026'};
const payment={type:'Lệ phí thi',amount:250000,date:'2027-01-05',txMonth:'2026-09',timestamp:1799107200000,
    currentBeltAtPayment:'Đai vàng - Cấp 7',examTargetBelt:'Đai xanh lá - Cấp 6',branch:'CS1',studentName:'Cùng tên'};
const profiles={
    first:{profileId:'old-id',memberId:'MEM-90',displayName:'Cùng tên sau đổi tên'},
    second:{profileId:'p-2',memberId:'MEM-91',displayName:'Cùng tên'},
};
const root=process.cwd(), operator=env.authenticatedContext(uid,{role:'super_admin'}).firestore();
const ref=(db,club,...parts)=>sdk.doc(db,'clubs',club,...parts);
const run=(club,kind,limit,extra={})=>{
    const state=extra.path || path.join(temp,club);
    const args=['tools/exam-active-quarter-r5/historical-review.mjs','--sdk-root',sdkRoot,
        '--club',club,'--operator',uid,'--revision',revised,'--checkpoint',state,'--period',q,
        '--page-size','35','--action',kind,'--limit',String(limit)];
    const child=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',env:process.env,timeout:30000});
    assert.equal(child.status,extra.exit??0,child.stderr || child.stdout);
    return extra.exit ? child.stderr+child.stdout : JSON.parse(child.stdout.trim().split('\n').at(-1));
};
const snapshot=(p,suffix='')=>JSON.parse(fs.readFileSync(path.join(temp,p)+suffix,'utf8'));
const inventory=club=>{
    let parts=0,result;
    do {
        result=run(club,'inventory',2);
        parts++;
        assert(parts<10);
    } while (!result.complete);
    return parts;
};
try {
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore();
        const batch=sdk.writeBatch(db);
        batch.set(sdk.doc(db,'users',actor.uid),{clubId:primary,role:'admin',status:'active'});
        for (const club of [primary,blocked,stale]) {
            batch.set(ref(db,club),{clubName:club,examQuarterSealV1:phase});
            for(const [id,profile] of Object.entries(profiles)) batch.set(ref(db,club,'profiles',id),profile);
        }
        batch.set(ref(db,primary,'transactions','missing-variant'),{...payment,profileId:'old-id',examTitle:titles.hard});
        batch.set(ref(db,primary,'transactions','other-profile'),{...payment,memberId:'MEM-91',examTitle:titles.normal,
            type:'Học phí + Lệ phí thi',examAmount:250000,amount:950000,accountingMonths:['2026-09','2027-01'],
            components:[{kind:'tuition',amount:700000,month:'2026-09'},{kind:'exam',amount:250000,examTitle:titles.normal}]});
        batch.set(ref(db,primary,'transactions','expense'),{...payment,type:'Chi phí kỳ thi',amount:150000,examTitle:titles.normal});
        batch.set(ref(db,primary,'transactions','cancelled'),{...payment,profileId:'old-id',examPaidCancelled:true,examTitle:titles.normal});
        for(let i=0;i<71;i++) batch.set(ref(db,primary,'transactions','non-exam-'+i),{type:'Thu khác',amount:100000+i});
        batch.set(ref(db,blocked,'transactions','name-only'),{...payment,examTitle:titles.hard});
        batch.set(ref(db,blocked,'transactions','orphan'),{...payment,examTitle:titles.normal,profileId:'profile-unknown'});
        batch.set(ref(db,blocked,'transactions','conflicting'),{...payment,examTitle:titles.normal,profileId:'old-id',memberId:'MEM-91'});
        for (const id of ['duplicate-1','duplicate-2']) batch.set(ref(db,blocked,'transactions',id),
            {...payment,examTitle:titles.normal,profileId:'old-id'});
        batch.set(ref(db,blocked,'transactions','alternate-kind'),{type:'Thu khác',amount:250000,
            paymentComponents:[{kind:'exam',amount:250000}]});
        batch.set(ref(db,blocked,'transactions','separate-event'),{...payment,examTitle:titles.normal,profileId:'old-id',examEventId:'secondary'});
        batch.set(ref(db,stale,'transactions','modified-after-plan'),{...payment,examTitle:titles.normal,profileId:'old-id'});
        await batch.commit();
    });
    const pageRuns=inventory(primary);
    assert(pageRuns>=2);
    const original=snapshot(primary),review=snapshot(primary,'.review.json');
    assert.equal(original.transactions.results,75);
    assert.equal(review.unresolved.length,0);
    assert.deepEqual(review.periods[q].obligations.map(p=>p.profileId).sort(),['first','second']);
    assert.equal((await sdk.getDocFromServer(ref(operator,primary,'transactions','missing-variant'))).data().examPeriod,undefined);
    assert.equal(run(primary,'apply',1).processed,1);
    assert.equal(run(primary,'apply',8).complete,true);
    assert.equal(run(primary,'apply',8).processed,0);
    const wrong=run(stale,'inventory',2,{path:path.join(temp,primary),exit:1});
    assert.match(wrong,/Checkpoint belongs to another tenant/);

    inventory(stale);
    await sdk.updateDoc(ref(operator,stale,'transactions','modified-after-plan'),{examPeriod:'2027-Q1'});
    assert.match(run(stale,'apply',8,{exit:2}),/"outstanding":1/);
    assert.equal(snapshot(stale,'.journal.json').entries['modified-after-plan'].result,'SOURCE_CHANGED');

    inventory(blocked);
    const blockedReview=snapshot(blocked,'.review.json');
    assert.equal(blockedReview.unresolved.length,7);
    assert.equal(blockedReview.periods[q].obligations.length,0);
    assert.equal(blockedReview.unresolved.find(r=>r.docId==='name-only').status,'AMBIGUOUS_PARTICIPANT');
    assert.equal(blockedReview.unresolved.find(r=>r.docId==='orphan').status,'ORPHAN_PROFILE');
    assert.equal(blockedReview.unresolved.filter(r=>r.status==='DUPLICATE_PAYMENT').length,2);
    assert.match(run(blocked,'seal-read-only',8,{exit:1}),/Quarter reconciliation required/);
    assert.deepEqual((await sdk.getDocFromServer(ref(operator,blocked))).data().examQuarterSealV1,phase);

    const sealed=run(primary,'seal-read-only',8);
    assert.equal(sealed.financialDelta,0);
    assert.equal(sealed.normalized,4);
    const stored=(await sdk.getDocFromServer(ref(operator,primary,'transactions','missing-variant'))).data();
    assert.equal(stored.examPeriod,q);
    assert.equal(stored.amount,payment.amount);
    assert.equal(stored.txMonth,payment.txMonth);
    assert.equal(stored.date,payment.date);

    const client=env.authenticatedContext(actor.uid).firestore();
    const {FinanceService}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')));
    globalThis.document={getElementById:()=>({value:'2026-12'})};
    globalThis.window={userRole:'admin',_fb_init:sdk,
        __verifiedAuthContextState:{ready:true,clubId:primary,uid:actor.uid,role:'admin',generation:1,authGeneration:1,sessionEpoch:1},
        __store:{db:client,clubId:primary,currentUser:actor,profiles,transactions:[]}};
    const exact=await FinanceService.loadExamQuarterEvidence();
    assert.equal(exact.state,'COMPLETE');
    assert.equal(exact.canCollect,false);
    assert.deepEqual(exact.ledger.records.map(row=>row.profileId).sort(),['first','second']);
    assert.equal(exact.ledger.revenue,500000);
    assert.equal(exact.ledger.expenseTotal,150000);
    assert.equal(exact.ledger.profit,350000);
    assert.equal(exact.ledger.byProfile.first.id,'missing-variant');
    assert.equal(window.__store.transactions.length,0);
    const report={status:'PASS',scope:'synthetic historical review and accepted read-only seal',pageRuns,
        normalized:sealed.normalized,financialDelta:sealed.financialDelta,unresolved:blockedReview.unresolved.map(row=>({
            receipt:row.docId,status:row.status,amountPreserved:true,
        })),wrongTenantRejected:true,changedSourceRejected:true,resume:true,idempotence:true,
        application:{state:exact.state,paid:exact.ledger.count,revenue:exact.ledger.revenue,
            expense:exact.ledger.expenseTotal,profit:exact.ledger.profit,queries:exact.queries,canCollect:exact.canCollect}};
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
} finally {
    await env.cleanup();
    fs.rmSync(temp,{recursive:true,force:true});
}
