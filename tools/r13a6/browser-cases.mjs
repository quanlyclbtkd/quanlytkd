// Named loopback cases composed with the authenticated R15.1 Chromium harness.
const a6Case = process.env.R13A6_PROOF;
const a6Red = process.env.R13A6_EXPECT_RED === '1';

async function a6View(page) {
    return page.evaluate(() => {
        const view = window.FinanceService.getExamQuarterView();
        const button = document.getElementById('selectPaidExamStudents');
        return {
            state: view?.state, freshness: view?.freshnessState, period: view?.period,
            complete: view?.verifiedComplete === true, disabled: button.disabled,
            status: document.getElementById('examAutoSelectStatus').textContent,
            evidence: document.getElementById('examQuarterEvidenceStatus').textContent,
            physical: view?.queries?.find(query => query.source === 'exam-period')?.unique,
            counts: view?.queries?.map(query => [query.source, query.countCalls, query.counts]),
            receiptCount: view?.ledger?.receipts.length, readFailure: view?.readFailure,
            contextKey: view?.contextKey, sdkDraining: view?.sdkDraining === true,
        };
    });
}

async function a6Action(page, click = true) {
    const accesses = await stats(page);
    const wrapper = await page.evaluate(() => ({ ...window.__a6Calls }));
    if (click) await page.locator('#selectPaidExamStudents').tap();
    else assert.equal(await page.evaluate(() => window.selectPaidStudents()), false);
    const selection = await page.evaluate(() => window.ExamRoster.getSelection().ids);
    const delta = difference(accesses, await stats(page));
    const extra = difference(wrapper, await page.evaluate(() => ({ ...window.__a6Calls })));
    assert(Object.values(delta).every(value => value === 0), JSON.stringify(delta));
    assert(Object.values(extra).every(value => value === 0), JSON.stringify(extra));
    return { selected: selection.length, sdk: delta, application: extra };
}

async function a6Prepare(page) {
    await page.waitForFunction(() => window.getProfilesListenerMetrics?.().authorityServerConfirmed
        && window.__store.transactionCoverage?.pageServerComplete === true);
    await page.evaluate(() => {
        const counter = window.__a6Calls = {};
        function observe(target, name) {
            counter[name] = 0;
            const original = target?.[name];
            if (typeof original === 'function') target[name] = function(...args) {
                counter[name]++;
                return original.apply(this, args);
            };
        }
        observe(window, 'requestExamQuarterRefresh');
        observe(window.FinanceService, 'loadExamQuarterEvidence');
        for (const name of ['getDoc','getDocFromServer','getDocs','getDocsFromServer','getCountFromServer','onSnapshot',
            'writeBatch','runTransaction','setDoc','addDoc','updateDoc','deleteDoc']) observe(window._fb_init, name);
    });
}

async function a6ProfileRefresh(device) {
    const { page, errors, logs } = device;
    const checkpoint = await page.evaluate(() => (window.__r151Reads || []).filter(entry => entry.kind === 'checkpoint').length);
    const reads = await stats(page);
    const row = page.locator('#examList tr[data-exam-profile-id="quick"]');
    const name = 'Đổi Tên Hồ Sơ Demo';
    const baselineError = '_checkExamCancellationCheckpoint is not defined';
    await env.withSecurityRulesDisabled(ctx =>
        sdk.updateDoc(sdk.doc(ctx.firestore(), 'clubs', club, 'profiles', 'quick'), { displayName: name, name }));
    await page.waitForFunction(expected => window.__store?.profiles?.quick?.displayName === expected, name);
    let observedError = null;
    if (a6Red) {
        observedError = errors.find(error => error === baselineError)
            || await page.evaluate(async () => {
                const owner = await import('/js/listeners/exam.listeners.js?v=a9r18-r13a5-exam-auto-select-20261214');
                const auth = window.__verifiedAuthContextState;
                const version = window.getProfilesListenerMetrics().authoritySnapshotVersion;
                try {
                    owner.requestExamPresentationRefresh('browser-server-profile-proof',{
                        clubId:auth.clubId,ownerUid:auth.uid,sessionEpoch:auth.sessionEpoch,version:version+1,
                    });
                    return null;
                } catch (error) {
                    return error.message;
                }
            });
        assert.equal(observedError,baselineError);
    } else await row.getByRole('button', { name, exact: true }).waitFor();
    const after = await page.evaluate(() => (window.__r151Reads || []).filter(entry => entry.kind === 'checkpoint').length);
    assert.equal(after, checkpoint);
    const delta = difference(reads, await stats(page));
    assert(Object.values(delta).every(value => value === 0), JSON.stringify(delta));
    if (!a6Red) {
        assert.deepEqual(errors, []);
        assert(!logs.some(line => String(line).includes(baselineError)));
    }
    proof.profileUpdate = { errors: [...errors], observedError, confirmedProfileUpdate:true, visibleNameUpdated: (await row.textContent()).includes(name),
        checkpointReads: after - checkpoint, sdk: delta };
}

