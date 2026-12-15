const variant=process.env.R15_VARIANT;
const mode=process.env.R151_BROWSER;
const count=mode==='late'?2:Number(process.env.R151_PROFILES||(mode==='coverage'?1500:100));
const baseline=variant==='baseline';
const paymentScenario=!!process.env.R13A7_PROOF;
const isR13A5=process.env.R15_R13A5_CURRENT_LINEAGE==='1';
const isR13A7=process.env.R15_R13A7_PAYMENT_PROOF==='1';
const revision='demo-r151-certified';
const belt='Đai vàng - Cấp 7';
const fee=250000;
const bookingMonth=mode==='late'?'2026-12':'2026-10';
const lastId=String(count-1).padStart(4,'0');
const devices=[];
const idFor=i=>i===0?'quick':i===1?'race':'scale-'+String(i).padStart(4,'0');
const profileFor=i=>({profileId:idFor(i),displayName:i<2?'Demo Tên Trùng':i===count-1?'Nguyễn Ánh Dương':'Demo '+i,
    ...(mode==='late'?{memberId:'VTF-DEMO-'+idFor(i)}:{}),
    status:'active',branch:'CS1',belt:paymentScenario?'Đai trắng - Cấp 10':i===count-1&&count>2?'Đai đỏ - Cấp 4':belt,
    joinDate:'2026-10-01',tuitionFee:100000,paidUntil:'2026-12',paidMonths:['2026-10','2026-11','2026-12']});
const certificate=(period,rev)=>({schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
    phase:'ACTIVE',period,revision:rev,historyDigest:'a'.repeat(64),unresolved:0,blockedProfiles:{}});
Object.assign(proof,{variant,mode,runtimeSHA256:process.env.R15_RUNTIME_SHA,profileCount:count,receiptCount:paymentScenario?3:count,bookingMonth,measurements:[]});
proof.transport=process.env.R151_LONG_POLL==='1'?'forced-long-polling':'default-webchannel';
proof.clock=process.env.R151_REAL_CLOCK==='1'?'real':'fixed';
proof.bootstrapRetries=[];

