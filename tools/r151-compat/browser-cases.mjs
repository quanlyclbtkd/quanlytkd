// This fixture is appended to the pinned loopback Chromium harness.
const compatibilityVariant=process.env.R151_COMPAT;
assert(['red','green'].includes(compatibilityVariant));
const green=compatibilityVariant==='green';
const crossMonth=process.env.R151_CROSS_MONTH==='1';
const multiQuarter=green && crossMonth && process.env.R151_MULTI_QUARTER==='1';
const managedCutover=green && crossMonth && process.env.R151_MANAGED_CUTOVER==='1';
const { runtimeHash: compatibilityRuntimeHash } = await import('../v11r2/cutover.mjs');
const r14='4d5b965039e5bb478621c45f9c92cf06eb41e4e9586f94a0030bf7052fa4473d';
const rollbackRuntime=crossMonth ? '32247675cbd36aee3bc2e2faece0d0925badece501cbb922a9963f4c5527c776'
    : '2d925933fc046331bd7a2d84011ce9f1722184116bfa3cbecd416b02a003afbc';
const rollbackRoot=process.env.R151_ROLLBACK_ROOT;
assert.equal(process.env.R15_PREDECESSOR_SHA,r14);
assert.equal(compatibilityRuntimeHash(rollbackRoot),rollbackRuntime);
const records=['quick','similar','group-a','group-b','group-c'].map((id,i)=>({
    id, receipt:'compat-exam-'+id, member:'VTF-DEMO-'+id, amount:250000,
    displayName:i<2?'Demo Trùng Tên':`Demo Hồ sơ ${i}`, branch:i<3?'CS1':'CS2',
}));
const victim=records[0];
const revision='compat-active-q4';
const releasePath='/js/core/exam-export-release.json';
const devices=[];
let oldRoot=process.env.R15_PREDECESSOR;
Object.assign(proof,{variant:compatibilityVariant,runtimeSHA256:process.env.R15_RUNTIME_SHA,r14RuntimeSHA256:r14,
    rollbackRuntimeSHA256:rollbackRuntime,cutoverGate:'RELEASE_BLOCKED_STALE_EXPORT',workbooks:[]});

const ref = (...segments) => sdk.doc(operatorDb,'clubs',club,...segments);
const fixture=execute=>env.withSecurityRulesDisabled(ctx=>execute(sdk.doc(ctx.firestore(),'clubs',club)));
await fixture(async root=>{
    const db=root.firestore,batch=sdk.writeBatch(db);
    batch.set(root,{clubName:'Demo kiểm tương thích',accountStatus:'active',expiryDate:'2099-12-31',examEnabled:true,examCancellationR15:'test-only'});
    batch.set(sdk.doc(root,'settings','main_config'),{branchCount:2});
    if (green) batch.set(sdk.doc(root,'settings','exam_export_checkpoint_r15'),{
        schema:'exam-cancellation-checkpoint-v2',period:'',receiptId:'',at:sdk.serverTimestamp(),
    });
    batch.set(sdk.doc(root,'settings','general'),{examFee:250000});
    batch.set(sdk.doc(root,'examObligations',period),{schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
        period,phase:'ACTIVE',revision,historyDigest:'d'.repeat(64),unresolved:0,blockedProfiles:{}});
    if (multiQuarter) batch.set(sdk.doc(root,'examObligations','2026-Q3'),{
        schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
        period:'2026-Q3',phase:'ACTIVE',revision:'compat-active-q3',historyDigest:'e'.repeat(64),unresolved:0,blockedProfiles:{},
    });
    for(const row of records) {
        const month=crossMonth && row===victim ? '2026-10' : '2026-12';
        batch.set(sdk.doc(root,'profiles',row.id),{profileId:row.id,status:'active',displayName:row.displayName,belt:'Đai vàng - Cấp 7',
            memberId:row.member,branch:row.id==='similar' && process.env.R151_SYNC_SCOPE==='1' ? 'Mặc định' : row.branch,
            joinDate:'2026-10-01',tuitionFee:100000,paidUntil:'2026-12'});
        batch.set(sdk.doc(root,'transactions',row.receipt),encodeFinancialDocument({
            type:'Lệ phí thi',date:month+'-01',txMonth:month,accountingMonths:[month],primaryAccountingMonth:month,
            amount:row.amount,examAmount:row.amount,profileId:row.id,branch:row.branch,timestamp:Date.parse(month+'-01'),
            examTitle:'Thi Quý 4/2026',examPeriod:period,examWriteRevision:revision,
            currentBeltAtPayment:'Đai vàng - Cấp 7',examTargetBelt:'Đai xanh lá - Cấp 6',
        }));
        batch.set(sdk.doc(root,'examObligations',period,'participants',row.id),{
            receiptId:row.receipt,amount:row.amount,origin:'payment',authorityRevision:revision});
    }
    await batch.commit();
});

