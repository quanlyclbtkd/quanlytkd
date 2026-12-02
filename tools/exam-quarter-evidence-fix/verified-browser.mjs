// Run the shipped HTML against the bundled Web SDK and a demo Firestore Emulator.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [rootArg, sdkRoot, webSdkRoot, out, mode = 'fixed'] = process.argv.slice(2);
const root = path.resolve(rootArg);
assert(['baseline','fixed'].includes(mode));
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '').split(':');
const projectId = process.env.GCLOUD_PROJECT;
assert.equal(host,'127.0.0.1');
assert.equal(projectId,'demo-exam-quarter-read-evidence');
const require = createRequire(path.join(sdkRoot,'package.json'));
const sdk = require('firebase/firestore');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { loadPlaywright,browserExecutable } = await import(pathToFileURL(path.join(root,'tools/test-runtime.mjs')));
const env = await initializeTestEnvironment({projectId,firestore:{host,port:+port,rules:fs.readFileSync(path.join(root,'firestore.rules'),'utf8')}});
const club = 'club-quarter-history';
const uid = 'review-admin';
const staleClub = 'club-stale-exam-coverage';
const staleAdmin = 'stale-review-admin';
const period = '2026-Q4';
const red = 'Đai đỏ - Cấp 4';
const nextBelt = 'Đai đỏ 1 vạch - Cấp 3';
const yellow = 'Đai vàng - Cấp 7';
const name = 'Võ Sinh Thu Riêng';
const rawTitle = 'Thi quý 4 / 2026';
const profiles = {
    quick:{displayName:name,memberId:'VS001',belt:red,status:'active',branch:'CS1'},
    'stable-old-key':{displayName:'Võ Sinh Đổi Tên',memberId:'VS002',belt:yellow,status:'active',branch:'CS1'},
    'component-only':{displayName:'Võ Sinh Thu Gộp',memberId:'VS003',belt:yellow,status:'active',branch:'CS2'},
    'no-payment':{displayName:'Võ Sinh Chưa Xác Minh',memberId:'VS004',belt:yellow,status:'active',branch:'CS1'},
    'cancel-only':{displayName:'Võ Sinh Đã Hủy Phiếu',memberId:'VS005',belt:yellow,status:'active',branch:'CS2'},
};
const stamp = Date.UTC(2026,9,28);
const legacyQuick = {type:'Lệ phí thi',profileId:'quick',studentName:name,profileName:name,
    description:name+' (Thi lên '+nextBelt+')',examTitle:'Thi lên '+nextBelt,
    currentBeltAtPayment:red,examTargetBelt:nextBelt,amount:300000,
    txMonth:'2026-10',date:'2026-10-28',timestamp:stamp,branch:'CS1'};
const bundle = {type:'Học phí',profileId:'stable-old-key',studentName:'Tên Trên Phiếu Cũ',
    description:'Tên Trên Phiếu Cũ',examTitle:rawTitle,examAmount:300000,amount:930000,txMonth:'2026-09',
    date:'2027-01-05',timestamp:Date.UTC(2027,0,5),accountingMonths:['2026-09','2027-01'],branch:'CS1',
    components:[{kind:'tuition',amount:580000},{kind:'exam',examTitle:rawTitle,amount:300000},{kind:'other',amount:50000}]};
const documents = {
    'oct-quick':legacyQuick,
    'mixed-cross-accounting-month':bundle,
    'component-only':{...bundle,type:'Thu gộp',profileId:'component-only',studentName:'Võ Sinh Thu Gộp',
        description:'Võ Sinh Thu Gộp',examTitle:'',amount:325000,txMonth:'2026-11',date:'2026-11-15',branch:'CS2',
        components:[{kind:'exam',label:'Quý IV 2026',amount:300000},{kind:'other',amount:25000}]},
    'dec-expense':{type:'Chi phí kỳ thi',description:'Thuê sân thi',amount:180000,branch:'Chung',
        date:'2026-12-02',txMonth:'2026-12',timestamp:Date.UTC(2026,11,2)},
    'cancelled-previous':{...legacyQuick,profileId:'cancel-only',examPaidCancelled:true},
    'different-event-period':{...legacyQuick,profileId:'no-payment',examTitle:'Thi quý 3 / 2026'},
    'name-only':{type:'Lệ phí thi',studentName:'Võ Sinh Chưa Xác Minh',amount:200000,examTitle:rawTitle,
        txMonth:'2026-12',date:'2026-12-01',timestamp:stamp,branch:'CS1'},
};
const webOrigin = 'https://www.gstatic.com/firebasejs/10.7.1/';
const webModules = ['firebase-app.js','firebase-auth.js','firebase-firestore.js'];
const indexes = JSON.parse(fs.readFileSync(path.join(root,'firestore.indexes.json'),'utf8')).indexes;
const typeIndex = indexes.find(index => index.collectionGroup==='transactions' && index.queryScope==='COLLECTION'
    && index.fields.map(field=>field.fieldPath).join(',')==='type,txMonth,timestamp');
