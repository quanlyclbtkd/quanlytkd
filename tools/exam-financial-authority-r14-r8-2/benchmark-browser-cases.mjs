const variant = process.env.R82_REPORT_VARIANT;
const measurements = [];
const opts = process.env.R82_BENCHMARK_SIZES?.split(',').map(Number) || [100,1000,1500];
const amounts = new Map([[100,[116,125]], [1000,[1131,200]], [1500,[1696,300]]]);
const startedAt = new Date().toISOString();
const machine = await import('node:os');
const hostEvidence = {logicalCpus:machine.availableParallelism(),memoryBytes:machine.totalmem(),
    engine:process.version, chartBuild:process.env.R82_CHART_JS_PATH ? 'Chart.js 4.5.1 local' : null};
let browserVersion;
const sessions = [];

async function seed(size, admin, coach) {
    const [txCount, invCount] = amounts.get(size);
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const root = sdk.doc(db,'clubs',club);
        const coachData = { clubId:club, role:'coach', status:'active', branch:'CS1',
            allowedBranches:['CS1'], assignmentVersion:'r82-benchmark-fixture-coach-v1' };
        const config = {
            branchCount:2, canonicalTransactionReadVersion:1,
            canonicalTransactionReadMonths:['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'],
        };
        const rows = [
            [root,{clubName:'CLB Demo Hiệu năng', expiryDate:'2030-12-31',accountStatus:'active'}],
            [sdk.doc(db,'users',admin.uid),{clubId:club, role:'admin',status:'active'}],
            [sdk.doc(db,'users',coach.uid),coachData],
            [sdk.doc(root,'coaches',coach.uid),coachData],
            [sdk.doc(root,'settings','main_config'),config],
        ];
        for (let i=0;i<size;i++) {
            const id = i===0 ? 'quick' : 'metric-'+String(i).padStart(4,'0');
            rows.push([sdk.doc(root,'profiles',id),{profileId:id,displayName:i===0?'Demo Metric Target':'Demo Hồ sơ '+i,
                status:i%10===9?'quit':'active', branch:i%2?'CS2':'CS1', joinDate:'2026-07-01',
                tuitionFee:500000, paidUntil:i%3?'2026-09':'2026-12', paidMonths:i%3?['2026-09']:['2026-12'],
                belt:i%4?'Đai vàng - Cấp 7':'Đai xanh lá - Cấp 6'}]);
        }
        for (let i=0;i<txCount;i++) {
            const month='2026-'+String(10+i%3);
            rows.push([sdk.doc(root,'transactions','metric-tx-'+i),{type:'Học phí', amount:500000, date:month+'-02',
                txMonth:month,paymentMonth:month,accountingMonths:[month],timestamp:Date.parse(month+'-02T03:00:00Z'),
                branch:i%2?'CS2':'CS1',description:'Demo phiếu '+i}]);
        }
        for (let i=0;i<invCount;i++) {
            rows.push([sdk.doc(root,'inventory','metric-inv-'+i),{type:'Nhập',category:'Võ phục',size:'2',
                date:'2026-12-01',timestamp:Date.UTC(2026,11,1)+i,quantity:1,amount:100000,
                price:100000,branch:i%2?'CS2':'CS1',description:'Demo Kho '+i}]);
        }
        if (process.env.R823_PROOF_FIXTURE === '1') {
            const {auditSyntheticFixture}=await import('../r823-financial-closure/coverage-audit.mjs');
            const ledger=rows.filter(([ref])=>ref.parent.id==='transactions').map(([ref,data])=>({id:ref.id,data}));
            const audit=auditSyntheticFixture(club,'r823-benchmark-'+size,config.canonicalTransactionReadMonths,ledger);
            assert(Object.values(audit.checks).every(check=>check.status==='PASS'));
            config.financialMonthCoverage=audit.proposedMarker;
        }
        for (let i=0;i<rows.length;i+=400) {
            const batch=sdk.writeBatch(db);
            for (const [ref,data] of rows.slice(i,i+400)) batch.set(ref,data);
            await batch.commit();
        }
    });
}

