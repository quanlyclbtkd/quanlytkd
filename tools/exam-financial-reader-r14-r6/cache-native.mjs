import assert from 'node:assert/strict';
import fs from 'node:fs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
assert(port && process.argv[2], 'Synthetic loopback only');
const club = 'r6-cache-fixture', projectId = 'demo-exam-cache-r14-r6';
const month = new Date(Date.now()+7*3600000).toISOString().slice(0,7);
const adminA = 'r6-admin-a', adminB = 'r6-admin-b';
const rootRef = db => sdk.doc(db,'clubs',club);
const statsRef = db => sdk.doc(rootRef(db),'stats',month.replace('-','_'));
const source = fs.readFileSync('js/core/clubStatsAutoCache.js','utf8');
const env = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:Number(port),rules:fs.readFileSync('firestore.rules','utf8')}});
const aDb = env.authenticatedContext(adminA).firestore(), bDb = env.authenticatedContext(adminB).firestore();
const txs = value => [{id:'synthetic-valid',type:'Học phí',amount:value,txMonth:month}];
let confirmed = false;
const observed = [];
function client(db,uid) {
    const store={db,clubId:club,_activeTxListenerMonth:month,_activeTxReadMode:'canonical',
        _activeTxProjectionEpoch:{},transactions:txs(45000),profiles:{a:{status:'active'}}};
    const window={userRole:'admin',__store:store,_fb_init:sdk,getAppContext:()=>({db,clubId:club}),
        __verifiedAuthContextState:{ready:true,uid,role:'admin',clubId:club,generation:1,sessionEpoch:1,authGeneration:1},
        ProductionAuthorityPolicy:{mode:'client-only',statsWriter:'client'},
        FinanceService:{getCompleteMonthEvidence:async () => {
            const snap=await sdk.getDocFromServer(sdk.doc(rootRef(db),'transactions','synthetic-valid'));
            return {serverComplete:confirmed && snap.exists() && !snap.metadata.fromCache,rows:[snap.data()],pageCount:1,sources:[{documentCount:1}]};
        }},
    };
    let revision = 0;
    const change = (invalid,amount) => {
        store.transactions=txs(amount);
        store.transactionCoverage={clubId:club,month,readMode:'canonical',ready:true,complete:!invalid,pageServerComplete:!invalid,
            reason:invalid?'financial-integrity-review':'',financialIntegrityIssues:invalid?[{id:'legacy-fixture',code:'INVALID_LEGACY_COMPONENT'}]:[],
            pageEvidence:{epoch:store._activeTxProjectionEpoch,meta:{canonical:{trusted:true,revision:++revision}}}};
    };
    new Function('window',source.slice(0,source.indexOf('\nexport {')))(window);
    change(false,45000);
    return { api:window.syncClubStatsCache, store, change };
}
try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), batch=sdk.writeBatch(db);
        batch.set(rootRef(db),{clubName:'R6 cache fixture',accountStatus:'active'});
        for(const uid of [adminA,adminB]) batch.set(sdk.doc(db,'users',uid),{role:'admin',clubId:club,status:'active'});
        batch.set(sdk.doc(rootRef(db),'transactions','synthetic-valid'),txs(45000)[0]);
        await batch.commit();
    });
    const a=client(aDb,adminA), b=client(bDb,adminB);
    const aFirst=await a.api('native-valid');
    assert.equal(aFirst.ok,true);
    observed.push({event:'verified baseline',...aFirst.transport});
    a.change(true,45000);
    const review=await a.api('native-observed-review');
    assert.equal(review.ok,true);
    assert.equal(review.transport.acknowledgedWrites,2);
    const reviewRoot=(await sdk.getDocFromServer(rootRef(bDb))).data();
    const reviewStats=(await sdk.getDocFromServer(statsRef(bDb))).data();
    assert.equal(reviewRoot.cacheCoverage.financeComplete,false);
    assert.equal(reviewRoot.cacheCoverage.financeState,'FINANCIAL_REVIEW_REQUIRED');
    assert.deepEqual(reviewRoot.cacheCoverage,reviewStats.cacheCoverage);
    assert.equal(reviewRoot.cachedCurrentMonthRevenue,45000);
    assert.equal(reviewRoot.cachedActiveCount,1);
    observed.push({event:'review whole atomic commit ACK',...review.transport});

    const old=await b.api('native-stale-client');
    assert.equal(old.ok,false);
    assert.equal(old.transport.acknowledgedWrites,0);
    assert.equal((await sdk.getDocFromServer(rootRef(aDb))).data().cacheCoverage.financeComplete,false);
    observed.push({event:'independent stale client held after observed review',...old.transport,
        queries:0,queryDocumentResults:0,evidencePoints:1});
    b.change(true,45000);
    const duplicate=await b.api('native-review-duplicate');
    assert.equal(duplicate.ok,true);
    assert.equal(duplicate.transport.acknowledgedWrites,0);
    observed.push({event:'duplicate invalidation across clients',...duplicate.transport});
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore();
        await sdk.updateDoc(sdk.doc(rootRef(db),'transactions','synthetic-valid'),{amount:92000});
    });
    confirmed=true;
    a.change(false,92000);
    const recovered=await a.api('native-recovered');
    assert.equal(recovered.ok,true);
    const fresh=(await sdk.getDocFromServer(rootRef(bDb))).data();
    assert.equal(fresh.cacheCoverage.financeState,'RECOVERED_COMPLETE');
    assert.equal(fresh.cachedCurrentMonthRevenue,92000);
    assert.deepEqual(fresh.cacheCoverage,(await sdk.getDocFromServer(statsRef(bDb))).data().cacheCoverage);
    observed.push({event:'new evidence recovered',...recovered.transport,
        queries:0,queryDocumentResults:0,evidencePoints:1});
    b.change(false,45000);
    assert.equal((await b.api('native-delayed-client')).ok,false);
    assert.equal((await sdk.getDocFromServer(rootRef(aDb))).data().cachedCurrentMonthRevenue,92000);
    fs.writeFileSync(process.argv[2],JSON.stringify({status:'PASS',actorCount:2,observed},null,2));
} finally {
    await env.cleanup();
}