assert(typeIndex);
const expectedOrder = typeIndex.fields.slice(1).map(({fieldPath,order})=>[fieldPath,order==='DESCENDING'?'desc':'asc']);
let server, browser;
const proof = {mode,viewports:[],indexOrder:expectedOrder,clientSdk:'10.7.1',server:'local Firestore Emulator'};
try {
    await env.withSecurityRulesDisabled(async ctx => {
        const db=ctx.firestore(), batch=sdk.writeBatch(db);
        batch.set(sdk.doc(db,'users',uid),{clubId:club,role:'admin',status:'active'});
        batch.set(sdk.doc(db,'clubs',club),{clubName:'CLB kiểm thử',active:true});
        for (const [id,body] of Object.entries(documents)) batch.set(sdk.doc(db,'clubs',club,'transactions',id),body);
        batch.set(sdk.doc(db,'users',staleAdmin),{clubId:staleClub,role:'admin',status:'active'});
        batch.set(sdk.doc(db,'clubs',staleClub),{clubName:'CLB kiểm thử xác nhận cũ',active:true,
            examQuarterSealV1:{phase:'sealed-read-only',revision:'demo-old',periods:{[period]:{documents:2,unresolved:0}}}});
        batch.set(sdk.doc(db,'clubs',staleClub,'transactions','positive'),legacyQuick);
        batch.set(sdk.doc(db,'clubs',staleClub,'transactions','cost'),documents['dec-expense']);
        await batch.commit();
    });
    const { FinanceService } = await import(pathToFileURL(path.join(root,'js/services/finance.service.js')));
    const actor = {uid:staleAdmin};
    globalThis.document = {getElementById:()=>({value:'2026-12'})};
    globalThis.window = {userRole:'admin',_fb_init:sdk,
        __verifiedAuthContextState:{uid:staleAdmin,clubId:staleClub,role:'admin',ready:true,generation:1,authGeneration:1,sessionEpoch:1},
        __store:{db:env.authenticatedContext(staleAdmin).firestore(),clubId:staleClub,auth:{currentUser:actor},currentUser:actor,profiles}};
    const stale = await FinanceService.loadExamQuarterEvidence();
    assert.equal(stale.state,'PARTIAL');
    assert.equal(stale.verifiedComplete,false);
    assert.equal(stale.canCollect,false);
    assert.equal(stale.coverageReads,2);
    assert.equal(stale.ledger.count,mode==='fixed'?1:0);
    assert.equal(stale.ledger.expenseTotal,mode==='fixed'?180000:0);
    assert.equal(stale.queries.length,mode==='fixed'?3:1);
    proof.mismatchedSeal={status:'PASS',ledgerCount:stale.ledger.count,expense:stale.ledger.expenseTotal,reads:stale.queries.length};
    delete globalThis.window;
    delete globalThis.document;
    server=http.createServer((request,response)=>{
        const url=new URL(request.url,'http://127.0.0.1');
        const file=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
        if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
        const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css'};
        response.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'});
        response.end(fs.readFileSync(file));
    });
    await new Promise(resolve=>server.listen(0,host,resolve));
    const origin='http://'+host+':'+server.address().port;
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--disable-background-networking','--disable-gpu']});
    for (const width of [320,390,430,1280]) {
        const mobile = width<500;
        const context=await browser.newContext({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
        await context.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if (url.origin===origin || url.origin==='http://'+host+':'+port) return route.continue();
            if (url.href.startsWith(webOrigin)) {
                const filename=url.href.slice(webOrigin.length);
                if (webModules.includes(filename)) return route.fulfill({
                    contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'},
                    body:fs.readFileSync(path.join(webSdkRoot,filename)),
                });
            }
            return route.abort('blockedbyclient');
        });
        const page=await context.newPage();
        const failures=[];
        page.on('pageerror',error=>failures.push(error.message));
        await page.goto(origin+'/',{waitUntil:'load'});
        await page.waitForFunction(()=>window.__appLoaded && window.FinanceService?.getExamQuarterView
            && window.requestExamQuarterRefresh && window.getCurrentActiveTabId,null,{timeout:20000});
        const bootstrap=await page.evaluate(async ({projectId,port,club,uid,profiles,expectedOrder,webOrigin})=>{
            const web=await import(webOrigin+'firebase-firestore.js');
            const published=window._fb_init;
            const boot={getDocsFromServer:published.getDocsFromServer===web.getDocsFromServer,
                getDocFromServer:published.getDocFromServer===web.getDocFromServer};
            const app=published.initializeApp({projectId,apiKey:'demo-local-only'},'demo-exam-quarter');
            const db=published.getFirestore(app);
            web.connectFirestoreEmulator(db,'127.0.0.1',Number(port),{mockUserToken:{sub:uid,user_id:uid}});
            const state=window.__quarterQA={queries:[],coverage:[],inProgress:0,peak:0,offline:false,writes:0,listeners:0};
            const observable=new WeakMap(), markers=new WeakMap();
            const original={...published};
            for (const key of ['where','orderBy','limit','startAfter']) published[key]=(...args)=>{
                const result=original[key](...args);
                markers.set(result,{key,args});
                return result;
            };
            published.query=(ref,...clauses)=>{
                const query=original.query(ref,...clauses);
                observable.set(query,{path:ref.path,clauses:clauses.map(c=>markers.get(c))});
                return query;
            };
            for (const key of ['getDoc','getDocFromServer']) if (original[key]) published[key]=async ref=>{
                if (ref.path==='clubs/'+club) state.coverage.push(key);
                return original[key](ref);
            };
            for (const key of ['getDocs','getDocsFromServer']) if (original[key]) published[key]=async query=>{
                const captured=observable.get(query);
                const fields=captured?.clauses.filter(c=>c?.key==='where').map(c=>c.args[0]);
                const source=fields?.includes('examPeriod')?'canonical':fields?.includes('examTitle')?'title'
                    : fields?.includes('type') && fields.includes('txMonth')?'legacy':null;
                if (captured?.path!=='clubs/'+club+'/transactions' || !source) return original[key](query);
                const order=captured.clauses.filter(c=>c?.key==='orderBy').map(c=>[c.args[0],c.args[1]||'asc']);
                const event={source,key,order,documents:0};
                state.queries.push(event);
                state.peak=Math.max(state.peak,++state.inProgress);
                try {
                    if (state.offline) throw Object.assign(Error('demo offline'),{code:'unavailable'});
                    // The emulator does not enforce composite indexes. Make the checked-in
                    // index constraint explicit before sending a matching query to the SDK.
                    if (source==='legacy' && JSON.stringify(order)!==JSON.stringify(expectedOrder)) {
                        event.failure='configured-index-mismatch';
                        throw Object.assign(Error('composite index does not match query direction'),{code:'failed-precondition'});
                    }
                    const result=await original[key](query);
                    event.documents=result.size;
                    event.serverConfirmed=!result.metadata.fromCache && !result.metadata.hasPendingWrites;
                    return result;
                } finally {
                    state.inProgress--;
                }
            };
            for (const key of ['setDoc','addDoc','updateDoc','deleteDoc','writeBatch','runTransaction']) {
                published[key]=()=>{state.writes++;throw Error('unexpected application write');};
            }
            published.onSnapshot=()=>{state.listeners++;throw Error('unexpected report listener');};
            const actor={uid};
            Object.assign(window.__store,{db,clubId:club,currentClubId:club,auth:{currentUser:actor},currentUser:actor,userRole:'admin',
                profiles,clubConfig:{branchCount:2},selectedMonth:'2026-12',transactions:[],allTransactions:[],
                _globalSearchTerm:'',tabHtmlCache:{}});
            Object.assign(window,{currentClubId:club,currentUser:actor,userRole:'admin',
                __verifiedAuthContextState:{uid,clubId:club,role:'admin',ready:true,generation:1,authGeneration:1,sessionEpoch:1}});
            window.RoleReadBoundary.setContext({role:'admin',clubId:club,coachBranch:''});
            document.getElementById('loginOverlay').style.display='none';
            const main=document.getElementById('mainApp');
            main.classList.remove('hidden');
            if (getComputedStyle(main).display==='none') main.style.display='block';
            document.getElementById('filterMonth').value='2026-12';
            return boot;
        },{projectId,port,club,uid,profiles,expectedOrder,webOrigin});
        if (mobile) {
            await page.locator('#mobileNavMore').tap();
            await page.locator('#mobileMoreExam').tap();
        } else await page.locator('#btn_exam').click();
        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='PARTIAL'
            && window.__store?._lastExamRenderReason==='exam-quarter-evidence',null,{timeout:15000});
        const current=()=>page.evaluate(()=>{
            const text=id=>document.getElementById(id).textContent.trim();
            const view=window.FinanceService.getExamQuarterView();
            const info=window.__quarterQA;
            const name=document.querySelector('#examList [data-exam-profile-id="stable-old-key"] button.name-link');
            return {period:view.period,state:view.state,complete:view.verifiedComplete,canCollect:view.canCollect,
                amounts:['sum_exam_tab','sum_exam_expense_tab','sum_exam_profit_tab','exam_registered_count_tab'].map(text),
                evidence:text('examQuarterEvidenceStatus'),
                roster:[...document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id]')].map(row=>[row.dataset.examReceiptId,row.lastElementChild.textContent]).sort(),
                expenses:[...document.querySelectorAll('#examExpenseList [data-exam-expense-id]')].map(row=>row.dataset.examExpenseId),
                states:Object.fromEntries([...document.querySelectorAll('#examList [data-exam-profile-id]')].map(row=>[row.dataset.examProfileId,row.dataset.examPaymentState])),
                nameVisible:!!name?.getClientRects().length,
                summaryBeforeRoster:!!(document.getElementById('examQuarterPaidRoster').compareDocumentPosition(document.getElementById('examList')) & Node.DOCUMENT_POSITION_FOLLOWING),
                queries:info.queries, coverage:info.coverage,peak:info.peak,writes:info.writes,listeners:info.listeners,
            };
        });
        const initial=await current();
        assert.equal(initial.period,period);
        assert.equal(initial.complete,false);
        assert.equal(initial.canCollect,false);
        assert.equal(initial.writes+initial.listeners,0);
        assert.deepEqual(failures,[]);
        if (mode==='baseline') {
            assert.deepEqual(bootstrap,{getDocsFromServer:false,getDocFromServer:false});
            assert.deepEqual(initial.amounts,['—','—','—','Chưa đủ dữ liệu']);
            assert.deepEqual(initial.roster,[]);
            assert(Object.values(initial.states).every(value=>value==='UNKNOWN'));
            assert(initial.queries.some(row=>row.failure==='configured-index-mismatch'));
            assert.equal(initial.nameVisible,!mobile);
            assert.equal(initial.summaryBeforeRoster,false);
        } else {
            assert.deepEqual(bootstrap,{getDocsFromServer:true,getDocFromServer:true});
            assert.deepEqual(initial.amounts,['1.100.000 ₫','180.000 ₫','920.000 ₫','3 người']);
            assert.match(initial.evidence,/đã xác minh/i);
            assert.deepEqual(initial.expenses,['dec-expense']);
            assert.deepEqual(initial.roster,[
                ['component-only','Đã nộp'],['mixed-cross-accounting-month','Đã nộp'],['name-only','Cần xác minh nghĩa vụ'],['oct-quick','Đã nộp'],
            ]);
            assert.deepEqual(initial.states,{'cancel-only':'UNKNOWN','component-only':'PAID','no-payment':'UNKNOWN',quick:'PAID','stable-old-key':'PAID'});
            assert(initial.nameVisible && initial.summaryBeforeRoster);
            assert.deepEqual(initial.queries.map(q=>[q.source,q.key,q.serverConfirmed]),[
                ['canonical','getDocsFromServer',true],['title','getDocsFromServer',true],['legacy','getDocsFromServer',true],
            ]);
            assert.deepEqual(initial.coverage,['getDocFromServer']);
            assert.equal(initial.peak,1);
            // Search and changing the belt consumes the loaded quarter projection only.
            await page.locator('#searchInput').evaluate(input=>{
                input.value='doi ten';
                input.dispatchEvent(new Event('input',{bubbles:true}));
            });
            await page.waitForFunction(()=>document.querySelectorAll('#examList tr[data-exam-profile-id]').length===1);
            await page.locator('#exam_filter_belt').selectOption(yellow);
            assert.equal((await current()).queries.length,3);
            // Repeated refreshes share the same quarter load; offline shows retained receipts as prior evidence.
            await page.evaluate(async()=>{
                const requests=Array.from({length:3},()=>window.FinanceService.loadExamQuarterEvidence({refresh:true}));
                await Promise.all(requests);
            });
            assert.equal((await current()).queries.length,6);
            await page.evaluate(()=>{
                window.__quarterQA.offline=true;
                window.requestExamQuarterRefresh('qa-offline',{refresh:true});
            });
            await page.waitForFunction(()=>/lần xác minh trước/i.test(document.getElementById('examQuarterEvidenceStatus').textContent));
            const offline=await current();
            assert.deepEqual(offline.roster,initial.roster);
            assert.deepEqual(offline.amounts,['—','—','—','Chưa đủ dữ liệu']);
            assert.equal(offline.writes+offline.listeners,0);
        }
        proof.viewports.push({width,bootstrap,...initial});
        await context.close();
    }
    proof.status='PASS';
    fs.writeFileSync(out,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify({status:'PASS',mode,clientSdk:proof.clientSdk,viewports:proof.viewports.map(view=>view.width)}));
} finally {
    await browser?.close();
    if(server) await new Promise(resolve=>server.close(resolve));
    await env.cleanup();
}

