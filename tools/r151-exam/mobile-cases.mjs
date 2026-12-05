const variant=process.env.R15_VARIANT;
const mode=process.env.R151_BROWSER;
const count=mode==='late'?2:Number(process.env.R151_PROFILES||(mode==='coverage'?1500:100));
const baseline=variant==='baseline';
const revision='demo-r151-certified';
const belt='Đai vàng - Cấp 7';
const fee=250000;
const bookingMonth=mode==='late'?'2026-12':'2026-10';
const lastId=String(count-1).padStart(4,'0');
const devices=[];
const idFor=i=>i===0?'quick':i===1?'race':'scale-'+String(i).padStart(4,'0');
const profileFor=i=>({profileId:idFor(i),displayName:i<2?'Demo Tên Trùng':i===count-1?'Nguyễn Ánh Dương':'Demo '+i,
    status:'active',branch:'CS1',belt:i===count-1&&count>2?'Đai đỏ - Cấp 4':belt,
    joinDate:'2026-10-01',tuitionFee:100000,paidUntil:'2026-12',paidMonths:['2026-10','2026-11','2026-12']});
const certificate=(period,rev)=>({schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
    phase:'ACTIVE',period,revision:rev,historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{}});
Object.assign(proof,{variant,mode,runtimeSHA256:process.env.R15_RUNTIME_SHA,profileCount:count,receiptCount:count,bookingMonth,measurements:[]});
proof.transport=process.env.R151_LONG_POLL==='1'?'forced-long-polling':'default-webchannel';
proof.clock=process.env.R151_REAL_CLOCK==='1'?'real':'fixed';
proof.bootstrapRetries=[];

async function enterFixture(origin,user,width) {
    const previous=new Set(browser.contexts());
    try {
        return await enter(origin,user,width);
    } catch (error) {
        if (!/Profiles boot did not settle|Local sign-in failed/u.test(error.message)) throw error;
        proof.bootstrapRetries.push({width,attempt:1,error:error.message.split(' {')[0]});
        for (const ctx of browser.contexts()) if (!previous.has(ctx)) await ctx.close();
        // The review measures a quarter read after the existing auth and Profiles bootstrap.
        // Starting another browser session cannot turn a failed quarter read into a passing sample.
        return enter(origin,user,width);
    }
}

async function seed(user) {
    await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore();
        const root=sdk.doc(db,'clubs',club);
        const batch=sdk.writeBatch(db);
        batch.set(sdk.doc(db,'users',user.uid),{role:'admin',clubId:club,status:'active',branch:'CS1'});
        batch.set(root,{clubName:'CLB Demo R15.1',expiryDate:'2030-12-31',accountStatus:'active',examEnabled:true,examCancellationR15:'test-only'});
        batch.set(sdk.doc(root,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(root,'settings','general'),{examFee:fee});
        batch.set(sdk.doc(root,'examObligations',period),certificate(period,revision));
        batch.set(sdk.doc(root,'examObligations','2027-Q1'),certificate('2027-Q1',revision+'-jan'));
        await batch.commit();
        for (let start=0;start<count;start+=140) {
            const page=sdk.writeBatch(db);
            for (let i=start;i<Math.min(start+140,count);i++) {
                const profile=profileFor(i);
                const id=profile.profileId, receiptId='r151-'+id;
                if (mode!=='late'||i===0) page.set(sdk.doc(root,'profiles',id),profile);
                const date=bookingMonth+'-01';
                page.set(sdk.doc(root,'transactions',receiptId),encodeFinancialDocument({
                    type:'Lệ phí thi',amount:fee,examAmount:fee,profileId:id,examPeriod:period,examWriteRevision:revision,
                    examTitle:'Thi Quý 4/2026', date,txMonth:bookingMonth,branch:'CS1',timestamp:Date.parse(date),
                    currentBeltAtPayment:profile.belt,examTargetBelt:profile.belt===belt?'Đai xanh lá - Cấp 6':'Đai đỏ 1 vạch - Cấp 3',
                    accountingMonths:[bookingMonth],primaryAccountingMonth:bookingMonth,
                }));
                page.set(sdk.doc(root,'examObligations',period,'participants',id),{receiptId,amount:fee,origin:'payment',authorityRevision:revision});
            }
            await page.commit();
        }
    });
}

