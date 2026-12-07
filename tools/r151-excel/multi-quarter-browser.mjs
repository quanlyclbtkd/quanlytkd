// App and Rules run unchanged inside the loopback Chromium fixture.
const expectation=process.env.R151_EXCEL_MULTI;
assert(['red','green'].includes(expectation));
const scenario=process.env.R151_EXCEL_SCENARIO || 'earlier';
const mixed=scenario.startsWith('mixed-');
const checkpointSchema='exam-cancellation-checkpoint-v2';
const lateReceipt={id:'similar',receipt:'demo-q4-1',period:'2026-Q4',booking:'2026-10',amount:250000};
const earlyReceipt={id:'quick',receipt:'demo-q3',period:'2026-Q3',booking:'2026-07',amount:250000};
const records=[earlyReceipt,lateReceipt,...['group-a','group-b','group-c','fourth'].map((id,i)=>({
    id,receipt:'demo-q4-'+(i+2),period:'2026-Q4',booking:'2026-12',amount:250000,
}))];
const devices=[];
const timingBase=performance.now();
const now=()=>Math.round(performance.now()-timingBase);
const traces=[];
const operatorRef=(...pieces)=>sdk.doc(operatorDb,'clubs',club,...pieces);
const checkpointRef=operatorRef('settings','exam_export_checkpoint_r15');
const oldRuntime='39039976c31e8680fef8ade9b867f4b94450cfc1a670ee891e1e7a2f11d115bc';
Object.assign(proof,{runtimeSHA256:process.env.R15_RUNTIME_SHA,expectation,scenario,workbooks:[],traces});
if(expectation==='red') assert.equal(proof.runtimeSHA256,mixed
    ? '3725f87f7a3a49eda650a5d1d1bbf7f4ae9c1c17528b98311001ebdc8fe73204' : oldRuntime);
if(mixed) {
    assert.equal(process.env.R15_PREDECESSOR_SHA,oldRuntime);
    proof.writerRuntimeSHA256=oldRuntime;
}
const money=(summary,name)=>summary.find(row=>row[0]===name)?.[2];

const authority=(period)=>({
    schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',period,phase:'ACTIVE',
    revision:'demo-authority-'+period,historyDigest:'1'.repeat(64),unresolved:0,blockedProfiles:{},
});

async function seed(...users) {
    await env.withSecurityRulesDisabled(async c=>{
        const db=c.firestore(),root=sdk.doc(db,'clubs',club),batch=sdk.writeBatch(db);
        batch.set(root,{clubName:'Demo Excel hai quý',accountStatus:'active',expiryDate:'2099-12-31',
            examEnabled:true,examCancellationR15:'test-only'});
        for(const {uid} of users) batch.set(sdk.doc(db,'users',uid),{role:'admin',clubId:club,status:'active'});
        batch.set(sdk.doc(root,'settings','main_config'),{branchCount:2});
        batch.set(sdk.doc(root,'settings','general'),{examFee:250000});
        if(expectation==='green' && !['mixed-absent','mixed-v1'].includes(scenario)) {
            batch.set(sdk.doc(root,'settings','exam_export_checkpoint_r15'),{
                schema:checkpointSchema,period:'',receiptId:'',at:sdk.serverTimestamp(),
            });
        } else if(scenario==='mixed-v1') {
            batch.set(sdk.doc(root,'settings','exam_export_checkpoint_r15'),{
                schema:'exam-cancellation-checkpoint-v1',period:lateReceipt.period,receiptId:lateReceipt.receipt,at:sdk.serverTimestamp(),
            });
        }
        for(const period of ['2026-Q1','2026-Q2','2026-Q3','2026-Q4'])
            batch.set(sdk.doc(root,'examObligations',period),authority(period));
        for(const row of records) {
            const date=row.booking+'-02';
            batch.set(sdk.doc(root,'profiles',row.id),{profileId:row.id,displayName:'Võ sinh demo '+row.id,
                memberId:'DEMO-'+row.id,branch:'CS1',status:'active',tuitionFee:100000,
                belt:'Đai vàng - Cấp 7',joinDate:'2026-06-01',paidUntil:'2026-12'});
            batch.set(sdk.doc(root,'transactions',row.receipt),encodeFinancialDocument({
                type:'Lệ phí thi',amount:row.amount,examAmount:row.amount,profileId:row.id,branch:'CS1',
                date,txMonth:row.booking,accountingMonths:[row.booking],primaryAccountingMonth:row.booking,
                timestamp:Date.parse(date),examTitle:'Thi Quý '+row.period.at(-1)+'/2026',
                examPeriod:row.period,examWriteRevision:authority(row.period).revision,
                currentBeltAtPayment:'Đai vàng - Cấp 7',examTargetBelt:'Đai xanh lá - Cấp 6',
            }));
            batch.set(sdk.doc(root,'examObligations',row.period,'participants',row.id),{
                receiptId:row.receipt,amount:row.amount,origin:'payment',authorityRevision:authority(row.period).revision,
            });
        }
        await batch.commit();
    });
}

