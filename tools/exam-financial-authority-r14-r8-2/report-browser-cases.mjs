const variant = process.env.R82_REPORT_VARIANT;
const candidate = variant === 'candidate';
proof.variant = variant;
proof.runtimeSHA256 = process.env.R824_RUNTIME_SHA256;
const kindAndAmount = (type, amount, date, branch = 'CS1') => ({
    type, amount, date, branch, txMonth: date.slice(0, 7),
    timestamp: Date.parse(date + 'T03:00:00Z'),
});

async function seed(user) {
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const batch = sdk.writeBatch(db);
        const root = sdk.doc(db, 'clubs', club);
        batch.set(sdk.doc(db, 'users', user.uid), { clubId: club, role: 'admin', status: 'active' });
        batch.set(root, {
            clubName: 'CLB Báo cáo Demo', expiryDate: '2030-12-31', accountStatus: 'active',
            examQuarterSealV1: { phase: 'sealed-read-only', revision: 'r82-report-fixture', periods: {
                '2026-Q3': { documents: 1, unresolved: 0 },
            } },
        });
        batch.set(sdk.doc(root, 'settings', 'main_config'), { branchCount: 2, branchName2: 'Chi nhánh B' });
        batch.set(sdk.doc(root, 'settings', 'general'), { examFee: 250000 });
        const common = { displayName: 'Demo Trùng Tên', status: 'active',
            branch: 'Cơ sở 2', joinDate: '2026-01-01', paidUntil: '2026-08',
            tuitionFee: 500000, belt: 'Đai vàng - Cấp 7' };
        for (const id of ['quick', ...Array.from({length: 8}, (_, index) => 'debt-' + index)]) {
            batch.set(sdk.doc(root, 'profiles', id), { ...common, profileId: id });
        }
        batch.set(sdk.doc(root, 'profiles', 'exempt'), { ...common, profileId: 'exempt', feeExempt: true,
            branch: 'Chi nhánh B' });
        batch.set(sdk.doc(root, 'profiles', 'quit'), { ...common, profileId: 'quit', status: 'quit' });
        const put = (id, data) => batch.set(sdk.doc(root, 'transactions', id), { ...data, description: id });
        put('feb-server', { ...kindAndAmount('Học phí', 120000, '2026-02-03'), paymentMonth: '2026-02' });
        put('jan-component', { ...kindAndAmount('Học phí', 40000, '2026-12-01'),
            components: [{ kind: 'tuition', type: 'Học phí', month: '2026-01', amount: 40000 }],
            accountingMonths: ['2026-01', '2026-12'] });
        put('oct-package', { ...kindAndAmount('Học phí', 100000, '2026-10-10'),
            packageMonths: ['2026-07', '2026-08', '2026-09'] });
        put('cancelled-exam', { ...kindAndAmount('Lệ phí thi', 250000, '2026-07-18'),
            profileId: 'quick', examPeriod: '2026-Q3', examTitle: 'Thi Quý 3/2026', examPaidCancelled: true });
        put('branch-legacy', { ...kindAndAmount('Học phí', 65000, '2026-11-08', 'Cơ sở 2') });
        put('nov-paid-later-50', { ...kindAndAmount('Học phí', 50000, '2026-12-03'), paymentMonth: '2026-11',
            accountingMonths: ['2026-11','2026-12'] });
        put('nov-paid-later-25', { ...kindAndAmount('Học phí', 25000, '2026-12-03'), paymentMonth: '2026-11' });
        put('unresolved-branch', { ...kindAndAmount('Thu khác', 5000, '2026-11-08', 'Cơ sở cũ A') });
        put('legacy-expense', { ...kindAndAmount('Chi phí', 20000, '2026-10-10'), txMonth: '2026-11' });
        put('cash-legacy-may', {type:'Thu khác',amount:18000,date:'2026-04-12',month:'2026-05',branch:'CS1'});
        await batch.commit();
    });
}

function rows(workbook, sheet) {
    return readXlsx.utils.sheet_to_json(workbook.Sheets[sheet], {header: 1});
}