async function setupMeasure(page,origin,delay) {
    let stubRequests=0;
    await page.route(url=>url.origin===origin&&url.pathname==='/js/modules/exam.js',async route=>{
        stubRequests++;
        if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
        await route.continue();
    });
    await page.evaluate(delay=>{
        window.__r151Delay=delay;
        const load=window.FinanceService.loadExamQuarterEvidence;
        window.FinanceService.loadExamQuarterEvidence=function(options) {
            if (window.__r151Trace) window.__r151Trace.triggers.push({at:performance.now(),options});
            return load.call(this,options);
        };
        const render=window.renderExamList;
        window.renderExamList=(...args)=>{
            const started=performance.now();
            const result=render(...args);
            if (window.__r151Trace?.tap!==undefined && Number.isFinite(window.__r151Trace.tap)) {
                window.__r151Trace.renders.push(performance.now()-started);
            }
            return result;
        };
        const replace=Element.prototype.replaceChildren;
        Element.prototype.replaceChildren=function(...nodes){
            if (window.__r151Trace && ['examList','examQuarterPaidRoster'].includes(this.id)) {
                const rows=nodes.reduce((total,node)=>total+(node.matches?.('tr')?1:node.childElementCount||0),0);
                window.__r151Trace.draws.push({table:this.id,rows,t:performance.now()});
            }
            return replace.call(this,...nodes);
        };
        const root=document.getElementById('tab_exam');
        document.addEventListener('click',event=>{
            if (!event.target.closest('#mobileMoreExam,#btn_exam')) return;
            window.__r151Trace={tap:performance.now(),startedAtRead:window.__r151Reads?.length||0,renders:[],draws:[],triggers:[]};
        },true);
        const observer=new MutationObserver(()=>{
            const trace=window.__r151Trace;
            if (!trace || !root.classList.contains('active')) return;
            if (trace.active===undefined) {
                trace.active=performance.now();
                requestAnimationFrame(()=>requestAnimationFrame(()=>{trace.shell=performance.now();}));
            }
            if (trace.firstRow===undefined && root.querySelector('#examList [data-exam-profile-id]')) trace.firstRow=performance.now();
        });
        observer.observe(root,{attributes:true,childList:true,subtree:true,attributeFilter:['class']});
    },delay);
    return ()=>stubRequests;
}

async function stats(page) {
    return page.evaluate(()=>({
        queries:(window.__r151Reads||[]).filter(entry=>entry.kind==='query').length,
        counts:(window.__r151Reads||[]).filter(entry=>entry.kind==='count').length,
        points:(window.__r151Reads||[]).filter(entry=>entry.kind==='point').length,
        sdkPoints:window.__r15Sdk.pointCalls,sdkQueries:window.__r15Sdk.serverQueryCalls,
        listeners:window.__r15Sdk.snapshots,tx:window.__r15Sdk.transactions.length
    }));
}
const difference=(before,after)=>Object.fromEntries(Object.keys(before).map(key=>[key,after[key]-before[key]]));

async function measureOpen(device,label,stubRequests) {
    const {page,mobile}=device;
    const sdkBefore=await stats(page);
    const stubs=stubRequests();
    if (mobile) {
        await page.locator('#mobileNavMore').tap();
        await page.locator('#mobileMoreExam').tap();
    } else await page.locator('#btn_exam').click();
    await page.waitForFunction(()=>{
        if (window.__r151Trace?.shell===undefined || window.__r151Trace?.firstRow===undefined) return false;
        const view=window.FinanceService?.getExamQuarterView();
        if (view?.verifiedComplete) return !!document.querySelector('#examQuarterPaidRoster [data-exam-receipt-id]');
        return view?.state==='PARTIAL' && /chưa|đối soát/i.test(document.getElementById('examQuarterEvidenceStatus').textContent);
    },{},{timeout:45000});
    const measure=await page.evaluate(()=>{
        const t=window.__r151Trace;
        const view=window.FinanceService.getExamQuarterView();
        const calls=(window.__r151Reads||[]).slice(t.startedAtRead);
        const resource=performance.getEntriesByType('resource').filter(row=>new URL(row.name).pathname==='/js/modules/exam.js').at(-1);
        const span=calls.filter(c=>c.finished);
        const countRows=table=>document.querySelectorAll('#'+table+' [data-exam-profile-id]').length;
        const rows=(table,method)=>t.draws.filter(d=>d.table===table).reduce((n,d)=>Math[method](n,d.rows),0);
        return {active:t.active-t.tap,shell:t.shell-t.tap,firstRow:t.firstRow-t.tap,verified:performance.now()-t.tap,
            stubMs:resource?.startTime>=t.tap?resource.duration:0,
            readMs:span.length?Math.max(...span.map(c=>c.finished))-Math.min(...span.map(c=>c.started)):0,
            maxRenderMs:Math.max(0,...t.renders),renderCalls:t.renders.length,
            profileRows:countRows('examList'),paidRows:countRows('examQuarterPaidRoster'),draws:t.draws,
            peakProfileRows:rows('examList','max'),peakPaidRows:rows('examQuarterPaidRoster','max'),sources:view.queries,
            period:view.period,registered:view.ledger?.count,complete:view.verifiedComplete===true,readFailure:view.readFailure,
            readFailureStep:view.readFailureStep,calls,triggers:t.triggers};
    });
    measure.label=label;
    measure.width=page.viewportSize().width;
    measure.sdk=difference(sdkBefore,await stats(page));
    measure.stubRequests=stubRequests()-stubs;
    proof.measurements.push(measure);
    return measure;
}

