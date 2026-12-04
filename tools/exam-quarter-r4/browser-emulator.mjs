// Run with the project-owned Chromium and demo Firestore Emulator on loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, browserExecutable } from '../test-runtime.mjs';
import { examParticipantIdentityPin } from '../exam-participant-identity-r14/pin.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';

const [sdkRoot = process.cwd(), output] = process.argv.slice(2);
assert(output, 'Pass the SDK installation directory and a JSON output path.');
assert(path.isAbsolute(sdkRoot), 'Pass an absolute SDK installation directory.');
const require = createRequire(path.join(sdkRoot, 'package.json'));
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const root = process.cwd();
const canonicalIdentity = runtimeHash(root) === examParticipantIdentityPin.runtimeSHA256;
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '').split(':');
const projectId = process.env.GCLOUD_PROJECT;
assert.equal(host, '127.0.0.1');
assert.equal(projectId, 'demo-a9r18-exam-quarter-r4');
const testedRules = fs.readFileSync('firestore.rules','utf8');
const automaticQuarter = testedRules.includes("'automatic-quarter-v1'");
const env = await initializeTestEnvironment({ projectId, firestore: { host, port: +port, rules: testedRules } });
const clients = Object.fromEntries(['admin-a','admin-b','viewer-a','operator'].map(uid => [uid,
    env.authenticatedContext(uid, uid === 'operator' ? { role: 'super_admin' } : {}).firestore()]));
const club='exam-club-a', other='exam-club-b', large='exam-club-large';
const yellow='Đai vàng - Cấp 7', red='Đai đỏ - Cấp 4', green='Đai xanh lá - Cấp 6';
const profiles = {
    'admin-found':{displayName:'Trần Văn An',memberId:'VS0123',phone:'0901234567',belt:yellow,status:'active',branch:'CS1'},
    'profile-red':{displayName:'Đỗ Bình',memberId:'VS0456',phone:'0909876543',belt:red,status:'active',branch:'CS2'},
    'twin-a':{displayName:'Nguyễn Minh',memberId:'VS1111',belt:yellow,status:'active',branch:'CS1'},
    'twin-b':{displayName:'Nguyễn Minh',memberId:'VS2222',belt:red,status:'active',branch:'CS2'},
    'new-belt':{displayName:'Võ Sinh Đổi Đai',memberId:'VS0222',belt:green,upgradedAt:'2026-11',upgradedFrom:yellow,status:'active',branch:'CS2'},
    quitter:{displayName:'Võ Sinh Đã Nghỉ',memberId:'VS9999',belt:red,status:'quit',branch:'CS1'},
    escaped:{displayName:'An <tục>',memberId:'VS3333',belt:yellow,status:'active',branch:'CS1'},
};
const baseReceipt = { type:'Lệ phí thi', amount:250000, branch:'CS1', date:'2026-11-22', txMonth:'2026-11',
    timestamp:1_795_363_200_000, examTitle:'Thi Quý 4/2026', examPeriod:'2026-Q4',
    currentBeltAtPayment: yellow, examTargetBelt: green };