async function workbook(page, { kind, value, tax = false, year = 2026 }) {
    await page.evaluate(async ({ kind, value, tax, year }) => {
        await window.openExcelExportModal();
        const type = document.getElementById(tax ? 'taxPeriodType' : 'excel_periodType');
        document.getElementById(tax ? 'taxYear' : 'excel_year').value = String(year);
        type.value = kind;
        (tax ? window.updateTaxPeriodOptions : window.updateExcelPeriodOptions)();
        document.getElementById(tax ? 'taxPeriodValue' : 'excel_periodValue').value = String(Number(value));
    }, {kind, value, tax, year});
    const downloads = [];
    const onDownload = download => downloads.push(download);
    page.on('download', onDownload);
    const metricsStart = await page.evaluate(() => (window.__reportSdkReads || []).length);
    const started = performance.now();
    try {
        const action = await page.evaluate(async tax => {
            const timing={started:performance.now(),constructionStart:null,sinkStart:null,sinkEnd:null};
            const ensure=window.ensureXlsxReady;
            let restore;
            window.ensureXlsxReady=async (...args)=>{
                const value=await ensure(...args), xlsx=window.XLSX;
                if(!restore && xlsx?.utils?.book_new) {
                    const make=xlsx.utils.book_new, write=xlsx.writeFile;
                    xlsx.utils.book_new=function(...params) {
                        timing.constructionStart ??= performance.now();
                        return make.apply(this,params);
                    };
                    xlsx.writeFile=function(...params) {
                        timing.sinkStart=performance.now();
                        try { return write.apply(this,params); } finally { timing.sinkEnd=performance.now(); }
                    };
                    restore=()=>{xlsx.utils.book_new=make;xlsx.writeFile=write;};
                }
                return value;
            };
            try { await (tax ? window.executeTaxExport : window.executeExcelExport)(); }
            finally { restore?.();window.ensureXlsxReady=ensure; }
            timing.returned=performance.now();
            return { lastError:window.__reportsModuleMetrics?.lastError || null,
                errorCode:window.__reportsModuleMetrics?.lastErrorCode || null,
                checkpoint:window.__reportsModuleMetrics?.examExportCheckpoint || [],
                toast:window.__examTestToasts?.at(-1) || null,timing,
                examAudit:window.__reportsModuleMetrics?.examFinalEvidence || [] };
        }, tax);
        await page.waitForTimeout(120);
        const metrics = await page.evaluate(from => (window.__reportSdkReads || []).slice(from), metricsStart);
        const download = downloads[0];
        if (!download) return { ...action, exported: false, metrics };
        const bytes = fs.readFileSync(await download.path());
        if (candidate && process.env.R823_EXTENDED_WORKBOOK === '1' && kind==='month' && [4,5].includes(Number(value))) {
            const label = (tax ? 'tax' : 'financial')+'-2026-0'+Number(value);
            fs.writeFileSync(path.join(path.dirname(output),'workbook-'+label+'.xlsx'),bytes);
        }
        const file = readXlsx.read(bytes, {type:'buffer'});
        const report = { ...action, exported: true, durationMs: Math.round(performance.now() - started),
            bytes:bytes.length, sheets:file.SheetNames, metrics };
        if (tax) return {...report, containsServerAmount:file.SheetNames.some(sheet =>
            rows(file, sheet).some(row => row.includes(120000))),
            containsLegacyCash:file.SheetNames.some(sheet=>rows(file,sheet).some(row=>row.includes(18000)))};
        const overview = rows(file, '1. Tong Quan');
        const debt = rows(file, '5. Bao Cao No');
        const exam = rows(file, '6. Ket Qua Thi Dai');
        const cash = rows(file, '2. Thu Chi');
        const cashLines=cash.slice(2).filter(row=>typeof row.at(-1)==='string' && row[0]!=='TỔNG');
        return { ...report, cashCount:cashLines.length, cashDistinct:new Set(cashLines.map(row=>row.at(-1))).size,
            cashTotal:cash.at(-1)?.at(-1), other:overview.find(r=>r[0]==='THU KHÁC')?.[2], tuition:overview.find(r => r[0] === 'THU HỌC PHÍ')?.[2],
            branch:overview.find(r => r[0] === 'Chi nhánh B')?.slice(1),
            unresolved:overview.find(r => r[0] === 'Chưa xác định cơ sở')?.[1],
            exam:overview.find(r => r[0] === 'THU LỆ PHÍ THI')?.[2],
            cashExam:overview.find(r => r[0] === 'THU TIỀN LỆ PHÍ THI')?.[2],
            debt:debt.find(r => r[0] === 'TỔNG DỰ THU')?.at(-1),
            debtHorizon:debt.map(r => r[0]).find(value => value?.includes?.('Tính từ hồ sơ hiện tại')),
            paidRows:exam.filter(r => r.some(cell => typeof cell === 'string' && /^Đã nộp\b/u.test(cell))).length,
            cashReceipts:cash.filter(r => r.some(cell => ['oct-package','cancelled-exam','legacy-expense',
                'jan-component','nov-paid-later-50','nov-paid-later-25','cash-legacy-may'].includes(cell))) };
    } finally {
        page.off('download', onDownload);
        await page.evaluate(() => window.closeModal?.('excelExportModal'));
    }
}