async function churn(device) {
    const {page}=device;
    const state=()=>page.evaluate(()=>({
        profileRows:[...document.querySelectorAll('#examList [data-exam-profile-id]')].map(r=>r.dataset.examProfileId),
        paidRows:[...document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id]')].map(r=>r.dataset.examProfileId),
        selected:window.ExamRoster.getSelection().ids,
    }));
    const before=await stats(page);
    const writes=await page.evaluate(()=>{
        const trace=window.__r151Trace;
        const before=trace.draws.length;
        window.renderExamList();window.renderExamList();window.renderExamList();
        return trace.draws.length-before;
    });
    assert.equal(writes,0);
    await page.locator('#exam_filter_belt').selectOption(belt);
    await page.evaluate(()=>window.selectPaidStudents());
    const selected=await state();
    assert.equal(selected.selected.length,count-1);
    await page.locator('#examProfilePages button[data-page-step="1"]').tap();
    const profilePage=await state();
    assert.equal(profilePage.selected.length,count-1);
    assert.notEqual(profilePage.profileRows[0],selected.profileRows[0]);
    await page.locator('#examPaidPages button[data-page-step="1"]').tap();
    assert.notEqual((await state()).paidRows[0],profilePage.paidRows[0]);
    await page.locator('#examPaidPages button[data-page-step="-1"]').tap();
    await page.evaluate(()=>{
        const input=document.getElementById('searchInput');
        input.value='nguyen anh duong';
        input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForFunction(id=>document.querySelector('#examList [data-exam-profile-id]')?.dataset.examProfileId===id,'scale-'+lastId);
    assert.deepEqual((await state()).profileRows,['scale-'+lastId]);
    await page.evaluate(()=>{
        const input=document.getElementById('searchInput');
        input.value='';
        input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForFunction(()=>document.querySelectorAll('#examList [data-exam-profile-id]').length===40);
    await page.evaluate(()=>{
        window.toggleAllExam({checked:true});
    });
    assert.equal((await state()).selected.length,count-1);
    await page.evaluate(()=>window.selectPaidStudents());
    const after=await stats(page);
    assert.deepEqual(difference(before,after),{queries:0,counts:0,points:0,sdkPoints:0,sdkQueries:0,listeners:0,tx:0});
    report('Page, normalized search across belts, selection by ID and unchanged DOM',{initialSelected:selected.selected.length,
        selectedAcrossPages:profilePage.selected.length,normalizedOutsidePage:'scale-'+lastId,unchangedDomWrites:writes,sdk:difference(before,after)});

    const scope=await stats(page);
    await page.evaluate(async()=>{
        document.getElementById('filterMonth').value='2026-11';
        window.__store._lastExamRenderReason='';
        await window.handleFilterMonthChange('2026-11','demo-browser-filter');
    });
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.period==='2026-Q4'
        && window.FinanceService.getExamQuarterView().verifiedComplete);
    const same=difference(scope,await stats(page));
    assert.equal(same.queries,0);
    assert.equal(same.counts,0);
    assert.equal(same.points,0);
    report('Month filter within one verified quarter uses zero additional quarter reads',{sdk:same});

    await page.locator('#examQuarterPaidRoster [data-exam-profile-id="quick"]').getByRole('button',{name:'Hủy ghi nhận',exact:true}).tap();
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.cancelledByProfile.quick);
    const selectedAfter=await state();
    assert.equal(selectedAfter.selected.length,count-2);
    assert(!selectedAfter.selected.includes('quick')&&selectedAfter.selected.includes('race'));
    report('Paid roster cancels the correct ID and drops it from multi-page selection',{removed:'quick',stillSelected:'race',selectedCount:selectedAfter.selected.length});

    await page.evaluate(()=>window.toggleAllExam({checked:false}));
    await row(page,'race').locator('input.exam-check').check();
    await page.locator('#examProfilePages button[data-page-step="1"]').tap();
    const other=page.locator('#examList input.exam-check:not([disabled])').first();
    const otherId=await other.inputValue();
    await other.check();
    const promoted=['race',otherId];
    assert.deepEqual((await state()).selected,promoted);
    const payment=(id)=>sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'transactions','r151-'+id)).then(snap=>snap.data());
    const originalReceipts=await Promise.all(promoted.map(payment));
    await page.locator('#btnBatchUpgrade').tap();
    await page.waitForFunction(ids=>ids.every(id=>window.__store.profiles[id]?.belt==='Đai xanh lá - Cấp 6'),promoted);
    const written=await Promise.all(promoted.map(id=>sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'profiles',id)).then(snap=>snap.data())));
    assert(written.every(profile=>profile.belt==='Đai xanh lá - Cấp 6'));
    assert.deepEqual(await Promise.all(promoted.map(payment)),originalReceipts);
    report('Real bulk upgrade applies selected IDs from two pages and leaves the receipts intact',{promoted});

    await page.evaluate(()=>{
        window.__r151PauseQuarter = period => {
            if (period!=='2026-Q4') return;
            return new Promise(resolve=>{window.__r151ReleaseQuarter=resolve;});
        };
        window.__r151RaceStart=(window.__r151Reads||[]).length;
        window.requestExamQuarterRefresh('demo-before-quarter-change',{refresh:true});
    });
    await page.waitForFunction(()=>typeof window.__r151ReleaseQuarter==='function');
    await page.evaluate(()=>{
        document.getElementById('filterMonth').value='2027-01';
        window.requestExamQuarterRefresh('demo-new-quarter');
    });
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.period==='2027-Q1'
        && !document.querySelector('#examQuarterPaidRoster [data-exam-receipt-id]'));
    await page.evaluate(()=>{
        window.__r151ReleaseQuarter();
        delete window.__r151PauseQuarter;
    });
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.period==='2027-Q1'
        && window.FinanceService.getExamQuarterView().verifiedComplete);
    const race=await page.evaluate(()=>({visibles:document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id]').length,
        pages:(window.__r151Reads||[]).slice(window.__r151RaceStart).filter(call=>call.kind==='query'&&call.source==='exam-period').map(call=>call.period)}));
    assert.deepEqual(race,{visibles:0,pages:['2026-Q4','2027-Q1']});
    report('Quarter switch discards the old list and stops the old reader at its page boundary',race);
}