async function setup(user,month,predecessor=false) {
    const info=await enter(origin,user,1280,{predecessor});
    devices.push(info);
    info.downloads=[];
    info.page.on('download',file=>info.downloads.push(file));
    await info.page.bringToFront();
    await openExam(info);
    if(month!=='2026-12') await changeMonth(info.page,month);
    await info.page.waitForFunction(period=>window.FinanceService.getExamQuarterView()?.period===period
        && window.FinanceService.getExamQuarterView().verifiedComplete===true,
    month==='2026-12'?'2026-Q4':'2026-Q3',{timeout:36000});
    return info;
}

async function prepare(info,kind='half') {
    await info.page.evaluate(async type=>{
        await window.openExcelExportModal();
        document.getElementById('excel_year').value='2026';
        document.getElementById('excel_periodType').value=type;
        window.updateExcelPeriodOptions();
        document.getElementById('excel_periodValue').value=type==='half'?'2':'1';
    },kind);
}

const capture=async info=>info.page.evaluate(()=>({
    status:window.__reportsModuleMetrics?.lastError,code:window.__reportsModuleMetrics?.lastErrorCode,
    messages:window.__examTestToasts?.slice(-5),quarters:window.__multiQuarterChecks,
    observation:window.FinanceService?.getExamCancellationObservation?.(),
    scope:document.getElementById('filterMonth')?.value,metrics:window.__reportsModuleMetrics?.examExportCheckpoint,
    sdk:window.__r15Sdk,
}));

async function parseFile(download,label) {
    const bytes=fs.readFileSync(await download.path());
    const filename=label+'.xlsx';
    fs.writeFileSync(path.join(path.dirname(output),filename),bytes);
    const book=readXlsx.read(bytes,{type:'buffer'});
    const rows=name=>readXlsx.utils.sheet_to_json(book.Sheets[name],{header:1,defval:''});
    const summary=rows('1. Tong Quan'), exam=rows('6. Ket Qua Thi Dai');
    const paid=exam.filter(row=>row[7]==='Đã nộp');
    const cancelled=exam.filter(row=>row[7]==='Đã hủy ghi nhận');
    const result={filename,bytes:bytes.length,active:money(summary,'THU LỆ PHÍ THI'),
        cash:money(summary,'THU TIỀN LỆ PHÍ THI'),originalQuarter3:exam.find(row=>row[3]===earlyReceipt.receipt)?.[7],
        paid:paid.map(row=>[row[0],row[2],row[3],row[8]]),
        cancelled:cancelled.map(row=>[row[0],row[2],row[3],row[8]]),
        notes:exam.filter(row=>/Mốc|đối chiếu|xác minh/i.test(String(row[0]||'')+' '+String(row[1]||''))).slice(-9)};
    proof.workbooks.push(result);
    return result;
}

async function cancel(info,row,expected='CANCELLED') {
    await info.page.bringToFront();
    const result=await info.page.evaluate(({receipt,id,period})=>window.FinanceService.cancelExamPayment({
        receiptId:receipt, profileId:id,period,reason:'Demo đối chiếu Excel',
    }),row);
    assert.equal(result.status,expected);
    const [receipt,claim,audit]=await Promise.all([
        operatorRef('transactions',row.receipt),operatorRef('examObligations',row.period,'participants',row.id),
        operatorRef('examObligations',row.period,'cancellations',row.receipt),
    ].map(ref=>sdk.getDocFromServer(ref)));
    assert.equal(receipt.data().amount,250000);
    assert.deepEqual(receipt.data().examCancellationR15,claim.data().examCancellationR15);
    assert.deepEqual(receipt.data().examCancellationR15,audit.data());
    traces.push({when:now(),phase:'server-cancellation',quarter:row.period,receipt:row.receipt,status:result.status,
        recoveredAck:result.recoveredAck||false,audit:true,amount:receipt.data().amount});
    return result;
}

