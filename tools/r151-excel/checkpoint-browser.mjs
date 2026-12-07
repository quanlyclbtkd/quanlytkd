const scenario = process.env.R151_CHECKPOINT_CASE;
const red = process.env.R15_VARIANT === 'baseline';
assert(!red || ['absent','v1'].includes(scenario));
const schema = 'exam-cancellation-checkpoint-v2';
const receiptId = 'demo-checkpoint-receipt';
const profileId = 'quick';
const revision = 'demo-checkpoint-revision';
const markRef = sdk.doc(operatorDb,'clubs',club,'settings','exam_export_checkpoint_r15');
const claimRef = sdk.doc(operatorDb,'clubs',club,'examObligations',period,'participants',profileId);
const auditRef = sdk.doc(operatorDb,'clubs',club,'examObligations',period,'cancellations',receiptId);
const refs = { receipt:txRef(receiptId), claim:claimRef, audit:auditRef, checkpoint:markRef };
const openMark = () => sdk.setDoc(markRef,{schema,period:'',receiptId:'',at:sdk.serverTimestamp()});
const record = () => Promise.all(Object.entries(refs).map(async ([name,ref])=>[name,(await sdk.getDocFromServer(ref)).data()]))
    .then(Object.fromEntries);
let device;
Object.assign(proof,{scenario,baseline:red,runtimeSHA256:process.env.R15_RUNTIME_SHA});
if (red) assert.equal(proof.runtimeSHA256,'ad6605ee5c0bddcd5627234a3fc3e8002f8937e2ae221cdc583952e99457852c');