async function isolateBrowserSdk(origin,user,idsOnServer) {
    const {context:ctx,page}=await enter(origin,user,390);
    try {
        const network=[];
        page.on('requestfailed',request=>{
            const url=new URL(request.url());
            network.push({host:url.host,path:url.pathname,error:request.failure()?.errorText});
        });
        page.on('response',response=>{
            if (response.status()<400) return;
            const url=new URL(response.url());
            network.push({host:url.host,path:url.pathname,status:response.status()});
        });
        await page.waitForFunction(count=>Object.keys(window.__store.profiles).length===count
            && window.__store.transactionCoverage?.pageServerComplete===true,count);
        const run=page.evaluate(async ({cdn,period,club})=>{
            const db=await import(cdn+'firebase-firestore.js');
            const collection=db.collection(window.__store.db,'clubs',club,'transactions');
            const filters=[db.where('examPeriod','==',period)];
            const expected=await db.getCountFromServer(db.query(collection,...filters));
            const pages=window.__localPages=[];
            const ids=[];
            let cursor;
            for (let n=0;n<12;n++) {
                const record={started:performance.now()};
                pages.push(record);
                const snap=await db.getDocsFromServer(db.query(collection,...filters,
                    ...(cursor?[db.startAfter(cursor)]:[]),db.limit(200)));
                Object.assign(record,{documents:snap.size,elapsed:performance.now()-record.started,
                    confirmed:!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites,
                    firstId:snap.docs[0]?.id,lastId:snap.docs.at(-1)?.id});
                ids.push(...snap.docs.map(row=>row.id));
                if (snap.size<200) break;
                cursor=snap.docs.at(-1);
            }
            return {count:expected.data().count,ids,pages};
        },{cdn,period,club});
        const timer=AbortSignal.timeout(75000);
        const result=await Promise.race([run,new Promise((_,reject)=>timer.addEventListener('abort',()=>reject(timer.reason),{once:true}))])
            .catch(async error=>{
                proof.transportComparison={failure:String(error),pages:await page.evaluate(()=>window.__localPages||[]),network};
                throw error;
            });
        const {ids,...trace}=result;
        const actual=new Set(ids);
        const missing=idsOnServer.filter(id=>!actual.has(id));
        proof.transportComparison={...trace,actual:actual.size,missing:missing.length,firstMissingIds:missing.slice(0,8)};
        assert.equal(result.count,count);
        assert.deepEqual(ids.sort(),idsOnServer);
        report('Direct authenticated Browser SDK returns every canonical receipt without opening Exam',{count});
    } finally {
        await ctx.close();
    }
}