async function checkpoint() {
    const snap=await sdk.getDocFromServer(checkpointRef);
    return snap.exists() ? snap.data() : null;
}

async function assertCheckpoint(row) {
    const data=await checkpoint();
    const audit=await sdk.getDocFromServer(operatorRef('examObligations',row.period,'cancellations',row.receipt));
    assert.deepEqual(data,{schema:checkpointSchema,period:row.period,receiptId:row.receipt,at:audit.data().at});
    return data;
}

async function startBetweenAudits(reader) {
    await prepare(reader);
    const build=reader.page.evaluate(async ()=>{
        const service=window.FinanceService,native=service.verifyExamExportCancellations;
        const checks=[];
        delete window.__releaseQuarter4;
        window.__multiQuarterChecks=checks;
        service.verifyExamExportCancellations=async function(view,quarter,...args) {
            if (quarter==='2026-Q4') await new Promise(resolve=>{window.__releaseQuarter4=resolve;});
            const value=await native.call(service,view,quarter,...args);
            checks.push({quarter,status:value.status,at:performance.now()});
            return value;
        };
        try { await window.executeExcelExport(); return {checks}; }
        catch(error) { return {checks,error:error.code||error.message}; }
        finally {
            service.verifyExamExportCancellations=native;
            delete window.__releaseQuarter4;
        }
    });
    await reader.page.waitForFunction(()=>typeof window.__releaseQuarter4==='function',null,{timeout:45000});
    const parked=await capture(reader);
    assert.deepEqual(parked.quarters.map(({quarter,status})=>[quarter,status]),[['2026-Q3','current']]);
    traces.push({when:now(),phase:'Q3 current and Q4 parked',scope:parked.scope,observation:parked.observation});
    return { parked, build };
}

async function startAtFinalCheckpoint(reader,afterRead) {
    await prepare(reader);
    const build=reader.page.evaluate(async afterRead=>{
        const service=window.FinanceService,read=service.readExamExportCheckpoint;
        let calls=0;
        service.readExamExportCheckpoint=async function(...args) {
            if (++calls!==2) return read.apply(service,args);
            const stamp=afterRead ? await read.apply(service,args) : null;
            await new Promise(resolve=>{window.__releaseFinalCheckpoint=resolve;});
            return stamp ?? read.apply(service,args);
        };
        try { await window.executeExcelExport(); return calls; }
        finally { service.readExamExportCheckpoint=read; }
    },afterRead);
    await reader.page.waitForFunction(()=>typeof window.__releaseFinalCheckpoint==='function',null,{timeout:45000});
    traces.push({when:now(),phase:afterRead?'after-final-server-read':'before-final-server-read'});
    return { build };
}

async function exportFile(reader,type,label) {
    await prepare(reader,type);
    const [file]=await Promise.all([
        reader.page.waitForEvent('download',{timeout:40000}),
        reader.page.evaluate(()=>window.executeExcelExport()),
    ]);
    return parseFile(file,label);
}

async function withholdQuarterAudit(info) {
    await info.page.evaluate(()=>{
        const sdk=window._fb_init,native=sdk.getDocsFromServer;
        sdk.getDocsFromServer=async query=>{
            const result=await native(query), name=query._query?.path?.canonicalString?.() || query.path;
            if (name?.endsWith('/2026-Q3/cancellations'))
                return { docs:result.docs,size:result.size,metadata:{fromCache:false,hasPendingWrites:true} };
            return result;
        };
    });
}