async function session(user,predecessor=false) {
    const info=await enter(origin,user,1280,{predecessor});
    devices.push(info);
    info.requests=[];
    info.downloads=[];
    info.page.on('request',request=>{ if(new URL(request.url()).origin===origin) info.requests.push(new URL(request.url()).pathname); });
    info.page.on('download',download=>info.downloads.push(download.suggestedFilename()));
    await info.page.bringToFront();
    await openExam(info);
    await info.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    if(crossMonth && !predecessor) await info.page.evaluate(()=>{
        const original=window._fb_init.getDocsFromServer;
        window.__syncAuditReads=[];
        window._fb_init.getDocsFromServer=async query=>{
            const name=query._query?.path?.canonicalString?.() || query.path;
            if(!name?.endsWith('/cancellations')) return original(query);
            const trace={name,cursor:null,limit:query._query?.limit,from:performance.now()};
            window.__syncAuditReads.push(trace);
            try {
                const result=await original(query);
                trace.size=result.size;
                trace.server=!result.metadata.fromCache&&!result.metadata.hasPendingWrites;
                return result;
            } finally { trace.done=performance.now(); }
        };
    });
    return info;
}

async function prepareExcel(page) {
    await page.evaluate(()=>{
        window.openExcelExportModal();
        document.getElementById('excel_year').value='2026';
        document.getElementById('excel_periodType').value='quarter';
        window.updateExcelPeriodOptions();
        document.getElementById('excel_periodValue').value='4';
    });
}

const exportsByKind={roster:'exportExamPaidList',finance:'executeExcelExport'};
async function invoke(info,kind) {
    if(kind==='finance') await prepareExcel(info.page);
    return info.page.evaluate(method=>window[method](),exportsByKind[kind]);
}

async function readExport(download,label,kind,expected) {
    const bytes=fs.readFileSync(await download.path());
    const filename=`${label}-${kind}.xlsx`;
    fs.writeFileSync(path.join(path.dirname(output),filename),bytes);
    const book=readXlsx.read(bytes,{type:'buffer'});
    const sheet=name=>readXlsx.utils.sheet_to_json(book.Sheets[name],{header:1,defval:''});
    const result={label,kind,filename,expected:expected.map(({id,receipt})=>({id,receipt}))};
    if(kind==='roster') {
        const exported=sheet('DS_ToanBo'), rows=exported.filter(row=>typeof row[0]==='number');
        assert.deepEqual(rows.map(row=>String(row[4])).sort(),expected.map(row=>row.member).sort());
        assert.equal(rows.filter(row=>row[1]==='Demo Trùng Tên').length,expected.filter(row=>row.displayName==='Demo Trùng Tên').length);
        assert(exported[2][0].includes((expected.length*250000).toLocaleString('vi-VN')));
        Object.assign(result,{rows:rows.length,summary:exported[2][0],memberIds:rows.map(row=>row[4])});
    } else {
        const exported=sheet('6. Ket Qua Thi Dai');
        const paid=exported.filter(row=>row.includes('Đã nộp'));
        const summary=sheet('1. Tong Quan');
        const total=label=>summary.find(row=>row[0]===label)?.[2];
        assert.equal(paid.length,expected.length);
        assert.deepEqual(paid.map(row=>row[2]).sort(),expected.map(row=>row.id).sort());
        assert.deepEqual(paid.map(row=>row[3]).sort(),expected.map(row=>row.receipt).sort());
        assert.equal(total('THU LỆ PHÍ THI'),expected.length*250000);
        assert.equal(total('THU TIỀN LỆ PHÍ THI'),1250000);
        Object.assign(result,{rows:paid.length,active:total('THU LỆ PHÍ THI'),cash:total('THU TIỀN LỆ PHÍ THI'),
            receiptIds:paid.map(row=>row[3]),profileIds:paid.map(row=>row[2]),
            cancellationRows:exported.filter(row=>row.includes('Đã hủy ghi nhận')).map(row=>({profileId:row[2],receiptId:row[3]}))});
    }
    proof.workbooks.push(result);
    return result;
}