const rows = {
    october:{...baseReceipt,profileId:'admin-found',studentName:'Trần Văn An',date:'2026-10-20',txMonth:'2026-10',id:'not-the-document-id'},
    november:{...baseReceipt,profileId:'profile-red',studentName:'Đỗ Bình',currentBeltAtPayment:red,examTargetBelt:'Đai đỏ 1 vạch - Cấp 3',branch:'CS2'},
    'different-accounting-period':{...baseReceipt,profileId:'twin-b',studentName:'Nguyễn Minh',type:'Học phí + Lệ phí thi',
        amount:950000,examAmount:250000,txMonth:'2026-09',date:'2027-01-05',accountingMonths:['2026-09','2027-01'],
        components:[{kind:'exam',amount:250000},{kind:'tuition',amount:700000}]},
    'after-promotion':{...baseReceipt,profileId:'new-belt',studentName:'Võ Sinh Đổi Đai'},
    'quit-after-payment':{...baseReceipt,profileId:'quitter',studentName:'Võ Sinh Đã Nghỉ'},
    'sealed-legacy':{...baseReceipt,profileId:'orphan',studentName:'Võ Sinh Lịch Sử',examTitle:'Sự kiện lịch sử đã xác minh'},
    expense:{...baseReceipt,type:'Chi phí kỳ thi',amount:200000,description:'Chi phí sân thi',branch:'Chung'},
    'canceled-doc':{...baseReceipt,profileId:'canceled',examPaidCancelled:true},
    january:{...baseReceipt,profileId:'twin-a',studentName:'Nguyễn Minh',examPeriod:'2027-Q1',examTitle:'Thi Quý 1/2027',txMonth:'2027-01',date:'2027-01-15'},
};
const partial = { ...baseReceipt, profileId:'ambiguous', studentName:'Cần đối soát', examTitle:'Thi Quý V/2026' };
const fixture = { browser:[], native:[], resources:[] };
const doc = (uid,...parts) => sdk.doc(clients[uid],...parts);
const collection = (uid,...parts) => sdk.collection(clients[uid],...parts);
const denied = async (label, operation) => {
    await assert.rejects(operation, { code:'permission-denied' }, label);
    fixture.native.push({ label, status:'PASS' });
};
function nativeContext(nextClub = club, month='2026-12', epoch=1, uid='admin-a') {
    const role = uid === 'viewer-a' ? 'viewer' : 'admin';
    const state = { clubId:nextClub, uid, role, generation:epoch, authGeneration:epoch, sessionEpoch:epoch, ready:true };
    const db = clients[uid], currentUser = { uid };
    globalThis.document = { getElementById: () => ({ value:month }) };
    globalThis.window = { userRole:role, __verifiedAuthContextState:state, _fb_init:sdk,
        __store:{ clubId:nextClub, db, auth:{ currentUser }, currentUser, profiles, transactions:[], allTransactions:[] } };
    const store = window.__store;
    return { store, state };
}
let browser, server;
try {
    await env.withSecurityRulesDisabled(async admin => {
        const db = admin.firestore();
        const batch = sdk.writeBatch(db);
        for (const [uid, cid, role] of [['admin-a',club,'admin'],['admin-b',other,'admin'],['viewer-a',club,'viewer']]) {
            batch.set(sdk.doc(db,'users',uid), { clubId:cid, role, status:'active' });
        }
        batch.set(sdk.doc(db,'clubs',club), { clubName:'CLB A', active:true });
        batch.set(sdk.doc(db,'clubs',other), { clubName:'CLB B', active:true });
        batch.set(sdk.doc(db,'clubs',large), { clubName:'CLB lớn', active:true });
        for (const [id, row] of Object.entries(rows)) {
            batch.set(sdk.doc(db,'clubs',club,'transactions',id),row);
        }
        batch.set(sdk.doc(db,'clubs',other,'transactions','other-positive'), {...baseReceipt,profileId:'other-only',studentName:'CLB B'});
        if (canonicalIdentity) batch.set(sdk.doc(db,'clubs',other,'profiles','other-only'), { displayName:'Thành viên CLB B', belt:yellow, status:'active' });
        batch.set(sdk.doc(db,'clubs',other,'transactions','ambiguous'),partial);
        await batch.commit();
        for (let start=0; start<2401; start+=300) {
            const seed = sdk.writeBatch(db);
            for (let i=start; i<Math.min(start+300,2401); i++) {
                seed.set(sdk.doc(db,'clubs',large,'transactions','large-'+String(i).padStart(4,'0')), {
                    ...baseReceipt, type:'Chi phí kỳ thi', amount:100, profileId:'',
                });
            }
            await seed.commit();
        }
    });
    await denied('tenant admin cannot seal quarter', sdk.updateDoc(doc('admin-a','clubs',club), {
        examQuarterSealV1:{phase:'sealed-read-only',revision:'unauthorized',periods:{}},
    }));
    await denied('tenant cannot read other club', sdk.getDocFromServer(doc('admin-a','clubs',other,'transactions','other-positive')));
    await denied('viewer cannot create a payment', sdk.setDoc(doc('viewer-a','clubs',club,'transactions','bad'),baseReceipt));
    await sdk.setDoc(doc('admin-b','clubs',other,'transactions','ordinary-payment'),{type:'Học phí',amount:100000});
    await sdk.updateDoc(doc('operator','clubs',club),{ examQuarterSealV1:{phase:'normalizing',revision:'normalize-1'} });
    await denied('ordinary writer fenced during normalization', sdk.setDoc(doc('admin-a','clubs',club,'transactions','legacy-write'),baseReceipt));
    await denied('operator cannot change financial amounts during normalization', sdk.updateDoc(doc('operator','clubs',club,'transactions','november'),{amount:1}));
    const normalization = sdk.updateDoc(doc('operator','clubs',club,'transactions','november'),{examPeriod:'2026-Q4'});
    if (automaticQuarter) await denied('tenant preparation replaces the old SuperAdmin receipt writer', normalization);
    else await normalization;
    const seal={ phase:'sealed-read-only',revision:'inventory-reviewed-2',
        periods:{'2026-Q4':{documents:8,unresolved:0},'2027-Q1':{documents:1,unresolved:0}} };
    await sdk.updateDoc(doc('operator','clubs',club),{ examQuarterSealV1:seal });
    await denied('receipt cannot move after read-only seal', sdk.updateDoc(doc('operator','clubs',club,'transactions','november'),{examPeriod:'2027-Q1'}));
    await denied('paid receipt cannot be deleted under the seal', sdk.deleteDoc(doc('admin-a','clubs',club,'transactions','november')));
    assert.equal((await sdk.getDocFromServer(doc('admin-a','clubs',club,'transactions','october'))).data().amount,250000);
    await sdk.updateDoc(doc('operator','clubs',large),{examQuarterSealV1:{phase:'sealed-read-only',revision:'many-1',
        periods:{'2026-Q4':{documents:2401,unresolved:0}}}});

    const { FinanceService } = await import(pathToFileURL(path.join(root,'js/services/finance.service.js')));
    const principal = nativeContext();
    const exact = await FinanceService.loadExamQuarterEvidence();
    assert.equal(exact.state,'COMPLETE');
    assert.equal(exact.ledger.count,6);
    assert.equal(exact.ledger.revenue,1500000);
    assert.equal(exact.ledger.expenseTotal,200000);
    assert.equal(exact.ledger.profit,1300000);
    assert.equal(exact.ledger.byProfile['admin-found'].id,'october');
    assert.equal(exact.ledger.byProfile['twin-b'].id,'different-accounting-period');
    assert.equal(exact.ledger.byProfile.quitter.id,'quit-after-payment');
    assert.equal(exact.ledger.byProfile.orphan.source,'SEALED_PERIOD');
    assert.equal(principal.store.transactions.length,0);
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName:'twin-a', month:'2026-12' })).status,'UNKNOWN');
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName:'profile-red' })).status,'PAID');
    await assert.rejects(FinanceService.commitAtomicWritePlan({transactions:[{data:baseReceipt}]}),{code:'EXAM_QUARTER_WRITE_PENDING_ACTIVATION'});
    fixture.native.push({ label:'verified complete normalized evidence; no negative payment authority',count:exact.ledger.count,
        expense: exact.ledger.expenseTotal, scopeReads:exact.coverageReads, queries:exact.queries, status:'PASS' });
    nativeContext(club,'2026-10');
    assert.equal(await FinanceService.loadExamQuarterEvidence(), exact);
    nativeContext(club,'2027-01');
    assert.equal((await FinanceService.loadExamQuarterEvidence()).ledger.count,1);
    nativeContext(other,'2026-12',2,'admin-b');
    const incomplete = await FinanceService.loadExamQuarterEvidence();
    assert.equal(incomplete.state,'PARTIAL');
    if (canonicalIdentity) {
        assert.equal(incomplete.ledger.count,0);
        assert.equal(incomplete.ledger.revenue,250000);
        assert.equal(incomplete.ledger.issues.length,2);
        const verifiedProfile = await sdk.getDocFromServer(doc('admin-b','clubs',other,'profiles','other-only'));
        assert(verifiedProfile.exists());
        window.__store.profiles = { [verifiedProfile.id]: verifiedProfile.data() };
        FinanceService.refreshExamQuarterProfileProjection();
        const restored = FinanceService.getExamQuarterView();
        assert.equal(restored.state,'PARTIAL');
        assert.equal(restored.ledger.count,1);
        assert.equal(restored.ledger.byProfile['other-only'].id,'other-positive');
        assert.equal(restored.ledger.issues.length,1);
    } else {
        assert.equal(incomplete.ledger.count,1);
        assert.equal(incomplete.ledger.byProfile['other-only'].id,'other-positive');
        assert.equal(incomplete.ledger.issues.length,1);
    }
    assert(!incomplete.ledger.byProfile['profile-red']);
    fixture.native.push({ label:'partial relevance and tenant isolation', positives:incomplete.ledger.count,status:'PASS' });
    nativeContext(large,'2026-12',3,'operator');
    window.userRole='super_admin';window.__verifiedAuthContextState.role='super_admin';
    const capped = await FinanceService.loadExamQuarterEvidence();
    assert.equal(capped.state,'PARTIAL');
    assert.equal(capped.queries[0].documents,2400);
    assert.equal(capped.queries[0].pages,12);
    assert.equal(capped.queryComplete,false);
    fixture.native.push({ label:'cursor multiple pages and hard cap',results:capped.queries[0],status:'PASS' });

    const html = fs.readFileSync('index.html','utf8');
    server = http.createServer((request,response)=>{
        const parsed = new URL(request.url,'http://127.0.0.1');
        const file = parsed.pathname==='/' ? 'index.html' : parsed.pathname.replace(/^\//,'');
        const resolved = path.resolve(root,file);
        if (!resolved.startsWith(root+path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
            response.writeHead(404).end(); return;
        }
        const type = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png' }[path.extname(file)];
        response.writeHead(200,{'content-type':type||'application/octet-stream',
            'content-security-policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:"});
        response.end(file==='index.html'?html:fs.readFileSync(resolved));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    browser = await loadPlaywright().chromium.launch({executablePath:browserExecutable(),headless:true,
        args:['--no-sandbox','--disable-background-networking','--disable-gpu']});
    for (const width of [320,390,430,1280]) {
        const context=await browser.newContext({viewport:{width,height:900}, isMobile:width<500, hasTouch:width<500, serviceWorkers:'block'});
        const page=await context.newPage();
        const events=[];
        const sent=new Map();
        const barrier=(() => { let arrive, depart;return { arrived:new Promise(resolve=>arrive=resolve),
            depart:new Promise(resolve=>depart=resolve),arrive,release:depart }; })();
        let armed=false;
        await page.exposeFunction('examFixtureGet', async({uid,mode,ref,opts})=>{
            const db=clients[uid];
            assert(db && ref?.path?.[0]==='clubs' && [club,other].includes(ref.path[1]));
            const composite = op => op==='and' || op==='or';
            const flatten = constraints => constraints?.flatMap(([op,args])=>composite(op)?flatten(args):[[op,args]]) || [];
            const quarterQuery=flatten(ref.constraints).some(([op,args])=>op==='where' &&
                (['examPeriod','examTitle'].includes(args[0]) || (args[0]==='type' && args[1]==='in')));
            if (mode==='doc') {
                events.push({club:ref.path[1],type:'coverage'});
                const result=await sdk.getDocFromServer(sdk.doc(db,...ref.path));
                return {id:result.id, exists:result.exists(), data:result.data()||null, confirmed:true};
            }
            if (!quarterQuery) return {rows:[],confirmed:true};
            const event={club:ref.path[1],type:'quarter', constraints:ref.constraints};
            events.push(event);
            if (opts.offline) throw Error('Fixture offline');
            if (armed && ref.path[1]===club) {
                armed=false;barrier.arrive();await barrier.depart;
            }
            const build=([op,a])=>op==='startAfter'
                ? sdk.startAfter(sent.get(uid+'|'+ref.path.join('/')+'|'+a[0].id))
                : sdk[op](...(composite(op)?a.map(build):a));
            const args=ref.constraints.map(build);
            const result=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,...ref.path),...args));
            for (const x of result.docs) sent.set(uid+'|'+ref.path.join('/')+'|'+x.id,x);
            event.documents=result.size;
            return {rows:result.docs.map(x=>({id:x.id,data:x.data()})),confirmed:true};
        });
        await context.addInitScript(() => {
            const auth={currentUser:null};
            const metrics=window.__examR4Browser={writes:0,listeners:0,offline:false,exports:[]};
            const make=(_db,...p)=>({path:p});
            const empty={empty:true,size:0,docs:[],forEach(){},metadata:{fromCache:false,hasPendingWrites:false}};
            const wrap=(value)=>({id:value.id,exists:()=>value.exists!==false,data:()=>value.data,metadata:empty.metadata});
            const network=(mode,ref)=>window.examFixtureGet({mode,ref,uid:window.__store?.currentUser?.uid,opts:{offline:metrics.offline}});
            const pages=async ref=>{
                if (ref?.path?.[0]!=='clubs' || ref.path[2]!=='transactions' || !window.__store?.currentUser) return empty;
                const out=await network('query',ref);
                const docs=out.rows.map(wrap);
                return {...empty,docs,size:docs.length,empty:!docs.length,forEach:cb=>docs.forEach(cb)};
            };
            const write=()=>{ metrics.writes++;throw Error('Unexpected browser write'); };
            window._fb_init={
                initializeApp:()=>({}),getFirestore:()=>({synthetic:true}),getAuth:()=>auth,onAuthStateChanged:()=>()=>{},
                collection:make,doc:make,query:(ref,...constraints)=>({...ref,constraints}),
                where:(...x)=>['where',x],orderBy:(...x)=>['orderBy',x],limit:(...x)=>['limit',x],
                and:(...x)=>['and',x],or:(...x)=>['or',x],
                startAfter:(...x)=>['startAfter',x.map(y=>({id:y.id}))],
                getDoc:async ref=>ref?.path?.length===2 && ref.path[0]==='clubs' && window.__store?.currentUser
                    ? wrap(await network('doc',ref)) : wrap({exists:false,data:{}}),
                getDocs:pages,getDocsFromServer:pages,onSnapshot(){metrics.listeners++;return()=>{};},
                setDoc:write,addDoc:write,updateDoc:write,deleteDoc:write,writeBatch:write,runTransaction:write,
                arrayUnion:(...a)=>a,Timestamp:{now:()=>0},serverTimestamp:()=>0,
            };
        });
        await page.goto(origin+'/',{waitUntil:'load'});
        await page.waitForFunction(()=>window.__appLoaded && typeof window.requestExamQuarterRefresh==='function'
            && typeof window.switchTab==='function' && !!window.FinanceService?.getExamQuarterView,{},{timeout:20000});
        const setup = async (cid,uid,epoch,items,cache=true) => page.evaluate(({cid,uid,epoch,items,cache})=>{
            const db={fixture:true},actor={uid};
            Object.assign(window.__store,{db,clubId:cid,currentClubId:cid,auth:{currentUser:actor},currentUser:actor,userRole:'admin',
                profiles:items,clubConfig:{ branchCount:2 },selectedMonth:'2026-12',transactions:[],allTransactions:[],
                _globalSearchTerm:'',tabHtmlCache:cache?{ examExpenseList:'' }:{}});
            Object.assign(window,{currentClubId:cid,currentUser:actor,userRole:'admin',
                __verifiedAuthContextState:{uid,clubId:cid,role:'admin',ready:true,generation:epoch,authGeneration:epoch,sessionEpoch:epoch}});
            window.RoleReadBoundary.setContext({role:'admin',clubId:cid,coachBranch:''});
            document.getElementById('filterMonth').value='2026-12';
            document.getElementById('exam_filter_belt').value='Đai vàng - Cấp 7';
            window.ensureProfilesForTab=()=>{}; // test supplies the verified, canonical profile snapshot
        },{cid,uid,epoch,items,cache});
        await setup(club,'admin-a',1,profiles,width!==320);
        await page.evaluate(()=>window.switchTab('exam'));
        await page.waitForFunction(()=>document.getElementById('examQuarterPaidRoster')?.querySelector('[data-exam-receipt-id="november"]'),{},{timeout:10000});
        const paidIds=await page.locator('#examQuarterPaidRoster [data-exam-receipt-id]').evaluateAll(rows=>rows.map(row=>row.dataset.examReceiptId).sort());
        assert.deepEqual(paidIds,['after-promotion','different-accounting-period','november','october','quit-after-payment','sealed-legacy']);
        assert.equal(await page.locator('#exam_registered_count_tab').textContent(),'6 người');
        assert.equal(await page.locator('#sum_exam_tab').textContent(),'1.500.000 ₫');
        assert.equal(await page.locator('#sum_exam_expense_tab').textContent(),'200.000 ₫');
        assert.equal(await page.locator('#sum_exam_profit_tab').textContent(),'1.300.000 ₫');
        assert.equal(await page.locator('#examExpenseList [data-exam-expense-id="expense"]').count(),1);
        await page.evaluate(()=>window.selectPaidStudents());
        const autoSelected=await page.locator('#examList .exam-check:checked').evaluateAll(rows=>rows.map(row=>row.value));
        assert.deepEqual(autoSelected,['admin-found']);
        const canceled=await page.evaluate(()=>window.cancelExamPayment('october','admin-found'));
        assert.equal(canceled,false);
        assert.equal(await page.evaluate(()=>window.__examR4Browser.writes),0);
        const count=()=>events.filter(e=>e.type==='quarter').length;
        const initial=count();
        const snapshot=()=>page.evaluate(()=>Array.from(document.querySelectorAll('#examList tr[data-exam-profile-id]'),
            row=>({id:row.dataset.examProfileId,state:row.dataset.examPaymentState,disabled:row.querySelector('.exam-check').disabled})));
        const search=async(phrase,expected)=>{
            await page.locator('#searchInput').evaluate((input,value)=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));},phrase);
            await page.waitForFunction(ids=>JSON.stringify(Array.from(document.querySelectorAll('#examList tr[data-exam-profile-id]'),n=>n.dataset.examProfileId))===JSON.stringify(ids),expected,{timeout:5000});
        };
        await search('', ['admin-found','escaped','twin-a']);
        await search('Trần Văn An',['admin-found']);
        await search('Đỗ Bình',['profile-red']);
        assert.deepEqual(await snapshot(),[{id:'profile-red',state:'PAID',disabled:true}]);
        await search('do   binh',['profile-red']);
        await search('0909876543',['profile-red']);
        await search('vs0456',['profile-red']);
        await search('Nguyễn Minh',['twin-a','twin-b']);
        await page.evaluate(()=>window.toggleAllExam({checked:true}));
        assert.deepEqual(await page.locator('#examList .exam-check:checked').evaluateAll(a=>a.map(x=>x.value)),['twin-a']);
        await page.evaluate(async()=>{
            const wrong=document.querySelector('#examList [data-exam-profile-id="twin-b"] input');
            wrong.disabled=false;wrong.checked=true;
            await window.processBatchUpgrade();
        });
        assert.equal(await page.evaluate(()=>window.__examR4Browser.writes),0);
        await search('đã nghỉ',[]);
        await search('không có kết quả',[]);
        await search('An <tục>',['escaped']);
        assert.equal(await page.locator('#examList tục').count(),0);
        await search('Đỗ Bình',['profile-red']);
        await page.locator('#exam_filter_belt').evaluate((select,belt)=>{select.value=belt;select.dispatchEvent(new Event('change',{bubbles:true}));},red);
        await search('Đỗ Bình',['profile-red']);
        assert.equal((await snapshot())[0].disabled,false);
        await search('', ['profile-red','twin-b']);
        assert.equal(count(),initial,'search and belt selection cannot query the server');
        const selectMonth = async value => page.locator('#filterMonth').evaluate((input,m)=>{
            input.value=m;input.dispatchEvent(new Event('change',{bubbles:true}));
        }, value);
        await selectMonth('2026-10');
        await selectMonth('2026-11');
        assert.equal(count(),initial,'same quarter reuses verified evidence');
        await page.evaluate(()=>{window.switchTab('expense');window.switchTab('exam');});
        assert.equal(count(),initial,'fresh tab reentry reuses verified evidence');
        await selectMonth('2027-01');
        await page.waitForFunction(()=>document.getElementById('examQuarterPaidRoster')?.querySelector('[data-exam-receipt-id="january"]'),{},{timeout:10000});
        assert.equal(await page.locator('#examQuarterPaidRoster [data-exam-receipt-id="november"]').count(),0);
        await selectMonth('2026-12');
        await page.waitForFunction(()=>document.getElementById('examQuarterPaidRoster')?.querySelector('[data-exam-receipt-id="november"]'),{},{timeout:10000});
        if(width===390) {
            const exportReadStart=count();
            const written = await page.evaluate(async()=>{
                window.__examR4Browser.workbooks=[];
                window.XLSX = {
                    utils:{
                        aoa_to_sheet: rows => ({rows}),
                        book_new: () => ({sheets:[]}),
                        book_append_sheet: (book,sheet,name) => book.sheets.push({sheet,name}),
                    },
                    writeFile: (book,name) => window.__examR4Browser.workbooks.push({book,name}),
                };
                window.ensureXlsxReady=async()=>true;
                await window.exportExamPaidList();
                const {name,book}=window.__examR4Browser.workbooks.at(-1) || {};
                return {name, sheets:book?.sheets.map(({name,sheet})=>({name, rows:sheet.rows.map(row=>row.map(cell=>cell.v))})),
                    preview:window.__store._lastExamExportSortedPreview?.map(({txId,profile})=>({txId,displayName:profile.displayName,belt:profile.belt}))};
            });
            assert.equal(written.name,'DS_DangKyThi_2026-Q4.xlsx',JSON.stringify(written));
            assert.equal(written.sheets[0].name,'DS_ToanBo');
            assert.equal(written.sheets[0].rows.filter(row=>Number.isSafeInteger(row[0])).length,6);
            assert.match(written.sheets[0].rows[2][0],/Đã nộp phí: 6/);
            assert(written.sheets[0].rows.some(row=>row[1]==='Võ Sinh Đã Nghỉ'));
            assert(written.sheets[0].rows.some(row=>row[1]==='Võ Sinh Lịch Sử'));
            assert(written.preview.some(row=>row.txId==='different-accounting-period'));
            assert(written.sheets.some(({name})=>name.startsWith('CS2_')));
            fixture.export={queryInvocations:count()-exportReadStart,status:'PASS', mode:'real export facade and workbook, captured serialization provider',
                file:written.name, sheets:written.sheets.map(sheet=>sheet.name), rows:6};
            await page.evaluate(()=>{window.__examR4Browser.offline=true;window.requestExamQuarterRefresh('fixture-offline',{refresh:true});});
            await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='PARTIAL');
            assert.equal(await page.locator('#examQuarterPaidRoster [data-exam-receipt-id="november"]').count(),1);
            assert.equal(await page.locator('#sum_exam_tab').textContent(),'—');
            await page.evaluate(async()=>window.exportExamPaidList());
            assert.equal(await page.evaluate(()=>window.__examR4Browser.workbooks.length),1);
            fixture.export.partialExportDenied=true;
            await page.evaluate(()=>window.__examR4Browser.offline=false);
            armed=true;
            await page.evaluate(()=>window.requestExamQuarterRefresh('fixture-before-tenant-change',{refresh:true}));
            await barrier.arrived;
            await search('Đỗ Bình',['profile-red']); // searching while new evidence is held
            await setup(other,'admin-b',2,{ 'other-only':{displayName:'Thành viên CLB B',belt:yellow,status:'active'} });
            await page.evaluate(()=>window.dispatchEvent(new Event('app:context-ready')));
            await page.waitForFunction(()=>document.getElementById('examQuarterPaidRoster')?.querySelector('[data-exam-receipt-id="other-positive"]'),{},{timeout:10000});
            barrier.release();
            await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.state==='PARTIAL');
            assert.equal(await page.locator('#examQuarterPaidRoster [data-exam-receipt-id="november"]').count(),0);
            assert.equal(await page.locator('#sum_exam_tab').textContent(),'250.000 ₫');
            assert.equal(await page.locator('#sum_exam_expense_tab').textContent(),'—');
        }
        fixture.browser.push({status:'PASS',width,source:'exact HTML + application entry points, SDK backed by loopback Emulator',
            paidIds,autoSelected,cancellationHeld:true,summary:{count:6,revenue:1500000,expense:200000,profit:1300000},
            firstQuarterQueries:initial,searchQueries:0,beltQueries:0,sameQuarterAdditionalQueries:0,paths:events});
        await context.close();
    }
    fs.writeFileSync(output,JSON.stringify({status:'PASS',...fixture},null,2)+'\n');
    console.log(JSON.stringify({status:'PASS',native:fixture.native.length,viewports:fixture.browser.map(x=>x.width)}));
} finally {
    await browser?.close();
    if(server) await new Promise(r=>server.close(r));
    await env.cleanup();
}