async function a6DrainRotation(device) {
    const { page } = device;
    await page.evaluate(() => {
        window.__r151HoldPageResult = entry => {
            if (entry.source !== 'exam-period' || entry.period !== '2026-Q4' || window.__a6ReleaseOld) return;
            return new Promise(resolve => { window.__a6ReleaseOld = resolve; });
        };
    });
    await page.locator('#mobileNavMore').tap();
    await page.locator('#mobileMoreExam').tap();
    await page.locator('#exam_filter_belt').selectOption(belt);
    await page.waitForFunction(() => window.FinanceService.getExamQuarterView()?.sdkDraining === true, undefined, {timeout:28000});
    const prior = await a6View(page);
    assert.deepEqual([prior.period,prior.state,prior.readFailure],['2026-Q4','PARTIAL','read-timeout']);
    assert(await page.locator('#selectPaidExamStudents').isDisabled());
    const sent = await stats(page);
    await page.evaluate(() => {
        document.getElementById('filterMonth').value = '2027-01';
        window.requestExamQuarterRefresh('browser-quarter-after-read-deadline');
    });
    await page.waitForFunction(() => {
        const view=window.FinanceService.getExamQuarterView();
        return view?.period==='2027-Q1' && view.readFailure==='previous-read-pending' && view.sdkDraining;
    });
    const waiting = await a6View(page);
    assert(waiting.contextKey!==prior.contextKey && waiting.disabled && !waiting.complete);
    assert.deepEqual(await stats(page),sent);
    await page.evaluate(() => { delete window.__r151HoldPageResult;window.__a6ReleaseOld(); });
    await page.waitForFunction(() => {
        const view=window.FinanceService.getExamQuarterView();
        return view?.period==='2027-Q1' && view.verifiedComplete && !document.getElementById('selectPaidExamStudents').disabled;
    }, undefined, {timeout:42000});
    const recovered = await a6View(page);
    assert.deepEqual([recovered.period,recovered.receiptCount,recovered.complete],['2027-Q1',0,true]);
    const pages = await page.evaluate(() => window.__r151Reads.filter(entry=>entry.kind==='query'&&entry.source==='exam-period'));
    assert.deepEqual(pages.map(entry=>entry.period),['2026-Q4','2027-Q1']);
    assert(pages[0].finished<=pages[1].started);
    proof.drainRotation = { prior, waiting, recovered, pages, recoverySDK:difference(sent,await stats(page)), action:await a6Action(page) };
    assert.equal(proof.drainRotation.action.selected,0);
    assert.deepEqual(device.errors,[]);
    report('The expired SDK page settles before the next quarter runs once');
}

