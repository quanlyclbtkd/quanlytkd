import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { openNormalizationEmulator } from '../exam-period-normalization-r3/emulator.mjs';
import { buildInventory, hash } from '../exam-period-normalization-r3/inventory.mjs';
import { isExamPeriod } from '../exam-period-normalization-r3/period.mjs';
import { reviewExamHistory, verifyNormalizedHistory } from './historical.mjs';

const { values } = parseArgs({ options: {
    action: { type:'string', default:'inventory' },
    club: { type:'string' }, operator: { type:'string' }, revision: { type:'string' },
    checkpoint: { type:'string' }, period: { type:'string', multiple:true },
    'sdk-root': {type:'string', default:'.'}, 'page-size': { type:'string', default:'200' },
    limit: { type:'string', default:'8' },
} });
const action=values.action, club=values.club, uid=values.operator, revision=values.revision;
const periods=values.period || [];
assert(['inventory','apply','seal-read-only'].includes(action));
assert(club && uid && revision && values.checkpoint && periods.length && periods.every(isExamPeriod),
    'Provide --club, --operator, --revision, --checkpoint and one or more --period flags');
const base=path.resolve(values.checkpoint), count=Number(values.limit), pageSize=Number(values['page-size']);
const read=file=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
const save=(file,data)=>{
    const tmp=file+'.'+process.pid+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,file);
};
const require=createRequire(path.resolve(values['sdk-root'],'package.json'));
const testing=require('@firebase/rules-unit-testing'), sdk=require('firebase/firestore');
const session=await openNormalizationEmulator({ testing, sdk, clubId:club, uid, syntheticFenceRevision:revision });
try {
    if (action==='inventory') {
        const prior=read(base);
        const result=await session.inventory(prior || undefined,{pageSize,maxPages:count,onPage:state=>save(base,state)});
        if (result.complete) {
            const review=reviewExamHistory(result.report,periods);
            save(base+'.plan.json',result.report);
            save(base+'.review.json',review);
            console.log(JSON.stringify({action,complete:true,counts:result.report.counts,
                unresolved:review.unresolved.length,writes:0}));
        } else console.log(JSON.stringify({action,complete:false,writes:0}));
    } else {
        const before=read(base), plan=read(base+'.plan.json');
        assert(before?.profiles.complete && before?.transactions.complete && plan,'Complete inventory required');
        assert.equal(plan.digest,buildInventory(before.scope,before.profiles.rows,before.transactions.rows).digest);
        const review=reviewExamHistory(plan,periods);
        if (action==='apply') {
            const file=base+'.journal.json';
            const result=await session.apply(plan,read(file),{maxRecords:count,onRecord:journal=>save(file,journal)});
            console.log(JSON.stringify({action,processed:result.processed,complete:result.complete,outstanding:result.outstanding,
                unresolved:review.unresolved.length}));
            if (!result.complete && result.processed<count) process.exitCode=2;
        } else {
            assert(!Object.values(review.periods).some(period=>period.issues.length),'Quarter reconciliation required before the read-only seal');
            const journal=read(base+'.journal.json');
            const acknowledged=new Set(Object.entries(journal?.entries || {})
                .filter(([,row])=>['APPLIED','ALREADY_NORMALIZED'].includes(row.result)).map(([id])=>id));
            assert.equal(journal?.planDigest ?? plan.digest,plan.digest);
            assert(plan.plan.every(item=>acknowledged.has(item.docId)), 'Metadata updates are outstanding');
            let current;
            do {
                current=await session.inventory(current?.state,{pageSize,maxPages:count});
            } while (!current.complete);
            const metrics=verifyNormalizedHistory(before,plan,current.state);
            const currentReview=reviewExamHistory(current.report,periods);
            assert.deepEqual(currentReview.periods,review.periods);
            const newPeriods={};
            for (const [period,detail] of Object.entries(review.periods)) {
                const exact=await session.quarterEvidence(period,{pageSize,maxPages:100});
                assert(exact.completeForField,'Canonical quarter query was incomplete');
                assert.deepEqual(exact.rows.map(row=>row.docId).sort(),detail.verifiedReceiptIds);
                newPeriods[period]={documents:exact.rows.length,unresolved:0};
            }
            const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
            const env=await testing.initializeTestEnvironment({projectId:process.env.GCLOUD_PROJECT,firestore:{host,port:Number(port)}});
            try {
                const db=env.authenticatedContext(uid,{role:'super_admin'}).firestore();
                const ref=sdk.doc(db,'clubs',club);
                const seal={phase:'sealed-read-only',revision:'verified-'+hash([revision,current.report.digest,periods]),
                    inventoryDigest:current.report.digest,periods:newPeriods};
                await sdk.runTransaction(db, async tx=>{
                    const current=await tx.get(ref);
                    const authority=current.data()?.examQuarterSealV1;
                    assert(current.metadata.fromCache===false && authority?.phase==='normalizing' && authority.revision===revision,
                        'Migration fence changed before sealing');
                    tx.update(ref,{examQuarterSealV1:seal});
                });
                assert.deepEqual((await sdk.getDocFromServer(ref)).data()?.examQuarterSealV1,seal);
                save(base+'.seal.json',{status:'PASS_READ_ONLY',seal,...metrics});
                console.log(JSON.stringify({action,status:'PASS_READ_ONLY',...metrics,periods:newPeriods}));
            } finally {
                await env.cleanup();
            }
        }
    }
} finally {
    await session.close();
}