async function mixedCase(readerUser,writerUser) {
    const present=scenario==='mixed-present', red=expectation==='red';
    if (present) {
        const creator=await setup(readerUser,'2026-12');
        await cancel(creator,lateReceipt);
        if(!red) await assertCheckpoint(lateReceipt);
        await creator.context.close();
    }
    const retained=await checkpoint();
    assert.equal(!!retained,scenario!=='mixed-absent');
    const writer=await setup(writerUser,'2026-09',true);
    const reader=await setup(readerUser,'2026-12');
    const observation=(await capture(reader)).observation;
    const staged=red || present ? await startBetweenAudits(reader) : null;
    if (red) {
        await cancel(writer,earlyReceipt);
    } else {
        const code=await writer.page.evaluate(async row=>{
            try {
                return (await window.FinanceService.cancelExamPayment({receiptId:row.receipt,profileId:row.id,
                    period:row.period,reason:'Demo kiểm phiên Kho'})).status;
            } catch(error) { return error.code; }
        },earlyReceipt);
        assert.equal(code,'permission-denied');
        const [receipt,claim,audit]=await Promise.all([
            operatorRef('transactions',earlyReceipt.receipt),
            operatorRef('examObligations',earlyReceipt.period,'participants',earlyReceipt.id),
            operatorRef('examObligations',earlyReceipt.period,'cancellations',earlyReceipt.receipt),
        ].map(ref=>sdk.getDocFromServer(ref)));
        assert.equal(receipt.data().amount,250000);
        assert.equal(receipt.data().examCancellationR15,undefined);
        assert.equal(claim.data().examCancellationR15,undefined);
        assert.equal(audit.exists(),false);
        report('Writer Kho bị Rules từ chối, phiếu, claim, audit và mốc giữ nguyên',{code,receipt:earlyReceipt.receipt});
    }
    assert.deepEqual(await checkpoint(),retained);
    assert.equal((await capture(reader)).observation,observation);
    let data;
    if (staged) {
        const download=reader.page.waitForEvent('download',{timeout:28000});
        await reader.page.evaluate(()=>window.__releaseQuarter4());
        const result=await staged.build;
        assert.equal(result.error,undefined);
        assert.deepEqual(result.checks.map(({quarter,status})=>[quarter,status]),[['2026-Q3','current'],['2026-Q4','current']]);
        data=await parseFile(await download,red?'mixed-xuat-cu':'mixed-xuat-da-giu');
        assert.deepEqual([data.originalQuarter3,data.active,data.cash],['Đã nộp',present?1250000:1500000,1500000]);
        assert.equal((await capture(reader)).metrics.filter(row=>row.finishedAt!==undefined).length,2);
        report(red?'Đối chứng chạy lẫn vẫn tải file cũ với mốc không đổi':'File vẫn đúng vì lệnh Hủy cũ bị từ chối',
            {checkpoint:retained,data});
    } else {
        data=await exportFile(reader,'half','mixed-chua-xac-minh');
        assert.equal(data.cash,1500000);
        assert.equal(data.paid.length,0);
        assert.equal(data.active,'Chưa xác minh đủ quý');
        report('Mốc thiếu hoặc v1 giữ tiền sổ và phần Thi đai chưa đối soát',{checkpoint:retained,data});
    }
    if (red || present) {
        if (!red) {
            const updated=await setup(writerUser,'2026-09');
            await cancel(updated,earlyReceipt);
            await assertCheckpoint(earlyReceipt);
        }
        const fresh=await setup(readerUser,'2026-12');
        for(const type of ['half','year']) {
            const checked=await exportFile(fresh,type,'mixed-da-xac-minh-'+type);
            assert.deepEqual([checked.originalQuarter3,checked.active,checked.cash],
                ['Đã hủy ghi nhận',present?1000000:1250000,1500000]);
            assert.equal(checked.cancelled.length,present?2:1);
            report('Xuất lại theo dữ liệu đã đối chiếu đến mốc',{type,checked});
        }
    }
}