async function dashboard(page, month) {
    return page.evaluate(async value => {
        document.getElementById('filterMonth').value = value;
        const history = await window.fetchHistoricalDashboardFallback(value, 'r82-report-browser', { force: true });
        const stats = history?.monthStats?.[value];
        return { ready:history?.ready, income:stats?.incomeTotal, coverage:stats?.coverage?.income ?? history?.coverage?.income,
            source:history?.source, failure:history?.failure };
    }, month);
}

async function largeWorkbookFixture(origin) {
    const largeClub='demo-report-capacity';
    const admin=await register('workbook-capacity-admin');
    const months=Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')).concat(['2027-01','2027-02']);
    const filler=Array.from({length:5000},(_,i)=>{
        const month=months[i%6];
        return {id:'physical-'+String(i).padStart(5,'0'),data:{
            ...kindAndAmount('Thu khác',1000,month+'-08',i%2?'CS2':'CS1'),accountingMonths:[month],
            description:'DEMO receipt '+i,
        }};
    });
    await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore(), clubRef=sdk.doc(db,'clubs',largeClub);
        const entries=[
            [clubRef,{clubName:'Demo 5.001 phiếu',accountStatus:'active',expiryDate:'2035-12-31'}],
            [sdk.doc(db,'users',admin.uid),{role:'admin',clubId:largeClub,status:'active'}],
            [sdk.doc(clubRef,'profiles','quick'),{status:'active',displayName:'Demo',profileId:'quick',
                branch:'CS1',joinDate:'2026-01-01',paidUntil:'2026-09',tuitionFee:30000}],
            [sdk.doc(clubRef,'settings','main_config'),{branchCount:2}],
            ...filler.map(row=>[sdk.doc(clubRef,'transactions',row.id),row.data]),
        ];
        for(let i=0;i<entries.length;i+=400) {
            const batch=sdk.writeBatch(db);
            for(const [ref,payload] of entries.slice(i,i+400)) batch.set(ref,payload);
            await batch.commit();
        }
    });
    const {page,context}=await enter(origin,admin,390);
    await page.waitForFunction(()=>window.getProfilesListenerMetrics?.().authorityServerConfirmed===true);
    try {
        const storedId=await page.evaluate(async ()=>
            window.FinanceService.addTransaction({type:'Học phí',amount:90000,date:'2026-04-12',month:'2026-05',
                description:'Demo gói qua năm',profileId:'quick',branch:'CS1',
                packageMonths:['2026-12','2027-01','2027-02'],timestamp:1776153600000}));
        if (process.env.R151_EXCEL_LEGACY_CAP==='1') {
            const blocked=await workbook(page,{kind:'half',value:'1'});
            assert.equal(blocked.exported,false);
            assert.match(blocked.lastError,/vượt giới hạn xác minh 200 phiếu/u);
            assert(blocked.metrics.some(r=>r.method==='getCountFromServer'&&r.size===201));
            if (blocked.errorCode) assert.equal(blocked.errorCode,'finance/report-coverage-unverified');
            proof.noCoverage=blocked;
            report('5.001 phiếu thiếu dấu độ phủ dừng tại aggregate giới hạn 201, không tải XLSX');
        }
        const {auditSyntheticFixture}=await import('../r823-financial-closure/coverage-audit.mjs');
        let evidence;
        await env.withSecurityRulesDisabled(async ctx=>{
            const db=ctx.firestore(), clubRef=sdk.doc(db,'clubs',largeClub);
            const stored=(await sdk.getDocFromServer(sdk.doc(clubRef,'transactions',storedId))).data();
            assert.deepEqual(stored.accountingMonths,['2026-05','2026-12','2027-01','2027-02']);
            assert.equal(stored.primaryAccountingMonth,'2026-05');
            assert.equal(stored.amount,90000);
            const audit=auditSyntheticFixture(largeClub,'r824-browser-physical',months,[...filler,{id:storedId,data:stored}]);
            assert(Object.values(audit.checks).every(month=>month.status==='PASS'));
            evidence={id:storedId,accountingMonths:stored.accountingMonths,
                totalsMay:audit.checks['2026-05'].branchTotals, totalsJan:audit.checks['2027-01'].branchTotals};
            await sdk.setDoc(sdk.doc(clubRef,'settings','main_config'),{
                canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:months,
                financialMonthCoverage:audit.proposedMarker,
            },{merge:true});
        });
        proof.capacity={evidence};
        // Finish setting up the verified fixture before the measurements.
        const observed = await page.evaluate(async () => {
            const { db, clubId } = window.__store, sdk = window._fb_init;
            const snap = await sdk.getDocFromServer(sdk.doc(db, 'clubs', clubId, 'settings', 'main_config'));
            const config = snap.data();
            return { clubId, cache:snap.metadata.fromCache, pending:snap.metadata.hasPendingWrites,
                version:config?.canonicalTransactionReadVersion, marker:config?.financialMonthCoverage?.revision,
                months:config?.canonicalTransactionReadMonths, stampedMonths:Object.keys(config?.financialMonthCoverage?.months || {}) };
        });
        proof.capacity.serverFixture = observed;
        assert.deepEqual([observed.clubId,observed.cache,observed.pending,observed.version,observed.marker],
            [largeClub,false,false,1,'r824-browser-physical']);
        assert.deepEqual(observed.months,months);
        assert.deepEqual(observed.stampedMonths.sort(),months);
        const half=await workbook(page,{kind:'half',value:'1'});
        proof.capacity.half=half;
        assert.equal(half.exported,true,half.lastError);
        assert.deepEqual([half.cashCount,half.cashDistinct,half.cashTotal,half.other,half.tuition],[5001,5001,5090000,5000000,0]);
        const year=await workbook(page,{kind:'year',value:'1'});
        proof.capacity.year=year;
        assert.equal(year.exported,true,year.lastError);
        assert.deepEqual([year.cashCount,year.cashDistinct,year.cashTotal,year.tuition],[5001,5001,5090000,30000]);
        const middle=await workbook(page,{kind:'month',value:'1',year:2027});
        proof.capacity.middle=middle;
        assert.equal(middle.exported,true,middle.lastError);
        assert.deepEqual([middle.tuition,middle.cashCount,middle.cashTotal],[30000,0,0]);
        report('Cross-year middle month XLSX allocates 30000 exactly once, with zero cash in January');
        report('Half-year and year XLSX contain 5,001 physical receipts, counted once across covered months');
        return proof.capacity;
    } finally {
        await context.close();
    }
}