async function checkShortPage(device,idsOnServer) {
    const {page}=device;
    const scenario=process.env.R15Q_SCENARIO||'tail';
    const red=process.env.R15Q_RED==='1';
    assert(['tail','tail-unavailable','middle','full','timeout'].includes(scenario));
    await page.waitForFunction(size=>Object.keys(window.__store.profiles).length===size
        && window.__store.transactionCoverage?.pageServerComplete===true
        && window.getProfilesListenerMetrics?.().authorityServerConfirmed===true
        && (window.__r151ListenerPaths||[]).some(item=>item.path.endsWith('/adminNotifications')),count);
    await page.evaluate(({scenario,period})=>{
        if (scenario==='timeout') {
            window.__r151PauseQuarter=()=>new Promise(resolve=>{window.__r15qLatePage=resolve;});
            return;
        }
        let pages=0;
        window.__r151ShapeSnapshot=(entry,snapshot)=>{
            if (entry.source!=='exam-period'||entry.period!==period||scenario==='full') return snapshot;
            const page=++pages;
            let docs=snapshot.docs;
            if (page===7) {
                if (docs.length!==200) throw Error('The unmodified fixture page did not contain 200 rows');
                docs=scenario==='middle'?docs.slice(3):docs.slice(0,197);
            }
            if (page>=8&&scenario==='tail-unavailable') docs=[];
            return {docs,size:docs.length,metadata:snapshot.metadata};
        };
    },{scenario,period});
    const before=await stats(page);
    await openExam(device);
    await page.waitForFunction(()=>['COMPLETE','PARTIAL'].includes(window.FinanceService.getExamQuarterView()?.state),{},{timeout:55000});
    const observed=await page.evaluate(()=>{
        const view=window.FinanceService.getExamQuarterView();
        return {state:view.state,verifiedComplete:view.verifiedComplete,readFailure:view.readFailure,
            documents:view.ledger.receipts.map(receipt=>receipt.id),revenue:view.ledger.revenue,count:view.ledger.count,
            sources:view.queries,trace:window.__r151Reads,evidence:document.getElementById('examQuarterEvidenceStatus').textContent,
            cancelButtons:document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id] button').length};
    });
    const received=new Set(observed.documents);
    proof.shortPage={...observed,scenario,expectedCount:count,expectedRevenue:fee*count,
        missing:idsOnServer.filter(id=>!received.has(id)),sdk:difference(before,await stats(page))};
    if (red) {
        assert.equal(scenario,'tail');
        assert.deepEqual([observed.verifiedComplete,observed.count,observed.revenue],[true,1397,349250000]);
        assert.equal(proof.shortPage.missing.length,103);
    } else if (scenario==='tail'||scenario==='full') {
        assert.deepEqual([observed.verifiedComplete,observed.count,observed.revenue],[true,count,fee*count]);
        assert.deepEqual(observed.documents.sort(),idsOnServer);
        if (process.env.R15Q_XLSX==='1') {
            await page.evaluate(()=>{delete window.__r151ShapeSnapshot;});
            const [download]=await Promise.all([
                page.waitForEvent('download',{timeout:40000}),page.evaluate(()=>window.exportExamPaidList()),
            ]);
            const filename=path.join(path.dirname(output),'DS_DangKyThi_1500.xlsx');
            await download.saveAs(filename);
            const book=readXlsx.read(fs.readFileSync(filename),{type:'buffer'});
            const rows=readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1});
            assert.equal(rows.filter(row=>typeof row[0]==='number').length,count);
            assert.match(rows[2][0],/375\.000\.000 ₫/u);
            proof.shortPage.workbook={file:path.basename(filename),registered:count,fee:count*fee};
        }
    } else {
        assert.equal(observed.verifiedComplete,false);
        assert.equal(observed.cancelButtons,0);
        assert.match(observed.evidence,/chưa tải đủ/i);
        assert(await page.locator('#examPaidExport').isDisabled());
        assert(await page.locator('#selectPaidExamStudents').isDisabled());
        let downloads=0;
        page.on('download',()=>downloads++);
        const beforeExport=await stats(page);
        await page.evaluate(()=>window.exportExamPaidList());
        assert.equal((await stats(page)).queries,beforeExport.queries);
        assert.equal(downloads,0);
        proof.shortPage.exportDownloads=downloads;
        await page.locator('#exam_filter_belt').selectOption(belt);
        assert.equal(await page.evaluate(()=>{window.selectPaidStudents();return window.ExamRoster.getSelection().ids.length;}),0);
        if (scenario==='timeout') {
            assert.equal(observed.readFailure,'read-timeout');
            const awaited=await page.evaluate(async()=>{
                const view=await window.FinanceService.loadExamQuarterEvidence({refresh:true});
                return {reason:view.readFailure,queued:(window.__r151Reads||[]).length};
            });
            assert.equal(awaited.reason,'previous-read-pending');
            assert.equal(awaited.queued,observed.trace.length);
            await page.evaluate(()=>{window.__r15qLatePage();delete window.__r151PauseQuarter;});
            await page.waitForFunction(()=>window.__r151Reads.some(row=>row.kind==='query'&&row.finished));
            assert.equal(await page.evaluate(()=>window.FinanceService.getExamQuarterView().verifiedComplete),false);
            proof.shortPage.lateResponseDiscarded=true;
        }
    }
    report(red?'Reproduced false completeness against real seeded data':'Quarter completeness gate reflects matching receipt IDs',
        {scenario,state:observed.state,count:observed.count,missing:proof.shortPage.missing.length});
}