let origin;
try {
    const [readerUser,writerUser]=await Promise.all([register('demo-excel-reader'),register('demo-excel-writer')]);
    await seed(readerUser,writerUser);
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    origin=await serve(process.cwd(),req=>mixed && req.headers['x-demo-r14-tab']==='yes'
        ? process.env.R15_PREDECESSOR : process.cwd());
    if (mixed) {
        await mixedCase(readerUser,writerUser);
    } else {
    const writer=await setup(writerUser,scenario==='later'?'2026-12':'2026-09');
    const reader=await setup(readerUser,'2026-12');
    const initial=await capture(reader);
    assert.equal(initial.scope,'2026-12');
    if (scenario==='partial') {
        await withholdQuarterAudit(reader);
        const data=await exportFile(reader,'half','audit-q3-pending');
        assert.equal(data.cash,1500000);
        assert.equal(data.active,'Chưa xác minh đủ quý');
        assert.equal(data.paid.length,5);
        assert(data.notes.some(row=>row[0]==='2026-Q3'&&row[1]==='Chưa xác minh đủ dữ liệu kỳ thi'));
        await withholdQuarterAudit(writer);
        await writer.page.evaluate(()=>window.exportExamPaidList());
        assert.equal(writer.downloads.length,0);
        report('Audit Q3 pending giữ tiền sổ, loại phí Q3 và khóa danh sách thi',{data,rosterDownloads:0});
    } else if (scenario==='both' || scenario==='after') {
        const after=scenario==='after';
        const second=after ? null : await setup(writerUser,'2026-12');
        const {build}=await startAtFinalCheckpoint(reader,after);
        if (after) {
            await cancel(writer,earlyReceipt);
            await assertCheckpoint(earlyReceipt);
            const download=reader.page.waitForEvent('download',{timeout:30000});
            await reader.page.evaluate(()=>window.__releaseFinalCheckpoint());
            assert.equal(await build,2);
            const data=await parseFile(await download,'tai-moc-truoc-huy');
            assert.deepEqual([data.active,data.cash,data.originalQuarter3],[1500000,1500000,'Đã nộp']);
            assert(data.notes.some(row=>row[0]==='Mốc đối soát Hủy'&&row[1]==='Đã mở đối soát · chưa có Hủy theo mốc này'));
            assert(data.notes.some(row=>row[0].startsWith('Nhận xác nhận mốc')&&row[1]));
            const retry=await setup(readerUser,'2026-12');
            const corrected=await exportFile(retry,'half','sau-moc-huy');
            assert.deepEqual([corrected.active,corrected.cash],[1250000,1500000]);
            assert(corrected.notes.some(row=>row[1]==='2026-Q3/demo-q3'));
            report('Hủy sau phản hồi mốc giữ workbook theo mốc đã in',{data,corrected});
        } else {
            await Promise.all([cancel(writer,earlyReceipt),cancel(second,lateReceipt)]);
            const last=await checkpoint();
            const lastRow=records.find(row=>row.receipt===last?.receiptId);
            assert([earlyReceipt,lateReceipt].includes(lastRow));
            await assertCheckpoint(lastRow);
            await reader.page.evaluate(()=>window.__releaseFinalCheckpoint());
            assert.equal(await build,2);
            assert.equal(reader.downloads.length,0);
            const stopped=await capture(reader);
            assert.equal(stopped.code,'reports/exam-checkpoint-changed');
            const retry=await setup(readerUser,'2026-12');
            const data=await exportFile(retry,'year','hai-quy-da-huy');
            assert.deepEqual([data.active,data.cash],[1000000,1500000]);
            assert.equal(data.cancelled.length,2);
            report('Hai lệnh Hủy đồng thời ở hai quý đổi mốc và chặn file cũ',{downloads:0,stopped,data});
        }
    } else if (scenario==='scope') {
        for (const change of ['filterMonth','excel_year','filterBranch']) {
            const {build}=await startBetweenAudits(reader);
            await reader.page.evaluate(id=>{
                const input=document.getElementById(id);
                const old=input.value;
                input.value=id==='filterMonth'?'2027-01':id==='excel_year'?'2027':'CS2';
                window.__releaseQuarter4();
                window.__restoreSelection=()=>{input.value=old;};
            },change);
            await build;
            assert.equal(reader.downloads.length,0);
            const stopped=await capture(reader);
            assert.equal(stopped.code,'reports/stale-context');
            await reader.page.evaluate(()=>window.__restoreSelection());
            report('Đổi phạm vi trong lúc audit chặn tải',{change,downloads:0,code:stopped.code});
        }
        const other=await register('demo-excel-other-club');
        const otherClub='demo-excel-other-club';
        await env.withSecurityRulesDisabled(async context=>{
            const db=context.firestore(), root=sdk.doc(db,'clubs',otherClub), batch=sdk.writeBatch(db);
            batch.set(root,{clubName:'Demo CLB khác',accountStatus:'active',expiryDate:'2099-12-31'});
            batch.set(sdk.doc(db,'users',other.uid),{role:'admin',clubId:otherClub,status:'active'});
            batch.set(sdk.doc(root,'settings','main_config'),{branchCount:1});
            batch.set(sdk.doc(root,'profiles','quick'),{profileId:'quick',displayName:'Demo hồ sơ CLB khác',
                status:'active',branch:'CS1',paidUntil:'2026-12'});
            await batch.commit();
        });
        const {build}=await startBetweenAudits(reader);
        await reader.page.evaluate(async ({email,password})=>{
            const sdk=window._fb_init, auth=sdk.getAuth();
            await sdk.signOut(auth);
            await sdk.signInWithEmailAndPassword(auth,email,password);
        },{email:other.email,password});
        await reader.page.waitForFunction(club=>window.__verifiedAuthContextState?.ready && window.__store?.clubId===club,otherClub);
        await reader.page.evaluate(()=>window.__releaseQuarter4());
        await build;
        assert.equal(reader.downloads.length,0);
        const stopped=await capture(reader);
        assert.equal(stopped.code,'reports/stale-context');
        report('Đổi tài khoản sang CLB khác bằng Auth Emulator trong lúc audit chặn tải',{downloads:0,code:stopped.code});
    } else {
    const {build}=await startBetweenAudits(reader);
    const row=scenario==='later'?lateReceipt:earlyReceipt;
    if (scenario==='ack') await writer.page.evaluate(()=>{
        const sdk=window._fb_init,native=sdk.runTransaction;
        sdk.runTransaction=(...args)=>native(...args).then(result=>{
            if (result?.status==='CANCELLED') {
                sdk.runTransaction=native;
                throw Object.assign(Error('Demo mất ACK sau commit'),{code:'unavailable'});
            }
            return result;
        });
    });
    const applied=await cancel(writer,row,scenario==='ack'?'ALREADY_CANCELLED':'CANCELLED');
    if(expectation==='green') {
        const actual=await assertCheckpoint(row);
        if (scenario==='ack') {
            assert.equal(applied.recoveredAck,true);
            await writer.page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
            await cancel(writer,row,'ALREADY_CANCELLED');
            assert.deepEqual(await checkpoint(),actual);
            report('Mất ACK vẫn chốt cùng audit và Hủy lặp giữ nguyên mốc',{recoveredAck:true});
        }
    }
    const observed=await capture(reader);
    assert.equal(observed.observation,initial.observation);
    traces.push({when:now(),phase:'resume Q4',observation:observed.observation,scope:observed.scope});
    const download=expectation==='red'?reader.page.waitForEvent('download',{timeout:15000}):null;
    await reader.page.evaluate(()=>window.__releaseQuarter4());
    const result=await build;
    proof.interrupted={result,observed:await capture(reader)};
    if(expectation==='red') {
        const file=await parseFile(await download,'truoc-xuat-cu');
        assert.deepEqual(result.checks.map(({quarter,status})=>[quarter,status]),[['2026-Q3','current'],['2026-Q4','current']]);
        assert.deepEqual([file.originalQuarter3,file.active,file.cash],['Đã nộp',1500000,1500000]);
        report('Đối chứng XLSX giữ phiếu Q3 đã Hủy khi hai audit lẻ đều current',{file,checks:result.checks});
    } else {
        assert.equal(reader.downloads.length,0);
        assert.match(JSON.stringify(proof.interrupted),/reports\/exam-(checkpoint|evidence)-changed|Dữ liệu kỳ thi đã thay đổi/u);
        report('Hủy giữa hai audit tạo 0 file cũ',{checks:result.checks,downloads:0});
    }
    const retry=await setup(readerUser,'2026-12');
    for(const type of expectation==='red'?['half']:['half','year']) {
        await prepare(retry,type);
        const [file]=await Promise.all([retry.page.waitForEvent('download',{timeout:40000}),retry.page.evaluate(()=>window.executeExcelExport())]);
        const data=await parseFile(file,'xuat-lai-'+type);
        assert.deepEqual([data.active,data.cash],[1250000,1500000]);
        assert.deepEqual(data.cancelled,[[row.period,row.id,row.receipt,250000]]);
        if(scenario!=='later') assert.equal(data.originalQuarter3,'Đã hủy ghi nhận');
        if(expectation==='green') assert(data.notes.some(note=>note[1]===row.period+'/'+row.receipt));
        report('XLSX xuất lại giữ tiền sổ và giảm phí hiệu lực',{type,data});
    }
    }
    }
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL';proof.failure=String(error.stack||error);process.exitCode=1;
    for(const info of devices) try {(proof.diagnostics ||= []).push(await capture(info));} catch {}
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