let info;
try {
    const user = await register('report-' + variant);
    await seed(user);
    browser = await loadPlaywright().chromium.launch({ executablePath:browserExecutable(), args:[
        '--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
        '--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling',
    ] });
    const origin=await serve(process.cwd());
    info = await enter(origin, user, 1280);
    const page = info.page;
    page.setDefaultTimeout(20000);
    await page.waitForFunction(() => window.getProfilesListenerMetrics?.().authorityServerConfirmed === true);
    const goOffline = async offline => page.evaluate(async offline => {
        const firebase = await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js');
        const db = window.__store.db;
        await (offline ? firebase.disableNetwork(db) : firebase.enableNetwork(db));
        if (offline) {
            const ref = firebase.collection(db,'clubs','exam-ui','transactions');
            const february = await firebase.getDocs(firebase.query(ref,firebase.where('txMonth','==','2026-02')));
            return { size:february.size, cache:february.metadata.fromCache, pending:february.metadata.hasPendingWrites };
        }
    }, offline);
    const snapshot = await goOffline(true);
    const anOffline = await workbook(page, {kind:'month', value:'02'});
    const offlineTax = await workbook(page, {kind:'month', value:'2',tax:true});
    const offlineDashboard = await dashboard(page, '2026-02');
    await goOffline(false);
    const anOnline = await workbook(page, {kind:'month',value:'02'});
    const onTax = await workbook(page, {kind:'month',value:'2',tax:true});
    const onlineDashboard = await dashboard(page,'2026-02');
    proof.offline = { snapshot, anOffline, offlineTax, offlineDashboard, anOnline, onTax, onlineDashboard };
    report('cold offline, reconnect, and actual tax download observed');
    proof.january = await workbook(page, {kind:'month',value:'01'});
    proof.januaryDashboard = await dashboard(page,'2026-01');
    proof.december = await workbook(page,{kind:'month',value:'12'});
    proof.november = await workbook(page,{kind:'month',value:'11'});
    // Read-only SDK reconnect between the offline scenario and the next
    // group, so that a lingering offline watch is not part of the cash fixture.
    if (candidate) {
        await goOffline(true);
        await goOffline(false);
    }
    proof.package = [];
    for (const value of ['07','08','09','10']) {
        proof.package.push(await workbook(page,{kind:'month',value}));
    }
    proof.quarter = await workbook(page,{kind:'quarter',value:'3'});
    await page.evaluate(() => { document.getElementById('filterMonth').value = '2026-12'; });
    const debtDecember = (await workbook(page, {kind:'month',value:'08'}));
    await page.evaluate(() => { document.getElementById('filterMonth').value = '2026-08'; });
    const debtAugust = (await workbook(page, {kind:'month',value:'08'}));
    const half = await workbook(page, {kind:'half',value:'2'});
    proof.debt = { december:debtDecember.debt, august:debtAugust.debt, half:half.debt, horizon:debtAugust.debtHorizon };
    const monthEvidence = await page.evaluate(async () => {
        const view = await window.FinanceService.getCompleteMonthEvidence({month:'2026-11',reason:'r82-report-source'});
        const next = await window.FinanceService.getTransactionsForMonthInclusive({monthStr:'2026-11',pageSize:2});
        const last = await window.FinanceService.getTransactionsForMonthInclusive({monthStr:'2026-11',pageSize:2,state:next._monthState});
        return { server:view.serverComplete, source:view.sources?.map(s=>[s.source,s.pageCount,s.documentCount]),
            found:view.rows.filter(r=>r.id.startsWith('nov-paid-later')).map(r=>r.id).sort(),
            page1:next._mergedItems?.map(r=>r.id),
            page2:last._mergedItems?.map(r=>r.id) };
    });
    proof.inheritedMonth = monthEvidence;
    report('January component, December booking, and November legacy allocation observed');
    if (candidate && process.env.R823_EXTENDED_WORKBOOK === '1') {
        const april = await workbook(page,{kind:'month',value:'04'});
        const may = await workbook(page,{kind:'month',value:'05'});
        const aprilTax = await workbook(page,{kind:'month',value:'4',tax:true});
        const mayTax = await workbook(page,{kind:'month',value:'5',tax:true});
        const aprilDashboard = await dashboard(page,'2026-04');
        const mayDashboard = await dashboard(page,'2026-05');
        const cashRows=w=>w.cashReceipts?.filter(row=>row.includes('cash-legacy-may')).length;
        assert.deepEqual([cashRows(april),cashRows(may),april.other,may.other],[0,1,0,18000]);
        assert.deepEqual([aprilTax.containsLegacyCash,mayTax.containsLegacyCash],[true,false]);
        assert.deepEqual([aprilDashboard.income,mayDashboard.income],[0,18000]);
        proof.legacyBooking={cash:[cashRows(april),cashRows(may)],other:[april.other,may.other],
            dashboard:[aprilDashboard.income,mayDashboard.income],tax:[aprilTax.containsLegacyCash,mayTax.containsLegacyCash]};
        await page.locator('#btn_tx').click();
        const cashRow=page.locator('#txList tr[data-tx-id="cash-legacy-may"]');
        async function viewFinancialMonth(month, state) {
            await page.evaluate(async month=>{
                document.getElementById('filterMonth').value=month;
                await window.handleFilterMonthChange(month,'r823-booking-proof');
            },month);
            await cashRow.waitFor({state,timeout:15000}).catch(async error=>{
                const details=await page.evaluate(async month=>{
                    const service=await window.FinanceService.getTransactionsForMonthInclusive({monthStr:month,pageSize:50});
                    const projection=window.__store?.pagination?.transactions;
                    return {active:document.querySelector('.tab-content.active')?.id,
                        month:document.getElementById('filterMonth').value,selected:window.__store.selectedMonth,
                        pageMonth:projection?._displayContextKey,dom:document.getElementById('txList')?.innerText.slice(0,500),
                        queryIds:service._mergedItems.map(row=>row.id),pageIds:projection?.currentItems?.map(row=>row.id)};
                },month);
                proof.financeMonthDiagnostics=details;
                throw error;
            });
            return cashRow.count();
        }
        const mayUi=await viewFinancialMonth('2026-05','visible');
        const aprilUi=await viewFinancialMonth('2026-04','detached');
        proof.legacyBooking.uiRows=[aprilUi,mayUi];
        assert.deepEqual(proof.legacyBooking.uiRows,[0,1]);
        report('legacy receipt cash, Dashboard, date-tax and monthly finance lookup');
        const mixedMonth='2026-05';
        const proposedIndex=await page.evaluate(()=>{
            const result=window.canonicalizeTransactionForWrite({type:'Thu khác',amount:18000,date:'2026-04-12',
                month:'2026-05',branch:'CS1'},'synthetic-reindex-plan');
            return {accountingMonths:result.accountingMonths,primaryAccountingMonth:result.primaryAccountingMonth};
        });
        assert.deepEqual(proposedIndex,{accountingMonths:[mixedMonth],primaryAccountingMonth:mixedMonth});
        await env.withSecurityRulesDisabled(async context=>{
            const db=context.firestore(), root=sdk.doc(db,'clubs',club), ledger=sdk.collection(root,'transactions');
            const seeded=await sdk.getDocsFromServer(ledger);
            const updated=seeded.docs.map(doc=>({id:doc.id,data:doc.id==='cash-legacy-may'
                ? {...doc.data(),...proposedIndex} : doc.data()}));
            assert.equal(updated.length,10);
            const filler=Array.from({length:191},(_,index)=>({id:'beyond-cap-'+index,
                data:{type:'Thu khác',amount:1000,date:'2026-10-02',txMonth:'2026-10',branch:'CS1',accountingMonths:['2026-10']}}));
            const audit=await import('../r823-financial-closure/coverage-audit.mjs');
            const {checks,proposedMarker}=audit.auditSyntheticFixture(club,'workbook-canonical-may',[mixedMonth],[...updated,...filler]);
            assert.equal(checks[mixedMonth].status,'PASS');
            const batch=sdk.writeBatch(db);
            for (const row of filler) batch.set(sdk.doc(ledger,row.id),row.data);
            batch.update(sdk.doc(ledger,'cash-legacy-may'),proposedIndex);
            batch.set(sdk.doc(root,'settings','main_config'),{canonicalTransactionReadVersion:1,
                canonicalTransactionReadMonths:[mixedMonth],financialMonthCoverage:proposedMarker},{merge:true});
            await batch.commit();
            assert.equal((await sdk.getCountFromServer(ledger)).data().count,201);
        });
        const verifiedMonth=await workbook(page,{kind:'month',value:'05'});
        assert.equal(verifiedMonth.exported,true);
        assert.equal(verifiedMonth.other,18000);
        const quarterWithGaps=await workbook(page,{kind:'quarter',value:'2'});
        assert.equal(quarterWithGaps.exported,false);
        assert.match(quarterWithGaps.lastError || quarterWithGaps.toast || '',/đối soát độ phủ|200 phiếu/u);
        const partialDashboard=await dashboard(page,mixedMonth);
        assert.equal(partialDashboard.ready,false);
        assert.equal(partialDashboard.income,18000);
        proof.mixedWorkbook={verifiedMonth,quarterWithGaps,partialDashboard};
        report('201 receipts verify one workbook and hold a quarter with uncovered months');

    }
    proof.pageErrors = info.errors;

    assert.deepEqual(snapshot,{size:0,cache:true,pending:false});
    assert.equal(anOnline.tuition,120000);
    assert.equal(onTax.containsServerAmount,true);
    if (candidate) {
        assert.equal(anOffline.exported,false);
        assert.equal(offlineTax.exported,false);
        assert.equal(offlineDashboard.ready,false);
        assert.equal(onlineDashboard.income,120000);
        assert.equal(proof.january.tuition,40000);
        assert.equal(proof.januaryDashboard.income,40000);
        assert.equal(proof.november.branch[0],65000);
        assert.equal(proof.november.branch[1],10);
        assert.equal(proof.november.unresolved,5000);
        assert.equal(proof.december.tuition,0);
        assert.equal(proof.december.cashReceipts.filter(row=>row.includes('jan-component')).length,1);
        assert.deepEqual(proof.package.map(month=>month.cashReceipts.filter(row=>row.includes('oct-package')).length),[0,0,0,1]);
        assert.equal(proof.quarter.tuition,100000);
        assert.equal(proof.quarter.exam,0);
        assert.equal(proof.quarter.cashExam,250000);
        assert.equal(proof.quarter.paidRows,0);
        assert.deepEqual([proof.debt.december,proof.debt.august],[0,0]);
        assert.match(proof.debt.horizon,/08\/2026/u);
        assert.deepEqual(monthEvidence.found,['nov-paid-later-25','nov-paid-later-50']);
    } else {
        assert.equal(anOffline.tuition,0);
        assert.equal(offlineDashboard.ready,true);
        assert.equal(offlineDashboard.coverage,true);
        assert.equal(proof.january.tuition,0);
        assert.deepEqual(proof.package.map(month=>month.cashReceipts.filter(row=>row.includes('oct-package')).length),[1,1,1,1]);
        assert.equal(proof.quarter.exam,250000);
        assert.equal(proof.quarter.paidRows,1);
        assert.equal(proof.november.branch[0],0);
        assert.deepEqual([proof.debt.december,proof.debt.august],[18000000,0]);
    }
    assert.deepEqual(info.errors,[]);
    report('workbook cash, quarterly Exam, branch, and debt verify against variant expectations');
    if (candidate && process.env.R824_FULL_WORKBOOK==='1') await largeWorkbookFixture(origin);
    proof.status = 'PASS';
} catch (error) {
    proof.status = 'FAIL';
    proof.error = error.stack;
    proof.console = info?.logs?.slice(-12);
    console.error(error);
    process.exitCode = 1;
} finally {
    fs.writeFileSync(output, JSON.stringify(proof,null,2)+'\n');
    await browser?.close();
    for (const server of servers) await new Promise(resolve => server.close(resolve));
    await env.cleanup();
}