async function enterFixture(origin,user,width) {
    const previous=new Set(browser.contexts());
    try {
        return await enter(origin,user,width);
    } catch (error) {
        if (!/Profiles boot did not settle|Local sign-in failed/u.test(error.message)) throw error;
        proof.bootstrapRetries.push({width,attempt:1,error:error.message});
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
                if (paymentScenario && i>=3) continue;
                const date=bookingMonth+'-01';
                page.set(sdk.doc(root,'transactions',receiptId),encodeFinancialDocument({
                    type:'Lệ phí thi',amount:fee,examAmount:fee,profileId:id,examPeriod:period,examWriteRevision:revision,
                    examTitle:'Thi Quý 4/2026', date,txMonth:bookingMonth,branch:'CS1',timestamp:Date.parse(date),
                    currentBeltAtPayment:profile.belt,examTargetBelt:paymentScenario?'Đai trắng 1 vạch - Cấp 9':profile.belt===belt?'Đai xanh lá - Cấp 6':'Đai đỏ 1 vạch - Cấp 3',
                    accountingMonths:[bookingMonth],primaryAccountingMonth:bookingMonth,
                }));
                page.set(sdk.doc(root,'examObligations',period,'participants',id),{receiptId,amount:fee,origin:'payment',authorityRevision:revision});
            }
            await page.commit();
        }
    });
    if (mode==='scale' || mode==='late') {
        const ref=sdk.doc(operatorDb,'clubs',club,'settings','exam_export_checkpoint_r15');
        await sdk.setDoc(ref,{schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp()});
        const snapshot=await sdk.getDocFromServer(ref);
        assert.equal(snapshot.data().schema,'exam-cancellation-checkpoint-v2');
        proof.checkpointActivation={role:'super_admin',confirmed:true,path:ref.path};
    }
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
        if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
            new PerformanceObserver(list=>{
                const trace=window.__r151Trace;
                if (trace) trace.longTasks.push(...list.getEntries()
                    .filter(task=>task.startTime>=trace.tap)
                    .map(task=>({at:task.startTime,duration:task.duration})));
            }).observe({type:'longtask'});
        }
        document.addEventListener('click',event=>{
            if (!event.target.closest('#mobileMoreExam,#btn_exam')) return;
            window.__r151Trace={tap:performance.now(),startedAtRead:window.__r151Reads?.length||0,renders:[],draws:[],triggers:[],longTasks:[]};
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
        const span=calls.filter(c=>c.finished&&c.kind!=='checkpoint');
        const countRows=table=>document.querySelectorAll('#'+table+' [data-exam-profile-id]').length;
        const rows=(table,method)=>t.draws.filter(d=>d.table===table).reduce((n,d)=>Math[method](n,d.rows),0);
        return {active:t.active-t.tap,shell:t.shell-t.tap,firstRow:t.firstRow-t.tap,verified:performance.now()-t.tap,
            stubMs:resource?.startTime>=t.tap?resource.duration:0,
            readMs:span.length?Math.max(...span.map(c=>c.finished))-Math.min(...span.map(c=>c.started)):0,
            maxRenderMs:Math.max(0,...t.renders),renderCalls:t.renders.length,
            longTaskMaxMs:Math.max(0,...t.longTasks.map(task=>task.duration)),longTasks:t.longTasks,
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

function sdkConcurrency(calls) {
    const ordered=calls.filter(c=>c.sdkStarted!==undefined).sort((a,b)=>a.sdkStarted-b.sdkStarted);
    const inFlight=[];
    let peak=0;
    for(const call of ordered) {
        for(let i=inFlight.length-1;i>=0;i--) if(inFlight[i]<=call.sdkStarted) inFlight.splice(i,1);
        inFlight.push(call.sdkFinished??Infinity);
        peak=Math.max(peak,inFlight.length);
    }
    return peak;
}

async function measureWorkbook(page) {
    const before=await stats(page), started=performance.now();
    const offset=await page.evaluate(()=>window.__r151Reads?.length||0);
    const details=()=>page.evaluate(()=>({
        code:window.__reportsModuleMetrics?.lastErrorCode,
        error:window.__reportsModuleMetrics?.lastError,
        audits:window.__reportsModuleMetrics?.examFinalEvidence,
        toasts:window.__examTestToasts,
    }));
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:40000}),page.evaluate(()=>window.exportExamPaidList())])
        .catch(async err=>{
            proof.workbookFailure={ms:Math.round(performance.now()-started),...await details(),sdk:difference(before,await stats(page))};
            throw err;
        });
    const bytes=fs.readFileSync(await file.path());
    fs.writeFileSync(path.join(path.dirname(output),'mat-tran-dang-ky.xlsx'),bytes);
    const book=readXlsx.read(bytes,{type:'buffer'});
    const exported=readXlsx.utils.sheet_to_json(book.Sheets.DS_ToanBo,{header:1});
    assert.equal(exported.filter(row=>typeof row[0]==='number').length,count);
    assert(exported[2][0].includes((fee*count).toLocaleString('vi-VN')));
    const calls=await page.evaluate(offset=>(window.__r151Reads||[]).slice(offset),offset);
    proof.workbook={ms:Math.round(performance.now()-started),fromWarmTapMs:Math.round(await page.evaluate(()=>performance.now()-window.__r151Trace.tap)),
        count,revenue:fee*count,bytes:bytes.length,calls,sdk:difference(before,await stats(page)),peakSDK:sdkConcurrency(calls),
        verification:await details()};
}