async function download(info,label,kind,expected) {
    const start=performance.now();
    const [file]=await Promise.all([info.page.waitForEvent('download',{timeout:40000}),invoke(info,kind)]);
    const result=await readExport(file,label,kind,expected);
    result.elapsedMs=Math.round(performance.now()-start);
    return result;
}

async function holdCandidate(info,kind) {
    if(kind==='finance') await prepareExcel(info.page);
    const pending=info.page.evaluate(async({method,releasePath})=>{
        const fetchRelease=window.fetch.bind(window);
        let checks=0;
        window.fetch=async(request,...args)=>{
            const response=await fetchRelease(request,...args);
            if(new URL(request?.url || request,location.href).pathname!==releasePath || ++checks!==2) return response;
            // The browser has received the real response. Pause the export at
            // the asynchronous final validation before the caller can download.
            const descriptor=await response.json();
            await new Promise(resolve=>{window.__compatResumeFinalRelease=resolve;});
            return {ok:response.ok,json:async()=>descriptor};
        };
        try { await window[method](); return {checks}; }
        catch(error) { return {error:String(error?.code||error?.message||error),checks}; }
        finally { window.fetch=fetchRelease; }
    },{method:exportsByKind[kind],releasePath}).catch(error=>({error:String(error)}));
    await info.page.waitForFunction(()=>typeof window.__compatResumeFinalRelease==='function',{},{timeout:35000});
    return { async finish() {
        await info.page.evaluate(()=>window.__compatResumeFinalRelease());
        const result=await pending;
        assert.equal(result.error,undefined);
        return result.checks;
    }};
}