async function checkAccountChange(device,user) {
    const {page}=device;
    const next=await register('demo-r15q-new-session');
    await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(sdk.doc(ctx.firestore(),'users',next.uid),
        {role:'admin',clubId:club,status:'active',branch:'CS1'}));
    await page.evaluate(()=>{
        window.__r151PauseQuarter=()=>new Promise(resolve=>{window.__r15qOldPage=resolve;});
    });
    await openExam(device);
    await page.waitForFunction(()=>typeof window.__r15qOldPage==='function');
    const original=await page.evaluate(()=>window.FinanceService.getExamQuarterView().contextKey);
    await page.evaluate(()=>window._fb_init.signOut(window._fb_init.getAuth()));
    await page.waitForFunction(()=>!window.FinanceService.getExamQuarterView());
    // A normal logout button reloads the page. Authenticate through the real
    // Auth Emulator in the existing page to keep the old request alive for this test.
    await page.evaluate(({email,password})=>{
        const auth=window._fb_init;
        return auth.signInWithEmailAndPassword(auth.getAuth(),email,password);
    },{email:next.email,password});
    await page.waitForFunction(uid=>window.__verifiedAuthContextState?.uid===uid
        && window.__verifiedAuthContextState.ready===true,next.uid);
    await page.locator('#mainApp').waitFor({state:'visible'});
    if (!await page.locator('#tab_exam').evaluate(el=>el.classList.contains('active'))) await openExam(device);
    const pending=await page.evaluate(()=>({ledger:window.FinanceService.getExamQuarterView()?.ledger||null,
        queries:window.__r151Reads.filter(record=>record.kind==='query').length,
        contextKey:window.FinanceService.getExamQuarterView()?.contextKey}));
    assert.equal(pending.ledger,null);
    assert.equal(pending.queries,1);
    assert.notEqual(pending.contextKey,original);
    await page.evaluate(()=>{delete window.__r151PauseQuarter;window.__r15qOldPage();});
    await page.waitForFunction(()=>window.__r151Reads.find(record=>record.kind==='query')?.finished,{},{timeout:45000});
    await page.waitForFunction(()=>['COMPLETE','PARTIAL'].includes(window.FinanceService.getExamQuarterView()?.state));
    const beforeRetry=await page.evaluate(()=>({state:window.FinanceService.getExamQuarterView().state,
        reason:window.FinanceService.getExamQuarterView().readFailure}));
    if (beforeRetry.state==='PARTIAL') {
        await page.evaluate(()=>window.FinanceService.loadExamQuarterEvidence({refresh:true}));
    }
    const result=await page.evaluate(()=>({contextKey:window.FinanceService.getExamQuarterView().contextKey,
        complete:window.FinanceService.getExamQuarterView().verifiedComplete===true,
        count:window.FinanceService.getExamQuarterView().ledger.count,
        calls:window.__r151Reads.filter(record=>record.kind==='query')}));
    assert.equal(result.complete,true);
    assert.notEqual(result.contextKey,original);
    assert(result.contextKey.includes(next.uid)&&!result.contextKey.includes(user.uid));
    assert.equal(result.count,count);
    assert(result.calls[0].finished<=result.calls[1].started);
    report('Signing in as a different Admin discards the old result and retains one quarter owner',
        {count:result.count,queriesBeforeOldSettled:pending.queries,overlap:false,beforeRetry});
}

