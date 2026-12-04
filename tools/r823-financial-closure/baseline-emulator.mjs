import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';

const [sourceRoot, output] = process.argv.slice(2);
assert(sourceRoot && output);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/u);
const projectId = process.env.GCLOUD_PROJECT;
assert.match(projectId || '', /^demo-[a-z0-9-]+$/u);
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const env = await initializeTestEnvironment({projectId, firestore:{
    host, port:Number(port), rules: fs.readFileSync(path.join(sourceRoot, 'firestore.rules'),'utf8'),
}});
const clubId='demo-legacy', uid='demo-admin';
try {
    await env.withSecurityRulesDisabled(async context => {
        const db=context.firestore(), batch=sdk.writeBatch(db), club=sdk.doc(db,'clubs',clubId);
        batch.set(club,{accountStatus:'active'});
        batch.set(sdk.doc(db,'users',uid),{role:'admin',clubId,status:'active'});
        batch.set(sdk.doc(club,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(club,'transactions','unindexed'),{profileId:'synthetic-student',type:'Học phí',
            amount:15000,txMonth:'2026-10',date:'2026-10-16',branch:'CS2',
            components:[{kind:'tuition',type:'Học phí',month:'2026-01',amount:15000}]});
        batch.set(sdk.doc(club,'transactions','legacy-month'),{type:'Thu khác',
            amount:18000,month:'2026-05',date:'2026-04-12',branch:'CS1'});
        await batch.commit();
    });
    const db=env.authenticatedContext(uid).firestore();
    const colRef=sdk.collection(db,'clubs',clubId,'transactions');
    globalThis.window={_fb_init:sdk,userRole:'admin',__store:{db,colRef,clubId,currentUser:{uid}},
        __verifiedAuthContextState:{ready:true,uid,clubId,role:'admin',generation:1},
        getCanonicalTransactionReadMode:()=> 'legacy'};
    const load=file=>import(pathToFileURL(path.resolve(sourceRoot,file)));
    const {FinanceService}=await load('js/services/finance.service.js');
    const {loadTransactionsForReportPeriod}=await load('js/firebase/paginatedQuery.js');
    const tuition=await FinanceService.getCompleteMonthEvidence({month:'2026-01'});
    const january=await loadTransactionsForReportPeriod({colRef,months:['2026-01']});
    const april=await loadTransactionsForReportPeriod({colRef,months:['2026-04']});
    const may=await loadTransactionsForReportPeriod({colRef,months:['2026-05']});
    const result={status:'BASELINE_RED_CONFIRMED',reader:{serverComplete:tuition.serverComplete,
        ids:tuition.rows.map(r=>r.id),sources:tuition.sources.map(s=>({source:s.source,confirmed:s.allPagesServerConfirmed,count:s.documentCount}))},
        report:{january:january.transactions.map(r=>r.amount),april:april.cashTransactions.map(r=>r.amount),may:may.cashTransactions.map(r=>r.amount)}};
    assert.deepEqual([result.reader.serverComplete,result.reader.ids,result.report.january,result.report.april,result.report.may],
        [true,[],[15000],[18000],[]]);
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result));
} finally {
    await env.cleanup();
}