async function verifyLateProfileCancellation(device, origin, user, width) {
    const {page}=device;
    const beforeUpdate=await stats(page);
    const profileVersion=await page.evaluate(()=>window.getProfilesListenerMetrics().authoritySnapshotVersion);
    await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'clubs',club,'profiles','race'),
        {displayName:'Demo Tên Trùng',updatedAt:sdk.serverTimestamp()}));
    await page.waitForFunction(version=>window.getProfilesListenerMetrics().authoritySnapshotVersion>version,profileVersion);
    await page.evaluate(()=>{window.renderExamList();window.renderExamList();});
    const ordinary=difference(beforeUpdate,await stats(page));
    assert.deepEqual(ordinary,{queries:0,counts:0,points:0,sdkPoints:0,sdkQueries:0,listeners:0,tx:0});

    const observer=await enterFixture(origin,user,width);
    devices.push(observer);
    await openExam(observer);
    await observer.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    assert.equal(await observer.page.evaluate(()=>window.FinanceService.getExamQuarterView().ledger.count),2);
    await page.bringToFront();
    const transactionStart=(await stats(page)).tx;
    const tapped=performance.now();
    const button=page.locator('#examQuarterPaidRoster [data-exam-profile-id="race"]').getByRole('button',{name:'Hủy ghi nhận',exact:true});
    if (device.mobile) await button.tap();
    else await button.click();
    await page.waitForFunction(()=>window.__examTestToasts.some(text=>text.includes('Đã hủy ghi nhận lệ phí.')));
    const ackMs=Math.round(performance.now()-tapped);
    const published=()=>window.FinanceService.getExamQuarterView()?.verifiedComplete
        && window.FinanceService.getExamQuarterView().ledger?.cancelledByProfile.race;
    await page.waitForFunction(published,null,{timeout:45000});
    const writerMs=Math.round(performance.now()-tapped);
    await observer.page.bringToFront();
    await observer.page.waitForFunction(published,null,{timeout:45000});
    const observerMs=Math.round(performance.now()-tapped);
    assert.equal(device.prompts.filter(prompt=>prompt.includes('Nhập lý do')).length,1);
    const transport=await page.evaluate(start=>window.__r15Sdk.transactions.slice(start),transactionStart);
    assert(transport.some(tx=>tx.reads===5&&tx.attempts===1));

    const quarter=sdk.doc(operatorDb,'clubs',club,'examObligations',period);
    const refs=[sdk.doc(operatorDb,'clubs',club,'transactions','r151-race'),
        sdk.doc(quarter,'participants','race'),sdk.doc(quarter,'cancellations','r151-race'),
        sdk.doc(operatorDb,'clubs',club,'settings','exam_export_checkpoint_r15')];
    const [receipt,claim,audit,checkpoint]=await Promise.all(refs.map(async ref=>(await sdk.getDocFromServer(ref)).data()));
    assert.equal(receipt.amount,fee);
    assert.equal(audit.profileId,'race');
    assert.equal(audit.receiptId,'r151-race');
    assert.deepEqual(receipt.examCancellationR15,audit);
    assert.deepEqual(claim.examCancellationR15,audit);
    assert.deepEqual(checkpoint,{schema:'exam-cancellation-checkpoint-v2',period,receiptId:'r151-race',at:audit.at});

    const readWorkbook=async (label,method)=>{
        const [download]=await Promise.all([observer.page.waitForEvent('download',{timeout:40000}),
            observer.page.evaluate(name=>window[name](),method)]);
        const data=fs.readFileSync(await download.path());
        fs.writeFileSync(path.join(path.dirname(output),label+'.xlsx'),data);
        const book=readXlsx.read(data,{type:'buffer'});
        return name=>readXlsx.utils.sheet_to_json(book.Sheets[name],{header:1,defval:''});
    };
    const roster=await readWorkbook('late-profile-roster','exportExamPaidList');
    const members=roster('DS_ToanBo').filter(line=>typeof line[0]==='number').map(line=>line[4]);
    assert.deepEqual(members,['VTF-DEMO-quick']);
    await observer.page.evaluate(()=>{
        window.openExcelExportModal();
        document.getElementById('excel_year').value='2026';
        document.getElementById('excel_periodType').value='quarter';
        window.updateExcelPeriodOptions();
        document.getElementById('excel_periodValue').value='4';
    });
    const finance=await readWorkbook('late-profile-finance','executeExcelExport');
    const records=finance('6. Ket Qua Thi Dai');
    const ids=label=>records.filter(line=>line.includes(label)).map(line=>[line[2],line[3]]);
    assert.deepEqual(ids('Đã nộp'),[['quick','r151-quick']]);
    assert.deepEqual(ids('Đã hủy ghi nhận'),[['race','r151-race']]);
    const summary=finance('1. Tong Quan');
    const money=label=>summary.find(line=>line[0]===label)?.[2];
    const active=money('THU LỆ PHÍ THI'),cash=money('THU TIỀN LỆ PHÍ THI');
    assert.deepEqual([active,cash],[250000,500000]);
    report('Bấm Hủy ngay trong tab, tab quan sát và XLSX khớp bốn tài liệu máy chủ',
        {width,ordinary,ackMs,writerMs,observerMs,transport,receipt,claim,audit,checkpoint,members,active,cash});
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
    const paidSection=page.locator('#examQuarterPaidSection');
    if (isR13A5) assert(await paidSection.isHidden());
    const stepPaidPage=step=>{
        const control=page.locator('#examPaidPages button[data-page-step="'+step+'"]');
        return isR13A5 ? control.evaluate(button=>button.click()) : control.tap();
    };
    await stepPaidPage(1);
    assert.notEqual((await state()).paidRows[0],profilePage.paidRows[0]);
    await stepPaidPage(-1);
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

    const beforeCancel=await state();
    const controlled=process.env.R151_DRAIN==='1';
    const beforeCancelReads=await stats(page);
    const paidBefore=await page.evaluate(()=>window.ExamRoster.getSelection().ids);
    if (controlled) await page.evaluate(()=>{
        window.__r151HoldPageResult=entry=>{
            if (entry.source!=='exam-period' || !entry.cursor) return;
            delete window.__r151HoldPageResult;
            window.__r151HeldResult={...entry};
            return new Promise(resolve=>{window.__r151ReleasePageResult=resolve;});
        };
        window.__r151HeldSelection=window.ExamRoster.getSelection();
    });
    const cancellationRow=isR13A5 ? row(page,'quick') : page.locator('#examQuarterPaidRoster [data-exam-profile-id="quick"]');
    await cancellationRow.getByRole('button',{name:'Hủy ghi nhận',exact:true}).tap();
    if (controlled) {
        await page.waitForFunction(()=>typeof window.__r151ReleasePageResult==='function');
        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.readFailure==='read-timeout',null,{timeout:30000});
        const partial=await page.evaluate(()=>{
            const view=window.FinanceService.getExamQuarterView();
            return {state:view.state,step:view.readFailureStep,waiting:view.sdkDraining,message:document.getElementById('examQuarterEvidenceStatus').textContent,
                selected:window.ExamRoster.getSelection().ids.length,oldSelectionAllowed:window.__r151HeldSelection.canUse(['quick','race']),
                record:window.__r151HeldResult};
        });
        assert.equal(partial.state,'PARTIAL');
        assert.equal(partial.waiting,true);
        assert.equal(partial.step,'exam-period/page');
        assert.equal(partial.selected,0);
        assert.equal(partial.oldSelectionAllowed,false);
        assert(await page.locator('#examPaidExport').isDisabled());
        assert(await page.locator('#selectPaidExamStudents').isDisabled());
        const blocked=await stats(page);
        await page.evaluate(()=>window.requestExamQuarterRefresh('test-before-sdk-drained',{refresh:true}));
        assert.deepEqual(await stats(page),blocked);
        proof.drainedPage={partial,beforeCancelReads,blocked};
        const hidden = process.env.R151_HIDDEN_RETRY;
        if (hidden) {
            await page.evaluate(()=>{
                window.__compatVisible=false;
                Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__compatVisible?'visible':'hidden'});
                document.dispatchEvent(new Event('visibilitychange'));
            });
        }
        await page.evaluate(()=>window.__r151ReleasePageResult());
        if (hidden) {
            await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.sdkDraining!==true);
            if (hidden==='red') await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
            else {
                // DOM visibility is controlled by the fixture. The raw SDK and emulator calls are real.
                await page.waitForTimeout(300);
            }
            const hiddenSdk=difference(blocked,await stats(page));
            if (hidden==='red') assert(hiddenSdk.queries>0);
            else assert.deepEqual(hiddenSdk,{queries:0,counts:0,points:0,sdkPoints:0,sdkQueries:0,listeners:0,tx:0});
            await page.evaluate(()=>{
                window.__compatVisible=true;
                document.dispatchEvent(new Event('visibilitychange'));
                delete document.visibilityState;
            });
            proof.drainedPage.hidden={variant:hidden,sdk:hiddenSdk};
        }
    }
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete
        && window.FinanceService.getExamQuarterView().ledger?.cancelledByProfile.quick,null,{timeout:45000});
    if (isR13A7) {
        await page.waitForFunction(()=>window.FinanceService.getExamAutoSelectReadiness().ready
            && !document.getElementById('selectPaidExamStudents').disabled);
        assert.equal((await state()).selected.length,0);
        assert.equal(await row(page,'quick').getAttribute('data-exam-payment-state'),'CANCELLED_REOPENED');
        assert(await page.evaluate(()=>window.selectPaidStudents()));
    }
    const selectedAfter=await state();
    assert.equal(selectedAfter.selected.length,count-2);
    assert(!selectedAfter.selected.includes('quick')&&selectedAfter.selected.includes('race'));
    assert.deepEqual(selectedAfter.selected,paidBefore.filter(id=>id!=='quick'));
    const quarter=sdk.doc(operatorDb,'clubs',club,'examObligations',period);
    const [claim,audit,receipt,checkpoint]=await Promise.all([
        sdk.getDocFromServer(sdk.doc(quarter,'participants','quick')),
        sdk.getDocFromServer(sdk.doc(quarter,'cancellations','r151-quick')),
        sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'transactions','r151-quick')),
        sdk.getDocFromServer(sdk.doc(operatorDb,'clubs',club,'settings','exam_export_checkpoint_r15')),
    ]);
    assert(audit.exists());
    assert.equal(receipt.data().amount,fee);
    assert.equal(audit.data().profileId,'quick');
    assert.equal(audit.data().receiptId,'r151-quick');
    if (isR13A5) assert.equal(claim.exists(),false);
    else assert.deepEqual(claim.data().examCancellationR15,audit.data());
    assert.deepEqual(receipt.data().examCancellationR15,audit.data());
    assert.deepEqual(checkpoint.data(),{schema:'exam-cancellation-checkpoint-v2',period,receiptId:'r151-quick',at:audit.data().at});
    report('Cancellation removes the correct ID from multi-page selection',{
        removed:'quick',stillSelected:'race',before:beforeCancel.selected.length,selectedCount:selectedAfter.selected.length,
        controlled,claimExists:claim.exists(),claim:claim.data(),audit:audit.data(),receipt:receipt.data(),sdk:difference(beforeCancelReads,await stats(page)),
    });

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
    } else if (scenario==='tail'||scenario==='full'||(scenario==='middle'&&observed.sources[0].rewinds === 1 && observed.verifiedComplete)) {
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
        assert.match(observed.evidence,/chưa tải đủ|chưa xác minh đủ/i);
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
            try {
                await page.waitForFunction(()=>window.__r151Reads.some(row=>row.kind==='query'&&row.finished));
                await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete,null,{timeout:45000});
            } finally {
                proof.shortPage.afterRelease=await page.evaluate(()=>({trace:window.__r151Reads,
                    state:window.FinanceService.getExamQuarterView()?.state,
                    failure:window.FinanceService.getExamQuarterView()?.readFailure}));
            }
            const calls=await page.evaluate(()=>window.__r151Reads.filter(row=>row.kind==='query'));
            assert(calls[0].finished<=calls[1].started);
            const firstPages=calls.filter(row=>row.source==='exam-period'&&row.cursor===null);
            assert.equal(firstPages.length,2);
            proof.shortPage.lateResponseDiscarded=true;
            proof.shortPage.recoveredAfterDrain=true;
            proof.shortPage.drain={awaited,singleRetry:true,firstPages};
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
    const receiptQuery=sdk.query(sdk.collection(operatorDb,'clubs',club,'transactions'),sdk.where('examPeriod','==',period));
    const idsOnServer=Array.from({length:paymentScenario?3:count},(_,i)=>'r151-'+idFor(i)).sort();
    if (process.env.R13A6_PROOF || paymentScenario) {
        proof.independentServerCount=(await sdk.getCountFromServer(receiptQuery)).data().count;
    } else {
        const complete=await sdk.getDocsFromServer(receiptQuery);
        assert.deepEqual(complete.docs.map(row=>row.id).sort(),idsOnServer);
        proof.independentServerCount=complete.size;
    }
    assert.equal(proof.independentServerCount,paymentScenario?3:count);
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking',
        '--disable-renderer-backgrounding','--disable-background-timer-throttling']});
    const origin=await serve(process.cwd());
    const endpoints=async page=>page.evaluate(()=>({project:window.__store.db.app.options.projectId,
        firestore:window.__store.db._getSettings().host,auth:window._fb_init.getAuth().emulatorConfig?.host}));
    if (mode==='transport') {
        await isolateBrowserSdk(origin,user,idsOnServer);
        proof.endpoints={project:projectId,firestore:firestoreAddress,auth:'127.0.0.1'};
    } else if (mode==='capacity') {
        const device=await enterFixture(origin,user,390);
        devices.push(device);
        proof.endpoints=await endpoints(device.page);
        await device.page.waitForFunction(()=>window.getProfilesListenerMetrics?.().authorityServerConfirmed);
        const stub=await setupMeasure(device.page,origin,0);
        const value=await measureOpen(device,'capacity',stub);
        assert.equal(value.sources[0].pages,12);
        assert.equal(value.complete,count===2399);
        assert.equal(value.sources[0].failure,count===2400?'page-limit':null);
        if (count===2399) {
            assert.equal(value.sources[0].documents,2399);
            const ids=await device.page.evaluate(()=>window.FinanceService.getExamQuarterView().ledger.receipts.map(row=>row.id).sort());
            assert.deepEqual(ids,idsOnServer);
        } else {
            assert(value.sources[0].documents<=2400);
            assert(value.sources[0].counts.every(serverCount=>serverCount===2400));
            assert(await device.page.locator('#examPaidExport').isDisabled());
        }
        report('FireStore SDK và Emulator đối chiếu biên 12 trang',{count,state:value.complete?'COMPLETE':'PARTIAL',sources:value.sources});
    } else if (mode==='coverage') {
        const device=await enterFixture(origin,user,390);
        devices.push(device);
        proof.endpoints=await endpoints(device.page);
        if (paymentScenario) await a7BrowserCase(device);
        else if (process.env.R13A6_PROOF) await a6BrowserCase(device,idsOnServer);
        else if (process.env.R15Q_SCENARIO==='account') await checkAccountChange(device,user);
        else await checkShortPage(device,idsOnServer);
    } else if (mode==='late') {
        const width=Number(process.env.R151_WIDTH || 320);
        const locked=process.env.R151_LATE_EXPECT==='locked';
        const device=await enterFixture(origin,user,width);
        const {page}=device;
        devices.push(device);
        await page.bringToFront();
        proof.endpoints=await endpoints(page);
        await openExam(device);
        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.issues
            .some(row=>row.reason==='CANONICAL_EXAM_PROFILE_UNAVAILABLE'));
        await page.waitForFunction(()=>window.__store.transactionCoverage?.pageServerComplete===true
            && window.getProfilesListenerMetrics?.().authorityServerConfirmed===true
            && (window.__r151ListenerPaths||[]).some(item=>item.path.endsWith('/adminNotifications')));
        assert.equal(await row(page,'quick').getByRole('button',{name:'Hủy ghi nhận',exact:true}).count(),0);
        const checkpointTrace=()=>page.evaluate(()=>window.__r151Reads.filter(entry=>entry.kind==='checkpoint'));
        const before=await stats(page);
        assert.equal((await checkpointTrace()).length,0);
        const inspect=()=>page.evaluate(()=>{
            const view=window.FinanceService.getExamQuarterView();
            return {period:view?.period,complete:view?.verifiedComplete,cancellationTrial:view?.cancellationTrial,
                issues:view?.ledger?.issues,checkpoint:window.FinanceService.getExamCancellationCheckpoint(),
                tab:window.getCurrentActiveTabId(),profileVersion:window.getProfilesListenerMetrics()?.authoritySnapshotVersion};
        });
        const initial=await inspect();
        assert.equal(initial.complete,false);
        assert(initial.issues.some(issue=>issue.reason==='CANONICAL_EXAM_PROFILE_UNAVAILABLE'));
        const hold=process.env.R151_LATE_HOLD_CHECKPOINT==='1';
        if (hold) await page.evaluate(()=>{
            const sdk=window._fb_init,read=sdk.getDocFromServer;
            sdk.getDocFromServer=async ref=>{
                const snapshot=await read(ref);
                if (ref.path.endsWith('/exam_export_checkpoint_r15')) await new Promise(resolve=>{
                    window.__releaseLateProfileCheckpoint=resolve;
                });
                return snapshot;
            };
        });
        await env.withSecurityRulesDisabled(ctx=>sdk.setDoc(sdk.doc(ctx.firestore(),'clubs',club,'profiles','race'),profileFor(1)));
        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
        const target=row(page,'race').getByRole('button',{name:'Hủy ghi nhận',exact:true});
        const history=page.locator('#examQuarterPaidRoster [data-exam-profile-id="race"]').getByRole('button',{name:'Hủy ghi nhận',exact:true});
        await target.waitFor({state:'visible'});
        await history.waitFor({state:'visible'});
        if (hold) {
            await page.waitForFunction(()=>typeof window.__releaseLateProfileCheckpoint==='function');
            assert.deepEqual([await target.isEnabled(),await history.isEnabled()],[false,false]);
            const pending=await inspect();
            assert.equal(pending.checkpoint.state,'checking');
            await env.withSecurityRulesDisabled(ctx=>sdk.updateDoc(sdk.doc(ctx.firestore(),'clubs',club,'profiles','quick'),
                {updatedAt:sdk.serverTimestamp()}));
            await page.waitForFunction(version=>window.getProfilesListenerMetrics().authoritySnapshotVersion>version,pending.profileVersion);
            assert.equal((await checkpointTrace()).length,1);
            assert.equal(device.prompts.length,0);
            proof.overlap={state:await inspect(),checkpointReads:(await checkpointTrace()).length,
                prompts:0,transactions:(await stats(page)).tx-before.tx};
            assert.equal(proof.overlap.transactions,0);
            await page.evaluate(()=>{
                const release=window.__releaseLateProfileCheckpoint;
                window.__releaseLateProfileCheckpoint=null;
                release();
            });
        }
        if (!locked) await page.waitForFunction(()=>{
            const selectors=['#examList','#examQuarterPaidRoster'];
            return selectors.every(root=>[...document.querySelectorAll(root+' [data-exam-profile-id="race"] button')]
                .some(button=>button.textContent==='Hủy ghi nhận'&&!button.disabled));
        });
        const late={...await inspect(),enabled:[await target.isEnabled(),await history.isEnabled()],
            checkpointReads:await checkpointTrace(),delta:difference(before,await stats(page))};
        proof.lateProjectionTrace={width,initial,late,listenerPaths:await page.evaluate(()=>window.__r151ListenerPaths)};
        assert.equal(late.tab,'exam');
        assert.equal(late.complete,true);
        assert.equal(late.cancellationTrial,true);
        assert(late.profileVersion>initial.profileVersion);
        assert.deepEqual(late.enabled,[!locked,!locked]);
        assert.equal(late.checkpoint.state,locked?'unchecked':'ready');
        assert.equal(late.checkpointReads.length,locked?0:1);
        assert.deepEqual(late.delta,{queries:0,counts:0,points:0,sdkPoints:locked?0:1,sdkQueries:0,listeners:0,tx:0});
        if (locked) {
            await page.evaluate(()=>window.switchTab('tx'));
            await page.waitForFunction(()=>window.getCurrentActiveTabId()==='tx');
            await openExam(device);
            await page.waitForFunction(()=>window.FinanceService.getExamCancellationCheckpoint().state==='ready'
                && [...document.querySelectorAll('#examQuarterPaidRoster [data-exam-profile-id="race"] button')]
                    .some(button=>button.textContent==='Hủy ghi nhận'&&!button.disabled));
            const reopened={...await inspect(),enabled:[await target.isEnabled(),await history.isEnabled()],
                checkpointReads:await checkpointTrace(),delta:difference(before,await stats(page))};
            assert.deepEqual(reopened.enabled,[true,true]);
            assert.equal(reopened.checkpointReads.length,1);
            assert.deepEqual(reopened.delta,{...late.delta,sdkPoints:1});
            proof.lateProjectionTrace.reopened=reopened;
        }
        report(locked?'Đối chứng phải mở lại tab mới mở hai nút Hủy':'Hồ sơ máy chủ đến muộn tự mở hai nút Hủy trong cùng tab',
            proof.lateProjectionTrace);
        if (!locked) await verifyLateProfileCancellation(device,origin,user,width);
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
            (proof.profileBoot ||= []).push({width,mobile:device.mobile,...await page.evaluate(()=>({
                readyToOpenAt:performance.now(),authReadyAt:window.__r151AuthReadyAt,trace:window.__r151ProfileTrace,
                callbacks:window.__r151ProfileCallbacks,
                listenerStarts:window.__r151ListenerPaths.filter(item=>item.path.endsWith('/profiles')),
                authority:window.getProfilesListenerMetrics?.(),userAgent:navigator.userAgent,viewport:[innerWidth,innerHeight],
            }))});
            const stub=await setupMeasure(page,origin,delay);
            let first=await measureOpen(device,'cold',stub);
            first.delayMs=delay;
            if (!first.complete && first.readFailure==='read-timeout' && process.env.R151_RECOVERY==='1') {
                proof.firstTimeout=first;
                await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete
                    && !!document.querySelector('#examQuarterPaidRoster [data-exam-receipt-id]'),null,{timeout:50000});
                const recovery=await page.evaluate(()=>{
                    const trace=window.__r151Trace;
                    const calls=(window.__r151Reads||[]).slice(trace.startedAtRead);
                    const retries=trace.triggers.filter(trigger=>trigger.options?.afterDrain===true);
                    const retryAt=retries[0]?.at ?? Infinity;
                    const again=calls.filter(call=>call.started>=retryAt);
                    const view=window.FinanceService.getExamQuarterView();
                    return {calls,queries:view.queries,verifiedComplete:view.verifiedComplete,count:view.ledger.count,
                        durationMs:performance.now()-trace.tap,retryAt,retries:retries.length,
                        profileRows:document.querySelectorAll('#examList [data-exam-profile-id]').length,
                        paidRows:document.querySelectorAll('#examQuarterPaidRoster [data-exam-receipt-id]').length,
                        sdk:{points:again.filter(call=>call.kind==='point').length,queries:again.filter(call=>call.kind==='query').length,
                             counts:again.filter(call=>call.kind==='count').length}};
                });
                assert.equal(recovery.count,count);
                assert.equal(recovery.retries,1);
                assert.equal(recovery.calls.filter(call=>call.kind==='query' && call.sdkFinished===undefined).length,0);
                const rawQueries=recovery.calls.filter(call=>call.kind==='query');
                assert(rawQueries.slice(1).every((call,index)=>call.sdkStarted>=rawQueries[index].sdkFinished));
                const original=recovery.calls.filter(call=>call.started<recovery.retryAt).at(-1);
                assert(original.finished<=recovery.retryAt);
                const totals=difference(first.sdk,first.sdk);
                for(const call of recovery.calls) {
                    if(call.kind==='point') totals.points++;
                    if(call.kind==='count') totals.counts++;
                    if(call.kind==='query') totals.queries++;
                }
                proof.automaticRecovery={...recovery,totals};
                first={...first,complete:true,registered:recovery.count,sources:recovery.queries,
                    profileRows:recovery.profileRows,paidRows:recovery.paidRows,
                    sdk:{...first.sdk,...recovery.sdk},calls:recovery.calls,verified:recovery.durationMs,recoveredAfterDrain:true};
                proof.measurements[0]=first;
            }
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
            if (process.env.R15Q_VERIFY_COUNTS==='1'||process.env.R15_R13A6_QUARTER_PROOF==='1') {
                assert.equal(first.sdk.counts,first.sources.reduce((n,s)=>n+s.countCalls,0));
                assert(first.sdk.counts>=2&&first.sdk.counts<=4);
            } else assert.equal(first.sdk.counts,0);
            const ids=await page.evaluate(()=>window.FinanceService.getExamQuarterView().ledger.receipts.map(row=>row.id).sort());
            assert.deepEqual(ids,idsOnServer);
            assert(sdkConcurrency(first.calls)<=1);
            first.peakSDK=sdkConcurrency(first.calls);
            if (await page.evaluate(()=>typeof window.FinanceService.getExamCancellationCheckpoint==='function')) {
                // Older runtimes read a cancellation checkpoint before painting the action.
                // The pinned R13-A5 runs that check inside cancellation; churn verifies its write.
                await page.waitForFunction(()=>Array.from(document.querySelectorAll('#examQuarterPaidRoster button'))
                    .some(button=>button.textContent==='Hủy ghi nhận' && !button.disabled),null,{timeout:14000});
                first.checkpoint=await page.evaluate(()=>({state:window.FinanceService.getExamCancellationCheckpoint().state,
                    tapToReadyMs:performance.now()-window.__r151Trace.tap,
                    reads:window.__r151Reads.filter(entry=>entry.kind==='checkpoint')}));
                assert.equal(first.checkpoint.reads.length,isR13A5?0:1);
                if (isR13A5) assert.equal(first.checkpoint.state,'unchecked');
            }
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
            warm.checkpoint=await page.evaluate(()=>({state:window.FinanceService.getExamCancellationCheckpoint?.().state,
                ready: Array.from(document.querySelectorAll('#examQuarterPaidRoster button'))
                    .some(button=>button.textContent==='Hủy ghi nhận'&&!button.disabled)}));
            if (process.env.R13A7_SCALE) await a7Scale(device);
            if (process.env.R151_MEASURE_XLSX==='1') {
                await measureWorkbook(page);
                if (isR13A7) {
                    // Paint the view replaced by the export's direct refresh before
                    // measuring render calls with unchanged inputs.
                    await page.evaluate(()=>{window.renderExamList();window.updateNextBeltPreview();});
                }
            }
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