async function runOne(origin, admin, count, width, repeat, coach = false) {
    const run = {count,width,repeat,coach,cpuThrottle:width<600?4:1,actions:{}};
    const actions = run.actions;
    let info;
    try {
        info = await enter(origin,admin,width);
        sessions.push(info);
        const {page,mobile} = info;
        page.setDefaultTimeout(15000);
        page.setDefaultNavigationTimeout(30000);
        await page.evaluate(() => { window.__r82BenchmarkIds=true; });
        run.bootMs = Math.round(info.timing.bootMs);
        run.loginMs = Math.round(info.timing.loginMs);
        run.loginReads = await stats(page,0);
        const action = async (name, fn) => {
            const offset = await page.evaluate(() => (window.__reportSdkReads || []).length);
            const before = await info.browserMetrics();
            const start = performance.now();
            try {
                const value = await fn();
                actions[name] = {status:'PASS',ms:Math.round(performance.now()-start),...value};
            } catch (error) {
                actions[name] = {status:'FAIL',ms:Math.round(performance.now()-start),error:String(error.message).slice(0,220)};
            }
            const after = await info.browserMetrics();
            actions[name].cpuDomMs = Object.fromEntries(Object.entries(after).map(([key,value])=>[key,Math.round((value-(before[key]||0))*1000)]));
            actions[name].reads = await stats(page,offset);
        };
        const open = async (mobileId, desktopId, more = false) => {
            if (mobile && more) await page.locator('#mobileNavMore').tap();
            await page.locator('#'+(mobile?mobileId:desktopId)).click();
        };
        if (coach) {
            await action('attendance',async()=>{
                await page.locator('#tab_attendance').waitFor({state:'visible'});
                const values=await page.evaluate(()=>({role:window.__verifiedAuthContextState?.role,
                    branch:window.__verifiedAuthContextState?.activeBranch,
                    profiles:Object.keys(window.__store?.profiles || {}).length}));
                assert.equal(values.role,'coach');
                assert.equal(values.branch,'CS1');
                return values;
            });
        } else {
            await action('roster',async()=>{
                await open('mobileNavStudents','btn_active');
                await page.locator('#tab_active').waitFor({state:'visible'});
                await page.waitForFunction(()=>document.querySelectorAll('#activeList tr').length>0);
                return {rows:await page.locator('#activeList tr').count()};
            });
            await action('search',async()=>{
                await page.locator('#searchInput').fill('Demo Metric Target');
                await page.locator('#activeList').getByText('Demo Metric Target',{exact:true}).waitFor({state:'visible'});
                return {rows:await page.locator('#activeList tr').count()};
            });
            await page.locator('#searchInput').fill('');
            await action('debt',async()=>{
                await open('mobileNavDebt','btn_debt');
                await page.locator('#debtList tr').first().waitFor({state:'visible'});
                return {rows:await page.locator('#debtList tr').count()};
            });
            await action('exam',async()=>{
                await open('mobileMoreExam','btn_exam',true);
                await page.locator('#examList [data-exam-profile-id="quick"]').waitFor({state:'visible'});
                return {rows:await page.locator('#examList [data-exam-profile-id]').count()};
            });
            await action('inventory',async()=>{
                await open('mobileMoreInventory','btn_inventory',true);
                await page.waitForFunction(()=>document.querySelectorAll('#uniformTxList tr').length>=100);
                return {rows:await page.locator('#uniformTxList tr').count()};
            });
            await action('dashboard',async()=>{
                await open('mobileMoreDashboard','btn_dashboard',true);
                await page.locator('#tab_dashboard').waitFor({state:'visible'});
            });
            await action('dashboardVerified',async()=>{
                await page.waitForFunction(()=>{
                    const month=document.getElementById('filterMonth')?.value;
                    return window._moduleDashboard?.getCanonicalStatsSnapshot?.(month)?.ready===true;
                });
            });
            await action('excel',async()=>{
                await page.evaluate(()=>{
                    window.openExcelExportModal();
                    document.getElementById('excel_year').value='2026';
                    document.getElementById('excel_periodType').value='quarter';
                    window.updateExcelPeriodOptions();
                    document.getElementById('excel_periodValue').value='4';
                });
                const [download]=await Promise.all([page.waitForEvent('download',{timeout:25000}),page.evaluate(()=>window.executeExcelExport())]);
                const bytes=fs.readFileSync(await download.path());
                const book=readXlsx.read(bytes,{type:'buffer'});
                assert.equal(book.SheetNames.length,6);
                return {bytes:bytes.length,sheets:book.SheetNames.length};
            });
            await action('quit',async()=>{
                await open('mobileMoreQuit','btn_quit',true);
                await page.locator('#quitList tr').first().waitFor({state:'visible'});
            });
        }
        run.pageErrors=info.errors;
        run.assetBytes = await info.assetTotals();
        run.uiDiagnostics = await page.evaluate(()=>{
            const month=document.getElementById('filterMonth')?.value;
            const dash=window._moduleDashboard?.getCanonicalStatsSnapshot?.(month);
            const streams=window.getListenerMetrics?.();
            return {activeRows:document.querySelectorAll('#activeList tr').length,
                selectedMonth:month, dashboardSource:dash?.source,
                dashboardReady:dash?.ready, dashboardUnverifiedMonths:dash?.unverifiedMonths || [],
                historyReason:window.__sparkReadMetrics?.lastDashboardHistoryReason,
                lastExportError:window.__reportsModuleMetrics?.lastError || null,
                activeListeners:streams?.activeCount ?? null,legacyActiveListeners:streams?.legacyActiveListeners ?? null,
                studentTimers:window.getStudentsRendererMetrics?.() || null};
        });
    } catch (error) {
        run.error=String(error.message).slice(0,350);
    } finally {
        await info?.context.close();
        measurements.push(run);
        console.log(JSON.stringify({count,width,coach,repeat,error:run.error,actions:Object.fromEntries(
            Object.entries(actions).map(([k,v])=>[k,[v.status,v.ms]]))}));
        fs.writeFileSync(output,JSON.stringify({variant,runtimeSHA256:process.env.R824_RUNTIME_SHA256,
            startedAt,hostEvidence,browserVersion,measurements},null,2)+'\n');
    }
}