let origin;
try {
    const [viewUser,writerUser]=await Promise.all([register('r151-compat-reader'),register('r151-compat-writer')]);
    await fixture(async root=>{
        const batch=sdk.writeBatch(root.firestore);
        for(const user of [viewUser,writerUser]) batch.set(sdk.doc(root.firestore,'users',user.uid),{clubId:club,role:'admin',status:'active'});
        await batch.commit();
    });
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
    origin=await serve(process.cwd(),req=>req.headers['x-demo-r14-tab']==='yes' ? oldRoot : process.cwd());
    const legacy=await session(viewUser,true);
    await download(legacy,'r14-before','roster',records);
    await download(legacy,'r14-before','finance',records);
    await legacy.page.evaluate(async()=>{
        const original=window.XLSX.writeFile;
        window.XLSX.writeFile=(...args)=>{window.__compatPendingOldWorkbook=()=>original(...args);};
        try { await window.exportExamPaidList(); } finally { window.XLSX.writeFile=original; }
    });
    assert(await legacy.page.evaluate(()=>typeof window.__compatPendingOldWorkbook==='function'));
    const writer=await session(writerUser);
    const sameOrigin=new URL(legacy.page.url()).origin===new URL(writer.page.url()).origin;
    assert(sameOrigin);
    if (process.env.R151_SCOPE_ONLY==='1') {
        const selection=writer.page.locator('#filterBranch');
        const visible=await selection.isVisible();
        if (visible) await selection.selectOption('CS1');
        else await selection.evaluate(control=>{control.value='CS1';control.dispatchEvent(new Event('change',{bubbles:true}));});
        await writer.page.evaluate(()=>window.renderExamList());
        const roster=await writer.page.locator('#examList [data-exam-profile-id]').evaluateAll(rows=>rows.map(row=>row.dataset.examProfileId));
        const expected=records.filter(item=>item.branch==='CS1').map(item=>item.id);
        const filters=expected.length===roster.length && expected.every(id=>roster.includes(id));
        proof.branch={visible,selection:'CS1',actual:roster,expected,status:filters?'PASS':'EXISTING_LIMITATION'};
        if(process.env.R151_SYNC_SCOPE==='1') {
            const trace=await writer.page.evaluate(()=>{
                const branch=document.querySelector('#filterBranch'), belt=document.querySelector('#exam_filter_belt');
                const set=value=>{branch.value=value;branch.dispatchEvent(new Event('change',{bubbles:true}));};
                const before=window.__r15Sdk.serverQueryCalls;
                belt.value='Đai vàng - Cấp 7';
                const results=[];
                for(const code of ['CS1','CS2','all']) {
                    set(code);
                    window.ExamRoster.selectPaid();
                    const paid=window.ExamRoster.getSelection().ids;
                    window.ExamRoster.toggleAll(true);
                    const all=window.ExamRoster.getSelection().ids;
                    results.push({code,paid:paid.sort(),all:all.sort()});
                }
                set('CS1');window.ExamRoster.toggleAll(true);
                const intended=window.ExamRoster.getSelection();
                branch.value='CS2';
                const stalePassed=intended.canUse(intended.ids);
                set('CS1');
                return {results,stalePassed,newQuarterQueries:window.__r15Sdk.serverQueryCalls-before};
            });
            assert.equal(trace.newQuarterQueries,0);
            assert.equal(trace.stalePassed,!green);
            for(const {code,paid,all} of trace.results) {
                const ids=records.filter(row=>!green || code==='all' || code===row.branch).map(row=>row.id).sort();
                assert.deepEqual(paid,ids);
                assert.deepEqual(all,ids);
            }
            report('Lọc cơ sở, tự chọn đã nộp và chọn tất cả',{trace});
            if(green) {
                const readBelts=async()=>Object.fromEntries(await Promise.all(records.map(async row=>[row.id,
                    (await sdk.getDocFromServer(ref('profiles',row.id))).data().belt])));
                const sourceBelt='Đai vàng - Cấp 7';
                const before=await readBelts();
                const conflicts=await writer.page.evaluate(async()=>{
                    const branch=document.querySelector('#filterBranch'), month=document.querySelector('#filterMonth');
                    const store=window.__store, profile=store.profiles.quick;
                    const cases=[
                        ['branch',()=>{branch.value='CS2';}],
                        ['search',()=>{store._globalSearchTerm='Demo hồ sơ khác';}],
                        ['profile-transferred',()=>{profile.branch='CS2';}],
                        ['quarter',()=>{month.value='2027-01';}],
                    ];
                    const status=[];
                    for(const [label,change] of cases) {
                        branch.value='CS1';month.value='2026-12';store._globalSearchTerm='';profile.branch='CS1';
                        window.ExamRoster.toggleAll(true);
                        const original=window.confirm;
                        window.confirm=()=>{change();return true;};
                        try { await window.processBatchUpgrade(); }
                        finally { window.confirm=original; }
                        status.push(label);
                    }
                    branch.value='CS1';month.value='2026-12';store._globalSearchTerm='';profile.branch='CS1';
                    return status;
                });
                assert.deepEqual(await readBelts(),before);
                await writer.page.evaluate(async()=>{
                    document.querySelector('#filterBranch').value='CS1';
                    window.ExamRoster.toggleAll(true);
                    await window.processBatchUpgrade();
                });
                assert.deepEqual(await readBelts(),Object.fromEntries(records.map(row=>[row.id,
                    row.branch==='CS1'?'Đai xanh lá - Cấp 6':sourceBelt])));
                report('Chốt thăng đai từ chối ý định cũ và lệnh hợp lệ chỉ đổi đúng ba hồ sơ',{staleWrites:0,conflicts,committed:3});
            }
        }
        const workbook=await download(writer,'branch-sheets','roster',records);
        const raw=readXlsx.read(fs.readFileSync(path.join(path.dirname(output),workbook.filename)),{type:'buffer'});
        for (const branch of ['CS1','CS2']) {
            const name=raw.SheetNames.find(key=>key.startsWith(branch+'_'));
            assert(name);
            const members=readXlsx.utils.sheet_to_json(raw.Sheets[name],{header:1}).filter(row=>typeof row[0]==='number')
                .map(row=>row[4]).sort();
            assert.deepEqual(members,records.filter(row=>row.branch===branch).map(row=>row.member).sort());
        }
        report('Các sheet cơ sở của XLSX chứa đúng mã võ sinh',{branch:proof.branch,sheets:raw.SheetNames});
        if (green) {
            const reader=await session(viewUser);
            const held=await holdCandidate(reader,'roster');
            await reader.page.locator('#filterMonth').fill('2027-01');
            await reader.page.locator('#filterMonth').dispatchEvent('change');
            assert.equal(await held.finish(),2);
            assert.equal(reader.downloads.length,0);
            report('Đổi quý trong lúc chờ kết thúc xuất tạo 0 tệp',{downloads:0});
        }
        proof.status='PASS';
    } else {
    const pending=[];
    if(green || crossMonth) for(const kind of ['roster','finance']) {
        const reader=await session(viewUser);
        const version=await reader.page.evaluate(()=>window.FinanceService.getExamCancellationObservation());
        pending.push({reader,kind,version,held:await holdCandidate(reader,kind)});
    }
    let multi;
    if (multiQuarter) {
        const reader=await session(viewUser);
        await prepareExcel(reader.page);
        await reader.page.evaluate(()=>{
            document.getElementById('excel_periodType').value='half';
            window.updateExcelPeriodOptions();
            document.getElementById('excel_periodValue').value='2';
        });
        const done=reader.page.evaluate(async ()=>{
            const service=window.FinanceService, verify=service.verifyExamExportCancellations;
            const checks=[];
            window.__multiQuarterChecks=checks;
            service.verifyExamExportCancellations=async function(view,quarter,...args) {
                if (quarter==='2026-Q4') await new Promise(resolve=>{window.__resumeSecondQuarterAudit=resolve;});
                const result=await verify.call(service,view,quarter,...args);
                checks.push({quarter,status:result.status,checkedAt:result.checkedAt});
                return result;
            };
            try { await window.executeExcelExport(); return checks; }
            finally { service.verifyExamExportCancellations=verify; }
        });
        await reader.page.waitForFunction(()=>typeof window.__resumeSecondQuarterAudit==='function',null,{timeout:45000});
        const seen=await reader.page.evaluate(()=>window.__multiQuarterChecks);
        assert.deepEqual(seen.map(row=>[row.quarter,row.status]),[['2026-Q3','current']]);
        multi={reader,done};
    }
    await writer.page.bringToFront();
    const cancelStarted=performance.now();
    const applied=await writer.page.evaluate(({receipt,id})=>window.FinanceService.cancelExamPayment({receiptId:receipt,profileId:id,
        period:'2026-Q4',reason:'Demo kiểm tương thích sau khi ghi nhận'}),victim);
    assert.equal(applied.status,'CANCELLED');
    const cancelAcknowledged=performance.now();
    const active=records.slice(1);
    const [receipt,claimDoc,audit]=await Promise.all([
        sdk.getDocFromServer(ref('transactions',victim.receipt)),
        sdk.getDocFromServer(ref('examObligations',period,'participants',victim.id)),
        sdk.getDocFromServer(ref('examObligations',period,'cancellations',victim.receipt)),
    ]);
    assert.equal(receipt.data().amount,250000);
    assert.deepEqual(receipt.data().examCancellationR15,claimDoc.data().examCancellationR15);
    assert.deepEqual(audit.data(),receipt.data().examCancellationR15);
    if (multi) {
        await multi.reader.page.evaluate(()=>window.__resumeSecondQuarterAudit());
        const checks=await multi.done;
        assert.deepEqual(checks.map(row=>[row.quarter,row.status]),[['2026-Q3','current'],['2026-Q4','changed']]);
        assert.equal(multi.reader.downloads.length,0);
        report('Hủy Q4 sau audit Q3 và trước audit Q4 ngăn workbook nửa năm',{checks,downloads:0});
    }
    await writer.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete &&
        window.FinanceService.getExamQuarterView().ledger.count===4);
    proof.cancelTiming={callToAckMs:cancelAcknowledged-cancelStarted,ackToVerifiedViewMs:performance.now()-cancelAcknowledged};
    for(const {reader,kind,version,held} of pending) {
        if(!crossMonth) await reader.page.waitForFunction(expected=>window.FinanceService.getExamCancellationObservation()>expected,version);
        else {
            const state=await reader.page.evaluate(()=>({observation:window.FinanceService.getExamCancellationObservation(),
                month:document.querySelector('#filterMonth').value}));
            assert.deepEqual(state,{observation:version,month:'2026-12'});
        }
        const staleDownload=crossMonth && !green ? reader.page.waitForEvent('download') : null;
        assert.equal(await held.finish(),2);
        if(staleDownload) {
            const result=await readExport(await staleDownload,'october-cancel-stale',kind,records);
            report('Đầu vào xuất dữ liệu cũ sau Hủy tháng 10 trong tab tháng 12',{kind,downloads:1,result});
        } else {
            assert.equal(reader.downloads.length,0);
            const status=await reader.page.evaluate(()=>({toasts:window.__examTestToasts,audit:window.__syncAuditReads}));
            if(crossMonth) {
                assert(status.audit.some(read=>read.name.includes('/2026-Q4/')&&read.size===1&&read.limit===1&&read.server));
                assert(status.toasts.some(text=>/Dữ liệu kỳ thi đã thay đổi|vừa có phiếu hủy/iu.test(text)));
            } else assert(status.toasts.some(text=>text.includes('Vừa có phiếu hủy')));
            report('Ứng viên dừng workbook cũ',{kind,downloads:0,audit:status.audit});
        }
    }

    await legacy.page.bringToFront();
    const [oldDeferred]=await Promise.all([legacy.page.waitForEvent('download'),legacy.page.evaluate(()=>window.__compatPendingOldWorkbook())]);
    await readExport(oldDeferred,'r14-prepared-before-cancel','roster',records);
    await legacy.context.setOffline(true);
    const oldDownloads=legacy.downloads.length;
    await invoke(legacy,'roster');
    await invoke(legacy,'finance');
    assert.equal(legacy.downloads.length,oldDownloads);
    await legacy.context.setOffline(false);
    await legacy.page.bringToFront();
    await download(legacy,'r14-resumed-after-cancel','roster',records);
    await download(legacy,'r14-resumed-after-cancel','finance',records);
    assert(!legacy.requests.includes(releasePath));
    // The two runtime client policies coexist at one origin. Replay the old assets
    // in a newly loaded context, as happens with an outdated cached entry.
    const cachedLegacy=await session(viewUser,true);
    await download(cachedLegacy,'r14-old-assets','roster',records);
    if (!managedCutover) await cachedLegacy.context.close();
    report('R14 vẫn xuất danh sách cũ sau quay lại từ nền và nối mạng',{sameOrigin,offlineDownloads:0,oldCount:5,
        oldFee:1250000,serverReleaseChecks:0,configuredReader:'R14 exact runtime'});

    if(green) {
        for(const kind of ['roster','finance']) {
            const reader=await session(viewUser);
            let requests=0;
            const routeRelease=route=>++requests===2 ? route.fulfill({
                status:200,contentType:'application/json',body:'{"release":"demo-newer-on-origin","cancellationAware":true}',
            }) : route.continue();
            await reader.page.route(url=>url.pathname===releasePath,routeRelease);
            await invoke(reader,kind);
            assert.equal(requests,2);
            assert.equal(reader.downloads.length,0);
            assert((await reader.page.evaluate(()=>window.__examTestToasts)).some(text=>text.includes('Vui lòng tải lại trang')));
            await reader.context.close();
            report('Đổi phiên bản tại lần kiểm cuối chặn workbook ứng viên',{kind,downloads:0,versionReads:requests});
        }
    }
    oldRoot=process.cwd();
    let current;
    const currentRelease=JSON.parse(fs.readFileSync(path.join(process.cwd(),'public',releasePath.slice(1)),'utf8')).release;
    const reloadSession=async (info,label)=>{
        const started=performance.now();
        await info.page.bringToFront();
        await info.page.reload();
        await info.page.waitForFunction(()=>window.__verifiedAuthContextState?.ready&&window.__store?.profiles?.quick);
        await openExam(info);
        await info.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
        const verifiedAt=performance.now();
        const state=await info.page.evaluate(()=>({
            release:document.querySelector('meta[name="a9r18-exam-export-release"]')?.content,
            previousWorkbookCallable:typeof window.__compatPendingOldWorkbook==='function',
            profileCount:Object.keys(window.__store.profiles).length,
            activeCount:window.FinanceService.getExamQuarterView().ledger.count,
        }));
        assert.equal(state.previousWorkbookCallable,false);
        assert.equal(state.activeCount,4);
        if (green) assert.equal(state.release,currentRelease);
        const roster=await download(info,label,'roster',active);
        const finance=await download(info,label,'finance',active);
        return {label,...state,verifiedMs:Math.round(verifiedAt-started),bothWorkbooksMs:Math.round(performance.now()-started),roster,finance};
    };
    if (managedCutover) {
        await cachedLegacy.page.evaluate(async()=>{
            const write=window.XLSX.writeFile;
            window.XLSX.writeFile=(...args)=>{window.__compatPendingOldWorkbook=()=>write(...args);};
            try { await window.exportExamPaidList(); } finally { window.XLSX.writeFile=write; }
        });
        await cachedLegacy.context.setOffline(true);
        const offlineBefore=await cachedLegacy.page.evaluate(()=>({online:navigator.onLine,
            previousWorkbookCallable:typeof window.__compatPendingOldWorkbook==='function'}));
        assert.deepEqual(offlineBefore,{online:false,previousWorkbookCallable:true});
        const first=await reloadSession(legacy,'compat-reloaded-current');
        assert.deepEqual(await cachedLegacy.page.evaluate(()=>({online:navigator.onLine,
            previousWorkbookCallable:typeof window.__compatPendingOldWorkbook==='function'})),offlineBefore);
        await cachedLegacy.context.setOffline(false);
        const second=await reloadSession(cachedLegacy,'compat-offline-return-reloaded');
        assert.deepEqual(second.finance.cancellationRows,first.finance.cancellationRows);
        proof.managedCutover={enrolled:2,confirmed:2,offlineBefore,status:'PASS_FIXTURE',
            uncontrolledSessions:'RELEASE_BLOCKED_STALE_EXPORT',sessions:[first,second]};
        report('Hai phiên trong danh sách thử đổi build bằng tải lại và làm mất hàm ghi XLSX cũ',proof.managedCutover);
        current=first.finance;
        await cachedLegacy.context.close();
    } else current=(await reloadSession(legacy,'compat-reloaded-current')).finance;
    assert.deepEqual(current.cancellationRows,[{profileId:victim.id,receiptId:victim.receipt}]);

    if(green && crossMonth && process.env.R151_AUDIT_OFFLINE_FIXTURE==='1') {
        const reader=await session(viewUser);
        await reader.page.evaluate(()=>{
            const initial=window._fb_init.getDocsFromServer;
            window._fb_init.getDocsFromServer=(query)=>{
                if(query._query?.path?.canonicalString?.().endsWith('/cancellations')) {
                    throw Object.assign(new Error('Injected audit read outage'),{code:'unavailable'});
                }
                return initial(query);
            };
        });
        await invoke(reader,'roster');
        assert.equal(reader.downloads.length,0);
        assert((await reader.page.evaluate(()=>window.__examTestToasts)).some(text=>text.includes('Chưa đối chiếu được lịch sử Hủy')));
        const [file]=await Promise.all([reader.page.waitForEvent('download'),invoke(reader,'finance')]);
        const book=readXlsx.read(fs.readFileSync(await file.path()),{type:'buffer'});
        const totals=readXlsx.utils.sheet_to_json(book.Sheets['1. Tong Quan'],{header:1});
        const exam=readXlsx.utils.sheet_to_json(book.Sheets['6. Ket Qua Thi Dai'],{header:1});
        assert.equal(totals.find(row=>row[0]==='THU TIỀN LỆ PHÍ THI')?.[2],1250000);
        assert(!exam.some(row=>row.includes('Đã nộp')));
        const observed=await reader.page.evaluate(()=>window.__reportsModuleMetrics.examFinalEvidence);
        assert.deepEqual(observed.map(row=>[row.period,row.status,row.reads]),[['2026-Q4','unavailable',1]]);
        report('Audit mất kết nối giữ số tiền ghi sổ và ghi rõ kỳ thi thiếu chứng cứ',{staleRosterFiles:0,
            integratedDownloads:reader.downloads.length,examAudit:observed});
        await reader.context.close();
    }

    await fixture(root=>sdk.updateDoc(root,{examCancellationR15:sdk.deleteField()}));
    oldRoot=rollbackRoot;
    const compatibleRollback=await session(viewUser,true);
    assert.equal(await compatibleRollback.page.evaluate(()=>window.FinanceService.getExamQuarterView().cancellationTrial),false);
    const blocked=await compatibleRollback.page.evaluate(async row=>{
        try { await window.FinanceService.cancelExamPayment({receiptId:row.receipt,profileId:row.id,period:'2026-Q4',reason:'Demo giữ khóa'}); }
        catch(error) { return error.code; }
    },records[1]);
    assert.equal(blocked,'exam/cancel-evidence-required');
    await download(compatibleRollback,'rollback-cancel-locked','roster',active);
    const reverted=await download(compatibleRollback,'rollback-cancel-locked','finance',active);
    assert.deepEqual(reverted.cancellationRows,current.cancellationRows);
    const audits=await sdk.getDocsFromServer(sdk.collection(ref('examObligations',period),'cancellations'));
    assert.equal(audits.size,1);
    report('Quay lui về runtime đọc được marker và khóa Hủy mới',{active:1000000,cash:1250000,cancelled:1,
        rollbackRuntime,role:'admin',closedReason:blocked});
    proof.status='PASS';
    }
} catch(error) {
    proof.status='FAIL';proof.failure=String(error.stack||error);
    for(const {page} of devices) {
        try { (proof.diagnostics ||= []).push(await page.evaluate(()=>({label:window.FinanceService?.getExamQuarterView()?.label,
            toasts:window.__examTestToasts,role:window.__verifiedAuthContextState?.role}))); } catch {}
    }
    process.exitCode=1;
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