async function a6BrowserCase(device, idsOnServer) {
    const { page } = device;
    assert(['short', 'short-unavailable', 'terminal', 'drain-rotation'].includes(a6Case));
    await a6Prepare(page);
    if (a6Case === 'drain-rotation') return a6DrainRotation(device);
    if (a6Case !== 'terminal') {
        await page.evaluate(persist => {
            let shortPages = 0;
            window.__a6Short = [];
            window.__r151ShapeSnapshot = (entry, original) => {
                if (entry.source !== 'exam-period' || entry.period !== '2026-Q4' || entry.cursor !== 'r151-scale-0199') return original;
                shortPages++;
                if (!persist && shortPages > 1) return original;
                if (original.size < 198) throw new Error('Fixture did not receive 198 documents from the server');
                window.__a6Short.push({ original: original.size, delivered: 198,
                    confirmed: !original.metadata.fromCache && !original.metadata.hasPendingWrites });
                return { docs: original.docs.slice(0,198), size:198, metadata:original.metadata };
            };
            if (!persist) {
                let attempts = 0;
                window.__r151HoldPageResult = entry => {
                    if (entry.source === 'exam-period' && entry.cursor === 'r151-scale-0199' && ++attempts === 2) {
                        return new Promise(resolve => { window.__a6ReleaseRewind = resolve; });
                    }
                };
            }
        }, a6Case === 'short-unavailable');
    }
    const opening = await stats(page);
    await page.locator('#mobileNavMore').tap();
    await page.locator('#mobileMoreExam').tap();
    await page.locator('#exam_filter_belt').selectOption(belt);
    if (!a6Red && a6Case === 'short') {
        await page.waitForFunction(() => typeof window.__a6ReleaseRewind === 'function');
        const pending = await a6View(page);
        assert.deepEqual([pending.state,pending.complete,pending.disabled], ['LOADING',false,true]);
        assert.match(pending.status, /xác minh/i);
        proof.whileVerifying = { ...pending, ...await a6Action(page, false) };
        await page.evaluate(() => { window.__a6ReleaseRewind();delete window.__r151HoldPageResult; });
    }
    await page.waitForFunction(() => {
        const state = window.FinanceService.getExamQuarterView()?.state;
        const button = document.getElementById('selectPaidExamStudents');
        return state === 'COMPLETE' && !button.disabled || state === 'PARTIAL' && button.disabled;
    }, undefined, { timeout: 55000 });
    const view = await a6View(page);
    const injected = await page.evaluate(() => window.__a6Short || []);
    assert(injected.every(entry => entry.confirmed));
    proof.a6Quarter = { ...view, independentServerCount:count, injected, automatic: difference(opening, await stats(page)) };
    if (a6Red) {
        assert.equal(count,1500);
        assert.deepEqual([view.complete,view.disabled,view.physical], [true,false,398]);
        assert.equal(injected.length,1);
        proof.a6Quarter.action = await a6Action(page);
        assert.equal(proof.a6Quarter.action.selected,398);
    } else if (a6Case === 'short-unavailable') {
        assert.deepEqual([view.complete,view.disabled,view.readFailure], [false,true,'source-count-mismatch']);
        assert.equal(injected.length,2);
        assert.match(view.evidence, /số phiếu|chưa.*đủ/i);
        proof.a6Quarter.action = await a6Action(page,false);
        assert.equal(proof.a6Quarter.action.selected,0);
    } else {
        assert.deepEqual([view.complete,view.disabled,view.physical], [true,false,count]);
        const ids = await page.evaluate(() => window.FinanceService.getExamQuarterView().ledger.receipts.map(row => row.id).sort());
        assert.deepEqual(ids,idsOnServer);
        proof.a6Quarter.action = await a6Action(page);
        assert.equal(proof.a6Quarter.action.selected,count-1);
        assert.deepEqual(await page.locator('#exam_filter_belt').inputValue(),belt);
    }
    if (a6Case === 'short') await a6ProfileRefresh(device);
    report('R13-A6 exact quarter proof', { scenario:a6Case, state:view.state, count:view.physical, reads:proof.a6Quarter.automatic });
}