try {
    const user = await register('checkpoint-ui-admin');
    await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), root=sdk.doc(db,'clubs',club), batch=sdk.writeBatch(db);
        batch.set(sdk.doc(db,'users',user.uid),{clubId:club,role:'admin',status:'active'});
        batch.set(root,{clubName:'CLB thử mốc Hủy',accountStatus:'active',expiryDate:'2099-12-31',
            examEnabled:true,examCancellationR15:'test-only'});
        batch.set(sdk.doc(root,'settings','main_config'),{branchCount:1});
        batch.set(sdk.doc(root,'settings','general'),{examFee:250000});
        for (const id of [profileId,'unpaid']) batch.set(sdk.doc(root,'profiles',id),{
            profileId:id,displayName:'Demo '+id,status:'active',branch:'CS1',belt:'Đai vàng - Cấp 7',
            joinDate:'2026-06-01',paidUntil:'2026-11',tuitionFee:100000,
        });
        batch.set(sdk.doc(root,'examObligations',period),{schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
            period,phase:'ACTIVE',revision,historyDigest:'1'.repeat(64),unresolved:0,blockedProfiles:{}});
        batch.set(sdk.doc(root,'transactions',receiptId),encodeFinancialDocument({profileId,examPeriod:period,
            type:'Lệ phí thi',amount:250000,examAmount:250000,examWriteRevision:revision,branch:'CS1',
            date:'2026-12-03',txMonth:'2026-12',accountingMonths:['2026-12'],primaryAccountingMonth:'2026-12',
            timestamp:Date.UTC(2026,11,3),examTitle:'Thi Quý 4/2026',currentBeltAtPayment:'Đai vàng - Cấp 7',
            examTargetBelt:'Đai xanh lá - Cấp 6',description:'Demo phiếu gốc',
        }));
        batch.set(sdk.doc(root,'examObligations',period,'participants',profileId),{
            receiptId,amount:250000,origin:'payment',authorityRevision:revision,
        });
        if (scenario==='v1') batch.set(sdk.doc(root,'settings','exam_export_checkpoint_r15'),{
            schema:'exam-cancellation-checkpoint-v1',period,receiptId:'demo-old-receipt',at:sdk.serverTimestamp(),
        });
        await batch.commit();
    });
    if (!['absent','v1','activate'].includes(scenario)) await openMark();
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
    device=await enter(await serve(process.cwd()),user,scenario==='mobile'?390:1280);
    const {page}=device;
    await page.evaluate(({scenario,receiptId})=>{
        const fb=window._fb_init, read=fb.getDocFromServer, run=fb.runTransaction;
        const probe=window.__checkpointProbe={reads:[],transactions:[],readback:[],condition:scenario};
        fb.getDocFromServer=async ref=>{
            if (ref.path.endsWith('/'+receiptId) || ref.path.endsWith('/participants/quick')) probe.readback.push(ref.path);
            if (!ref.path.endsWith('/exam_export_checkpoint_r15')) return read(ref);
            const step={path:ref.path,started:performance.now()};
            probe.reads.push(step);
            try {
                if (probe.condition==='permission') throw Object.assign(Error('fixture permission'),{code:'permission-denied'});
                if (probe.condition==='network') throw Object.assign(Error('fixture unavailable'),{code:'unavailable'});
                const snap=await read(ref);
                if (['context','switch','timeout'].includes(probe.condition) && ref.path.startsWith('clubs/exam-ui/')) await new Promise(resolve=>{
                    window.__releaseCheckpointRead=resolve;
                });
                const metadata={fromCache:probe.condition==='cache'||snap.metadata.fromCache,
                    hasPendingWrites:probe.condition==='pending'||snap.metadata.hasPendingWrites};
                Object.assign(step,metadata,{exists:snap.exists(),schema:snap.data()?.schema});
                return {metadata,exists:()=>snap.exists(),data:()=>snap.data()};
            } finally { step.finished=performance.now(); }
        };
        fb.runTransaction=(db,operation,options)=>run(db,tx=>{
            const reads=[],writes=[];
            const wrapped={...tx,get:ref=>{reads.push(ref.path);return tx.get(ref);},
                set:(ref,...args)=>{writes.push(ref.path);return tx.set(ref,...args);},
                update:(ref,...args)=>{writes.push(ref.path);return tx.update(ref,...args);}};
            return Promise.resolve(operation(wrapped)).finally(()=>{
                if (reads.some(p=>p.endsWith('/cancellations/'+receiptId))) probe.transactions.push({reads,writes});
            });
        },options).then(result=>{
            if (probe.condition==='ack' && result?.status==='CANCELLED') {
                probe.condition='none';
                throw Object.assign(Error('fixture post-commit ACK loss'),{code:'unavailable'});
            }
            return result;
        });
    },{scenario,receiptId});
    await openExam(device);
    const roster=page.locator('#examList [data-exam-profile-id="quick"]').getByRole('button',{name:'Hủy ghi nhận',exact:true});
    const history=page.locator('#examQuarterPaidRoster').getByRole('button',{name:'Hủy ghi nhận',exact:true});
    await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.verifiedComplete);
    const before=await record();
    assert.equal(before.receipt.amount,250000);
    assert(!before.receipt.examCancellationR15 && !before.claim.examCancellationR15 && !before.audit);
    const invoke=(element)=>page.evaluate(({receiptId,profileId,element})=>window.cancelExamPayment(receiptId,profileId,
        document.querySelector(element)),{receiptId,profileId,element});
    const status=()=>page.locator('#examCancellationStatus').innerText();
    const probe=()=>page.evaluate(()=>window.__checkpointProbe);
    const details=()=>page.evaluate(()=>({toasts:window.__examTestToasts,checkpointState:window.FinanceService.getExamCancellationCheckpoint?.()}));
    const waitState=state=>page.waitForFunction(expected=>window.FinanceService.getExamCancellationCheckpoint().state===expected,state);
    const reopen=async()=>{
        await page.evaluate(()=>window.switchTab('tx'));
        await openExam(device);
    };
    const blocked=async (state,expectedCode)=>{
        await waitState(state);
        await page.waitForFunction(()=>document.querySelector('#examQuarterPaidRoster button[title]:disabled'));
        assert.equal(await roster.isEnabled(),false);
        assert.equal(await history.isEnabled(),false);
        assert.equal(await invoke('#examQuarterPaidRoster button[title]'),false);
        const code=await page.evaluate(async ({receiptId,profileId,period})=>{
            try { await window.FinanceService.cancelExamPayment({receiptId,profileId,period,reason:'Demo kiểm mốc'}); }
            catch (error) { return error.code; }
        },{receiptId,profileId,period});
        assert.equal(code,expectedCode);
        const info=await details();
        assert(info.toasts.includes(info.checkpointState.message));
        assert.equal(await status(),info.checkpointState.message);
        if (state==='notOpen') assert.equal(info.checkpointState.message,'CLB chưa mở mốc đối soát Hủy');
        assert.equal(device.prompts.length,0);
        assert.equal((await probe()).transactions.length,0);
        assert.deepEqual(await record(),before);
        assert(await page.locator('#examList [data-exam-profile-id="unpaid"]').getByRole('button',{name:/Thu phí/}).isEnabled());
        await page.evaluate(()=>{ window.renderExamList(); window.renderExamList(); });
        assert.equal((await probe()).reads.length,1);
        report('Cả hai vị trí Hủy khóa trước xác nhận, giữ Thu và bốn tài liệu',
            {code,prompts:0,committedWrites:0,sdk:await probe(),before,...info});
    };
    const successful=async (expectedReads=1)=>{
        await waitState('ready');
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('#examQuarterPaidRoster button'))
            .some(button=>button.textContent==='Hủy ghi nhận' && !button.disabled));
        assert(await roster.isEnabled());
        assert(await history.isEnabled());
        if (scenario==='ack') {
            const calls=await page.evaluate(({receiptId,profileId})=>Promise.all([
                window.cancelExamPayment(receiptId,profileId,document.querySelector('#examQuarterPaidRoster button')),
                window.cancelExamPayment(receiptId,profileId,document.querySelector('#examList button')),
            ]),{receiptId,profileId});
            assert.deepEqual(calls,[true,false]);
        } else await history.click();
        await page.waitForFunction(()=>window.FinanceService.getExamQuarterView()?.ledger?.cancelledByProfile?.quick);
        const after=await record();
        assert.equal(after.receipt.amount,250000);
        assert.deepEqual(after.receipt.examCancellationR15,after.audit);
        assert.deepEqual(after.claim.examCancellationR15,after.audit);
        assert.deepEqual(after.checkpoint,{schema,period,receiptId,at:after.audit.at});
        assert.equal(device.prompts.length,1);
        const observed=await probe();
        assert.equal(observed.reads.length,expectedReads);
        assert.equal(observed.transactions.length,1);
        assert.deepEqual([observed.transactions[0].reads.length,observed.transactions[0].writes.length],[5,4]);
        if (scenario==='ack') assert.equal(observed.readback.length,3);
        const duplicate=await page.evaluate(({receiptId,profileId,period})=>window.FinanceService.cancelExamPayment({
            receiptId,profileId,period,reason:'Demo xác nhận lại',
        }),{receiptId,profileId,period});
        assert.equal(duplicate.status,'ALREADY_CANCELLED');
        assert.equal((await probe()).transactions.at(-1).writes.length,0);
        assert.deepEqual(await record(),after);
        report('Hủy giao diện ghi đủ bốn tài liệu và gọi lại ghi 0 lần',
            {before,after,observed,duplicate,ui:await details(),prompts:device.prompts.length});
    };
    if (red) {
        assert.equal(await roster.isEnabled(),true);
        assert.equal(await history.isEnabled(),true);
        await roster.click();
        await page.waitForFunction(()=>window.__examTestToasts.some(t=>t.includes('Kiểm tra quyền hoặc kết nối mạng')));
        const sdkProof=await probe();
        assert.equal(device.prompts.length,1);
        assert.equal(sdkProof.reads.length,0);
        assert.equal(sdkProof.transactions.length,1);
        assert.equal(sdkProof.transactions[0].writes.length,4);
        assert.deepEqual(await record(),before);
        report('CUTOVER mở nút và nhập lý do dù thiếu mốc, Rules từ chối giao dịch',
            {rosterEnabled:true,historyEnabled:true,prompts:device.prompts.length,sdk:sdkProof,...await details(),before,unchanged:true});
    } else if (['absent','v1','activate'].includes(scenario)) {
        await blocked('notOpen','exam/cancel-checkpoint-not-open');
        if (scenario==='activate') {
            await openMark();
            await reopen();
            await successful(2);
        }
    } else if (scenario==='cache' || scenario==='pending') {
        await blocked('unverified','exam/cancel-checkpoint-unverified');
        const reads=(await probe()).reads;
        assert.equal(reads[0][scenario==='cache'?'fromCache':'hasPendingWrites'],true);
    } else if (scenario==='network' || scenario==='permission') {
        await blocked(scenario==='network'?'unavailable':'denied',scenario==='network'
            ?'exam/cancel-checkpoint-unavailable':'exam/cancel-checkpoint-permission');
    } else if (scenario==='timeout') {
        await page.waitForFunction(()=>window.__releaseCheckpointRead);
        await blocked('unavailable','exam/cancel-checkpoint-unavailable');
        await reopen();
        assert.equal((await probe()).reads.length,1);
        await page.evaluate(()=>{
            window.__checkpointProbe.condition='none';
            window.__releaseCheckpointRead();
        });
        await page.waitForFunction(()=>window.__checkpointProbe.reads[0].finished);
        await reopen();
        await successful(2);
    } else if (scenario==='offline') {
        await waitState('ready');
        await device.context.setOffline(true);
        assert.equal(await invoke('#examQuarterPaidRoster button'),false);
        const info=await details();
        assert.equal(info.checkpointState.code,'exam/cancel-offline');
        assert(info.toasts.some(text=>text.includes('ngoại tuyến')));
        assert.equal((await probe()).reads.length,1);
        assert.equal((await probe()).transactions.length,0);
        assert.equal(device.prompts.length,0);
        assert.deepEqual(await record(),before);
        await device.context.setOffline(false);
        report('Mất mạng khóa Hủy kể cả sau khi mốc đã xác minh',{info,sdk:await probe(),unchanged:true});
    } else if (scenario==='context' || scenario==='switch') {
        await page.waitForFunction(()=>window.__releaseCheckpointRead);
        const pending=invoke('#examQuarterPaidRoster button[title]');
        if (scenario==='context') {
            await page.evaluate(()=>{
                document.querySelector('#filterMonth').value='2027-01';
                document.querySelector('#filterMonth').dispatchEvent(new Event('change',{bubbles:true}));
            });
        } else {
            const next=await register('checkpoint-other-club');
            const other='demo-checkpoint-other';
            await env.withSecurityRulesDisabled(async ctx=>{
                const db=ctx.firestore(), root=sdk.doc(db,'clubs',other), batch=sdk.writeBatch(db);
                batch.set(root,{clubName:'CLB thứ hai',accountStatus:'active',expiryDate:'2099-12-31',
                    examEnabled:true,examCancellationR15:'test-only'});
                batch.set(sdk.doc(db,'users',next.uid),{clubId:other,role:'admin',status:'active'});
                batch.set(sdk.doc(root,'settings','main_config'),{branchCount:1});
                batch.set(sdk.doc(root,'profiles','quick'),{profileId:'quick',displayName:'Demo CLB khác',status:'active',branch:'CS1'});
                batch.set(sdk.doc(root,'examObligations',period),(await sdk.getDocFromServer(quarterRef(period))).data());
                batch.set(sdk.doc(root,'examObligations',period,'participants','quick'),before.claim);
                batch.set(sdk.doc(root,'transactions',receiptId),before.receipt);
                await batch.commit();
            });
            await page.evaluate(async ({email,password})=>{
                const fb=window._fb_init, auth=fb.getAuth();
                await fb.signOut(auth);
                await fb.signInWithEmailAndPassword(auth,email,password);
            },{email:next.email,password});
            await page.waitForFunction(club=>window.__verifiedAuthContextState?.ready && window.__store?.clubId===club,other);
        }
        await page.evaluate(()=>{
            window.__checkpointProbe.condition='none';
            window.__releaseCheckpointRead();
        });
        assert.equal(await pending,false);
        assert.equal(device.prompts.length,0);
        assert.equal((await probe()).transactions.length,0);
        assert.deepEqual(await record(),before);
        if (scenario==='switch') {
            await reopen();
            await waitState('notOpen');
            assert.equal((await probe()).reads.at(-1).path,'clubs/demo-checkpoint-other/settings/exam_export_checkpoint_r15');
            assert.equal(await history.isEnabled(),false);
        }
        report('Đổi quý hoặc CLB khi đọc giữ cách ly theo phiên và chặn hộp thoại',
            {scenario,prompts:0,writes:0,sdk:await probe(),...await details()});
    } else {
        assert(['ready','mobile','ack'].includes(scenario));
        await successful();
    }
    proof.status='PASS';
} catch (error) {
    proof.status='FAIL';
    proof.failure=String(error.stack||error);
    if (device) proof.diagnostic=await device.page.evaluate(()=>({toasts:window.__examTestToasts,
        quarter:window.FinanceService?.getExamQuarterView()?.state,probe:window.__checkpointProbe})).catch(()=>null);
    console.error(error);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));
    await env.cleanup();
}