async function stats(page, offset) {
    return page.evaluate(offset=>{
        const events=(window.__reportSdkReads || []).slice(offset);
        const counts={}, documents=new Set();
        let rawDocs=0,unverified=0;
        for (const event of events) {
            counts[event.method]=(counts[event.method]||0)+1;
            if (event.cache || event.pending) unverified++;
            if (event.method==='getDocs'||event.method==='getDocsFromServer') {
                rawDocs+=event.size||0;
                for (const id of event.ids || []) documents.add(id);
            }
        }
        return {counts,rawDocs, observedDistinctIds:documents.size,unverified};
    },offset);
}

try {
    const admin=await register('metric-admin-'+variant);
    const coach=await register('metric-coach-'+variant);
    browser=await loadPlaywright().chromium.launch({executablePath:browserExecutable(),args:['--no-sandbox',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
        '--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
    browserVersion=browser.version();
    const origin=await serve(process.cwd());
    if (process.env.R823_DESKTOP_ONLY === '1') {
        await seed(opts.at(-1),admin,coach);
        await runOne(origin,admin,opts.at(-1),1280,1);
    } else if (process.env.R82_BENCHMARK_COACH_ONLY === '1') {
        await seed(opts.at(-1),admin,coach);
    } else {
        for (const count of opts) {
            await seed(count,admin,coach);
            for (const repeat of (process.env.R823_ONE_REP === '1' ? [1] : [1,2])) await runOne(origin,admin,count,390,repeat);
        }
        await runOne(origin,admin,opts.at(-1),1280,1);
    }
    if (process.env.R823_DESKTOP_ONLY !== '1') await runOne(origin,coach,opts.at(-1),390,1,true);
} finally {
    await browser?.close();
    for (const server of servers) await new Promise(resolve=>server.close(resolve));
    await env.cleanup();
}