try {
    const user=await register('demo-r151-browser');
    await seed(user);
    const complete=await sdk.getDocsFromServer(sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('examPeriod','==',period)));
    assert.equal(complete.size,count);
    const idsOnServer=Array.from({length:count},(_,i)=>'r151-'+idFor(i)).sort();
    assert.deepEqual(complete.docs.map(row=>row.id).sort(),idsOnServer);
    proof.independentServerCount=complete.size;
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking',
        '--disable-renderer-backgrounding','--disable-background-timer-throttling']});
    const origin=await serve(process.cwd());
    const endpoints=async page=>page.evaluate(()=>({project:window.__store.db.app.options.projectId,
        firestore:window.__store.db._getSettings().host,auth:window._fb_init.getAuth().emulatorConfig?.host}));
    if (mode==='transport') {
        await isolateBrowserSdk(origin,user,idsOnServer);
        proof.endpoints={project:projectId,firestore:firestoreAddress,auth:'127.0.0.1'};
    } else if (mode==='coverage') {
        const device=await enterFixture(origin,user,390);
        devices.push(device);
        proof.endpoints=await endpoints(device.page);
        if (process.env.R15Q_SCENARIO==='account') await checkAccountChange(device,user);
        else await checkShortPage(device,idsOnServer);
    } else if (mode==='late') {
        const device=await enterFixture(origin,user,320);
        devices.push(device);
        await device.page.bringToFront();
        proof.endpoints=await endpoints(device.page);
        await openExam(device);
        await device.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.issues
            .some(row=>row.reason==='CANONICAL_EXAM_PROFILE_UNAVAILABLE'));
        await device.page.waitForFunction(()=>window.__store.transactionCoverage?.pageServerComplete===true
            && window.getProfilesListenerMetrics?.().authorityServerConfirmed===true
            && (window.__r151ListenerPaths||[]).some(item=>item.path.endsWith('/adminNotifications')));
        assert.equal(await row(device.page,'quick').getByRole('button',{name:'Hủy ghi nhận',exact:true}).count(),0);
        const before=await stats(device.page);
        await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(sdk.doc(ctx.firestore(),'clubs',club,'profiles','race'),profileFor(1)));
        await device.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
        const target=device.page.locator('#examList [data-exam-profile-id="race"]').getByRole('button',{name:'Hủy ghi nhận',exact:true});
        if (!baseline) await target.waitFor({state:'visible'});
        assert.equal(await target.count(),baseline?0:1);
        const delta=difference(before,await stats(device.page));
        proof.lateProjectionTrace={delta,listenerPaths:await device.page.evaluate(()=>window.__r151ListenerPaths)};
        assert.deepEqual(delta,{queries:0,counts:0,points:0,sdkPoints:0,sdkQueries:0,listeners:0,tx:0});
        if (!baseline) assert(await device.page.locator('#examQuarterPaidRoster [data-exam-profile-id="race"]').getByRole('button',{name:'Hủy ghi nhận',exact:true}).isVisible());
        report('Late Profiles from the actual server authority',{width:320,buttonCount:await target.count(),sdk:delta});
    } else {
        const requested=process.env.R151_WIDTH
            ? [{width:Number(process.env.R151_WIDTH),delay:Number(process.env.R151_DELAY||0)}]
            : process.env.R151_MATRIX==='1' ? [0,120].flatMap(delay=>[320,430,390].map(width=>({width,delay})))
                : process.env.R151_QUICK==='1' ? [{width:390,delay:120}]
                    : [{width:320,delay:0},{width:430,delay:0},{width:390,delay:120}];
        for (const [index,{width,delay}] of requested.entries()) {
            const device=await enterFixture(origin,user,width);
            const {page}=device;
            devices.push(device);
            await page.bringToFront();
            proof.endpoints=await endpoints(page);
            await page.waitForFunction(count=>Object.keys(window.__store.profiles).length===count
                && window.__store.transactionCoverage?.pageServerComplete===true
                && window.getProfilesListenerMetrics?.().authorityServerConfirmed===true
                && (window.__r151ListenerPaths||[]).some(item=>item.path.endsWith('/adminNotifications')),count);
            const stub=await setupMeasure(page,origin,delay);
            const first=await measureOpen(device,'cold',stub);
            first.delayMs=delay;
            assert.equal(first.complete,true,`Incomplete: ${first.readFailure || 'ledger or authority'}`);
            assert.equal(first.registered,count);
            assert.equal(first.stubRequests,baseline?1:0);
            assert.equal(first.profileRows,baseline?count:40);
            assert.equal(first.paidRows,baseline?count:40);
            const normalPages=Math.floor(count/200)+2;
            const expectedPages=first.sources.reduce((n,s)=>n+s.pages,0);
            assert(expectedPages>=normalPages&&expectedPages<=24);
            assert.equal(first.sources.reduce((n,s)=>n+s.pages,0),expectedPages);
            assert.deepEqual([first.sdk.points,first.sdk.queries,first.sdk.listeners],[4,expectedPages,0]);
            if (process.env.R15Q_VERIFY_COUNTS==='1') {
                assert.equal(first.sdk.counts,first.sources.reduce((n,s)=>n+s.countCalls,0));
                assert(first.sdk.counts>=2&&first.sdk.counts<=4);
            } else assert.equal(first.sdk.counts,0);
            const ids=await page.evaluate(()=>window.FinanceService.getExamQuarterView().ledger.receipts.map(row=>row.id).sort());
            assert.deepEqual(ids,idsOnServer);
            await page.evaluate(()=>window.switchTab('tx'));
            await page.waitForFunction(()=>!document.getElementById('tab_exam').classList.contains('active'));
            const warm=await measureOpen(device,'warm',stub);
            warm.delayMs=delay;
            assert.equal(warm.complete,true);
            assert.equal(warm.sdk.queries,0);
            assert.equal(warm.sdk.counts,0);
            assert.equal(warm.sdk.points,0);
            assert.equal(warm.stubRequests,0);
            if (!baseline) assert.equal(warm.draws.length,0);
            if (!baseline&&width===390&&count===1500&&index===requested.length-1&&process.env.R15Q_SKIP_INTERACTIONS!=='1') await churn(device);
            await device.context.close();
        }
        report('Mobile profiles and paid receipts measured at matching size and latency');
    }
    assert.deepEqual(proof.endpoints,{project:projectId,firestore:firestoreAddress,auth:'127.0.0.1'});
    proof.browserVersion=browser.version();
    proof.status='PASS';
} catch (error) {
    proof.status='FAIL';
    proof.failure=String(error.stack||error);
    if (devices.length&&!devices.at(-1).page.isClosed()) {
        const page=devices.at(-1).page;
        proof.details=await page.evaluate(()=>({view:window.FinanceService?.getExamQuarterView()?.state,
            trace:window.__r151Trace,reads:window.__r151Reads,listenerPaths:window.__r151ListenerPaths,
            profiles:Object.keys(window.__store?.profiles||{}).length})).catch(()=>null);
    }
    process.exitCode=1;
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    releaseRace();
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
