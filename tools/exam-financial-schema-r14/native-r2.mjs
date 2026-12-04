import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument, financialTransactionReferences } from '../../js/core/examFinancialDocument.js';
import { certifyExamQuarter } from '../../js/services/examQuarterCertification.js';
import { FinanceService } from '../../js/services/finance.service.js';
import { InventoryService } from '../../js/services/inventory.service.js';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
const output = process.argv[2];
assert(port && output);
const projectId = 'demo-exam-authority-r14-r2';
const tenant = 'authority-demo';
const period = '2026-Q4';
const admin = 'demo-site-admin';
const secondAdmin = 'demo-site-admin-b';
const operator = 'demo-site-operator';
const otherOperator = 'demo-other-operator';
const profileIds = ['paid', 'mixed', 'fresh', 'race', 'blocked', 'wrong-claim', 'base', 'minimal', 'form-test'];
const profileRows = Object.fromEntries(profileIds.map(id => [id, { status: 'active', branch: 'CS1', belt: 'Đai vàng - Cấp 7', displayName: 'Võ sinh ' + id }]));
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: Number(port), rules: fs.readFileSync('firestore.rules', 'utf8') } });
const owner = env.authenticatedContext(operator, { role: 'super_admin' }).firestore();
const competitor = env.authenticatedContext(otherOperator, { role: 'super_admin' }).firestore();
const site = env.authenticatedContext(admin).firestore();
const otherSite = env.authenticatedContext(secondAdmin).firestore();
const references = financialTransactionReferences(sdk);
const rcp = (db, id) => references.doc(db, 'clubs', tenant, 'transactions', id);
const rawRcp = (db, id) => sdk.doc(db, 'clubs', tenant, 'transactions', id);
const club = db => sdk.doc(db, 'clubs', tenant);
const quarter = (db, q = period) => sdk.doc(db, 'clubs', tenant, 'examObligations', q);
const claim = (db, id, q = period) => sdk.doc(quarter(db, q), 'participants', id);
const profile = (db, id) => sdk.doc(club(db), 'profiles', id);
const app = fs.readFileSync('app.js', 'utf8');
const buildStart = app.indexOf('window.buildPaymentBundleTransaction = function');
const buildEnd = app.indexOf('// Phase 4K-5E: getAccountingComponents', buildStart);
assert(buildStart > -1 && buildEnd > buildStart);
const sandbox = { window: { _fb_init: { accountingComponents } } };
sandbox.window.window = sandbox.window;
vm.runInNewContext(fs.readFileSync('js/core/transactionCanonicalBoundary.js', 'utf8'), sandbox);
sandbox._canonicalTxPayload = sandbox.window.canonicalizeTransactionForWrite;
vm.runInNewContext(app.slice(buildStart, buildEnd), sandbox);
const bundle = (parts, id = 'mixed') => JSON.parse(JSON.stringify(sandbox.window.buildPaymentBundleTransaction({
    studentName: id, profileId: id, branch: 'CS1', date: '2026-12-03', refMonth: '2026-12', components: parts,
})));
const expand = data => JSON.parse(JSON.stringify(sandbox.window.expandTransactionComponentsForAccounting(data)));
const reports = [];
const accepted = (name, fields = {}) => { reports.push({ name, status: 'PASS', ...fields }); console.log(name + ': PASS'); };
const legacyPayment = (profileId, q = 4) => ({ type: 'Lệ phí thi', profileId, amount: 250000, examTitle: `Thi Quý ${q}/2026`,
    date: q === 4 ? '2026-11-10' : '2026-07-15', txMonth: q === 4 ? '2026-11' : '2026-07', branch: 'CS1' });
const docWrites = { serverPoint: 0, serverQuery: 0 };

function useAdmin(db, uid, month = '2026-12') {
    const auth = { currentUser: { uid } };
    globalThis.document = { getElementById: id => id === 'filterMonth' ? { value: month } : null };
    globalThis.window = { userRole: 'admin', __verifiedAuthContextState: {
        clubId: tenant, uid, role: 'admin', generation: 1, sessionEpoch: 1, authGeneration: 1, ready: true,
    }, __store: { clubId: tenant, db, auth, profiles: profileRows, selectedMonth: month,
        colRef: references.collection(club(db), 'transactions'), transactions: [], allTransactions: [],
    }, _fb_init: { ...sdk, ...references,
        async getDocFromServer(...args) { docWrites.serverPoint++; return sdk.getDocFromServer(...args); },
        async getDocsFromServer(...args) { docWrites.serverQuery++; return sdk.getDocsFromServer(...args); },
    }, canonicalizeTransactionForWrite: (...args) => structuredClone(sandbox.window.canonicalizeTransactionForWrite(...args)),
    canonicalizeTransactionPatch: (...args) => structuredClone(sandbox.window.canonicalizeTransactionPatch(...args)) };
}

try {
    await env.clearFirestore();
    const legacyBundle = bundle([{ kind: 'inventoryDebt', type: 'Thu nợ kho', label: 'Kho demo', amount: 50000, relatedInvId: 'legacy-debt-one', qty: 1 }]);
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        const batch = sdk.writeBatch(db);
        batch.set(club(db), { clubName: 'R14 demo', examEnabled: true, accountStatus: 'active' });
        for (const uid of [admin, secondAdmin]) batch.set(sdk.doc(db, 'users', uid), { role: 'admin', clubId: tenant, status: 'active' });
        for (const [id, fields] of Object.entries(profileRows)) batch.set(profile(db, id), fields);
        batch.set(quarter(db), { schema: 'automatic-quarter-v1', historyDigest: 'a'.repeat(64), blockedProfiles: [], incomplete: false });
        batch.set(rawRcp(db, 'legacy-exam-one'), legacyPayment('paid'));
        batch.set(rawRcp(db, 'legacy-exam-two'), legacyPayment('paid'));
        batch.set(rawRcp(db, 'unresolved-other-quarter'), legacyPayment('unknown', 3));
        batch.set(rawRcp(db, 'legacy-ordinary'), legacyBundle);
        batch.set(rawRcp(db, 'prior-ordinary-expense'), { type: 'Chi phí', amount: 30000, date: '2026-12-02', txMonth: '2026-12', branch: 'CS1', description: 'Chi thử nghiệm' });
        batch.set(rawRcp(db, 'claim-links-ordinary'), { type: 'Học phí', amount: 250000, date: '2026-11-02', txMonth: '2026-11', branch: 'CS1' });
        batch.set(claim(db, 'wrong-claim'), { receiptId: 'claim-links-ordinary', origin: 'history', amount: 250000 });
        await batch.commit();
    });

    useAdmin(site, admin);
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName: 'fresh', amount: 250000 })).status, 'UNKNOWN');
    await assert.rejects(certifyExamQuarter({ db: site, sdk, clubId: tenant, period, operatorUid: admin }), { code: 'permission-denied' });
    accepted('Old automatic record and ordinary Admin cannot authorize R2 certification');

    await assert.rejects(sdk.updateDoc(rcp(site, 'legacy-ordinary'), { description: 'Đổi trước đối soát' }), { code: 'permission-denied' });
    assert.equal((await sdk.getDocFromServer(rcp(site,'legacy-ordinary'))).data().amount, 50000);
    accepted('Legacy bundle remains readable and requires classification before mutation');

    let revision;
    let pause;
    const waitForOwner = new Promise(resolve => { pause = resolve; });
    let continueOwner;
    const pauseOwner = new Promise(resolve => { continueOwner = resolve; });
    const interrupt = new Error('Deliberate test interruption after obtaining an exclusive fence');
    const first = certifyExamQuarter({ db: owner, sdk, clubId: tenant, period, operatorUid: operator,
        async onStage(stage, value) {
            if (stage === 'fence-acquired') { revision = value.revision; pause(); await pauseOwner; throw interrupt; }
        } });
    const owned = first.catch(error => { pause(); throw error; });
    owned.catch(() => {});
    await waitForOwner;
    if (!revision) await owned;
    try {
        await assert.rejects(certifyExamQuarter({ db: competitor, sdk, clubId: tenant, period, operatorUid: otherOperator }), { code: 'exam/history-busy' });
        await assert.rejects(sdk.updateDoc(profile(site, 'fresh'), { memberId: 'new-identity' }), { code: 'permission-denied' });
        await assert.rejects(sdk.updateDoc(rcp(site, 'prior-ordinary-expense'), { description: 'Đang khóa' }), { code: 'permission-denied' });
        assert.equal((await sdk.getDocFromServer(quarter(site))).data().phase, 'PREPARING');
        await assert.rejects(sdk.setDoc(claim(owner, 'fresh'), {
            receiptId: 'claim-links-ordinary', origin: 'history', amount: 250000, verifiedR14: revision,
        }), { code: 'permission-denied' });
        await assert.rejects(sdk.updateDoc(rawRcp(site, 'legacy-ordinary'), { financialClassificationR14: {
            receiptId: 'legacy-ordinary', status: 'VERIFIED_NON_EXAM', revision, sourceDigest: 'a'.repeat(64),
        } }), { code: 'permission-denied' });
        accepted('Server refuses a false historical claim and an Admin classification stamp');
    } finally { continueOwner(); }
    await assert.rejects(owned, error => error === interrupt);
    const result = await certifyExamQuarter({ db: owner, sdk, clubId: tenant, period, operatorUid: operator, resumeRevision: revision });
    assert.equal(result.certificate.phase, 'ACTIVE');
    assert.equal(result.certificate.revision, revision);
    assert.equal(result.certificate.blockedProfiles['wrong-claim'], 'HISTORICAL_CLAIM_MISMATCH');
    assert.equal(result.duplicateReceipts.find(row => row.profileId === 'paid').receipts.length, 2);
    const old = (await sdk.getDocFromServer(claim(site, 'paid'))).data();
    assert.equal(old.receiptId, 'legacy-exam-one');
    assert.equal(old.verifiedR14, revision);
    assert.equal((await sdk.getDocFromServer(rawRcp(site, 'legacy-exam-two'))).data().amount, 250000);
    accepted('Exclusive pre-inventory fence, interruption, resume, historical evidence and duplicate cash', {
        reads: result.readPages, documents: result.certificate.proof, writes: result.writes, writeBatches: result.writeBatches,
    });

    useAdmin(site, admin);
    const certifiedOrdinary = (await sdk.getDocFromServer(rawRcp(site, 'legacy-ordinary'))).data();
    assert.equal(certifiedOrdinary.financialClassificationR14.status, 'VERIFIED_NON_EXAM');
    await InventoryService.updateTransaction('legacy-ordinary', { description: 'Ghi chú đã đối soát' });
    const edited = (await sdk.getDocFromServer(rawRcp(site, 'legacy-ordinary'))).data();
    assert.equal(edited.description, 'Ghi chú đã đối soát');
    assert.equal(edited.amount, certifiedOrdinary.amount);
    assert.deepEqual(edited.components, certifiedOrdinary.components);
    assert.deepEqual(edited.financialClassificationR14, certifiedOrdinary.financialClassificationR14);
    await FinanceService.deleteTransaction('legacy-ordinary');
    assert.equal((await sdk.getDocFromServer(rawRcp(site, 'legacy-ordinary'))).exists(), false);
    const existingExpense = (await sdk.getDocFromServer(rawRcp(site, 'prior-ordinary-expense'))).data();
    await FinanceService.updateExpenseTransaction({ ...existingExpense, id: 'prior-ordinary-expense' }, { amount: 31000 });
    assert.equal((await sdk.getDocFromServer(rawRcp(site, 'prior-ordinary-expense'))).data().amount, 31000);
    accepted('Legacy bundle note and deletion, and ordinary expense correction through production owners');

    for (const count of [14, 26, 45, 60, 90]) {
        const source = bundle(Array.from({ length: count }, (_, index) => ({ kind: 'inventoryDebt', type: 'Thu nợ kho',
            label: `Dụng cụ ${index + 1}`, amount: 50000 + index * 1000, relatedInvId: `stock-sale-${index + 1}`, qty: 1 })));
        useAdmin(site, admin);
        const { txIds } = await FinanceService.commitAtomicWritePlan({ transactions: [{ data: source }] });
        const wire = (await sdk.getDocFromServer(rawRcp(site, txIds[0]))).data();
        const normalized = (await sdk.getDocFromServer(rcp(site, txIds[0]))).data();
        assert.equal(wire.financialSchemaR14, 'typed-payment-parts-v2');
        assert.equal(wire.amount, source.amount);
        assert.deepEqual(normalized.components, source.components);
        assert.deepEqual(expand(normalized), expand(source));
        accepted(`Actual inventory-debt bundle of ${count} components`, { amount: wire.amount });
    }

    useAdmin(site, admin);
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName: 'wrong-claim', amount: 250000 })).status, 'REVIEW_REQUIRED');
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName: 'paid', amount: 250000 })).status, 'PAID');
    docWrites.serverPoint = 0; docWrites.serverQuery = 0;
    const approved = await FinanceService.requireExamUnpaidForWrite({ studentName: 'mixed', amount: 250000 });
    assert.equal(approved.status, 'VERIFIED_UNPAID');
    assert.deepEqual(docWrites, { serverPoint: 3, serverQuery: 0 });
    const mixed = bundle([{ kind: 'tuition', type: 'Học phí', amount: 500000, packageMonths: ['2026-12'], month: '2026-12' },
        { kind: 'exam', type: 'Lệ phí thi', amount: 250000, examTitle: 'Thi Quý 4/2026' }, { kind: 'other', type: 'Thu khác', amount: 50000 }]);
    const written = await FinanceService.commitAtomicWritePlan({ transactions: [{ data: mixed, examIntent: approved.intent }],
        profileUpdates: [{ studentName: 'mixed', data: { paidUntil: '2026-12' } }] });
    const mixedWire = (await sdk.getDocFromServer(rawRcp(site, written.txIds[0]))).data();
    assert.equal(mixedWire.amount, 800000);
    assert.equal(mixedWire.ordinaryAmountR14, 550000);
    assert.equal(mixedWire.examAmount, 250000);
    assert.equal((await sdk.getDocFromServer(profile(site, 'mixed'))).data().paidUntil, '2026-12');
    assert.equal((await sdk.getDocFromServer(claim(site, 'mixed'))).data().receiptId, written.txIds[0]);
    accepted('Native verified negative authority and atomic mixed writer', { clientReadsBeforeCommit: { ...docWrites }, total: 800000 });

    const direct = { type: 'Lệ phí thi', profileId: 'race', amount: 250000, date: '2026-12-03', txMonth: '2026-12', branch: 'CS1', examTitle: 'Thi Quý 4/2026' };
    const left = await FinanceService.requireExamUnpaidForWrite({ studentName: 'race', amount: 250000 });
    useAdmin(otherSite, secondAdmin);
    const right = await FinanceService.requireExamUnpaidForWrite({ studentName: 'race', amount: 250000 });
    useAdmin(site, admin);
    const attemptA = FinanceService.commitAtomicWritePlan({ transactions: [{ data: direct, examIntent: left.intent }] });
    useAdmin(otherSite, secondAdmin);
    const attemptB = FinanceService.commitAtomicWritePlan({ transactions: [{ data: direct, examIntent: right.intent }] });
    const outcomes = await Promise.allSettled([attemptA, attemptB]);
    assert.equal(outcomes.filter(value => value.status === 'fulfilled').length, 1);
    const raceClaim = (await sdk.getDocFromServer(claim(site, 'race'))).data();
    assert(outcomes.some(value => value.status === 'fulfilled' && value.value.txIds[0] === raceClaim.receiptId));
    accepted('Two independent clients commit one fee and one claim');

    useAdmin(site, admin);
    const form = await FinanceService.requireExamUnpaidForWrite({ studentName: 'fresh', amount: 250000 });
    const ordinaryForm = { ...direct, type: 'Học phí + Lệ phí thi', profileId: 'fresh', amount: 750000,
        tuitionAmount: 500000, examAmount: 250000, packageMonths: ['2026-12'] };
    const formWrite = await FinanceService.commitAtomicWritePlan({ transactions: [{ data: ordinaryForm, examIntent: form.intent }] });
    assert.deepEqual((await sdk.getDocFromServer(rcp(site, formWrite.txIds[0]))).data().components.map(({ kind, amount }) => [kind, amount]),
        [['tuition', 500000], ['exam', 250000]]);
    accepted('Original Tuition form scalar inputs preserve both components');

    useAdmin(site, admin);
    const gift = { type: 'Tặng Võ phục', amount: 0, relatedInvId: 'gift-inventory-id', date: '2026-12-03', branch: 'CS1' };
    const {txIds: giftIds} = await FinanceService.commitAtomicWritePlan({ transactions: [{data:gift}] });
    assert.equal((await sdk.getDocFromServer(rcp(site,giftIds[0]))).data().amount,0);
    accepted('A zero-price Inventory gift keeps its ordinary finance receipt');

    const wire = encodeFinancialDocument({ ...direct, profileId: 'base', examAmount: 250000,
        examPeriod: period, examWriteRevision: result.certificate.revision });
    const claimPayload = { amount: 250000, origin: 'payment', authorityRevision: result.certificate.revision };
    await assert.rejects(sdk.setDoc(rawRcp(site, 'no-claim'), wire), { code: 'permission-denied' });
    await assert.rejects(sdk.setDoc(claim(site, 'base'), { ...claimPayload, receiptId: 'no-receipt' }), { code: 'permission-denied' });
    await assert.rejects(sdk.setDoc(rawRcp(site, 'legacy-exam-draft'), legacyPayment('base')), { code: 'permission-denied' });
    for (const [name, changes] of [
        ['unbalanced-amount', {amount: 260000}],
        ['unsupported-legacy-field', {paymentComponents: []}],
        ['wrong-group-type', {paymentPartsR14: {tuition:{}}}],
        ['wrong-exam-display', {examDisplayR14: null}],
    ]) {
        const batch = sdk.writeBatch(site);
        batch.set(rawRcp(site, name), { ...wire, ...changes });
        batch.set(claim(site, 'base'), { ...claimPayload, receiptId: name });
        await assert.rejects(batch.commit(), { code: 'permission-denied' }, name);
    }
    for (const [name, profileId, amount, quarterId] of [
        ['amount-mismatch','base',260000,period],
        ['profile-mismatch','minimal',250000,period],
        ['period-mismatch','base',250000,'2027-Q1'],
    ]) {
        const batch = sdk.writeBatch(site);
        batch.set(rawRcp(site, name), wire);
        batch.set(claim(site,profileId,quarterId), { ...claimPayload, receiptId: name, amount });
        batch.update(profile(site,'base'), {paidUntil:'2026-12'});
        await assert.rejects(batch.commit(), { code: 'permission-denied' }, name);
        assert.equal((await sdk.getDocFromServer(rawRcp(site,name))).exists(),false);
        assert.deepEqual((await sdk.getDocFromServer(profile(site,'base'))).data(),profileRows.base);
    }
    assert.equal((await sdk.getDocFromServer(claim(site,'base'))).exists(),false);
    accepted('Rules reject invalid schemas, legacy Exam, orphan writes and mismatched atomic plans',{partialCommitCount:0,orphanClaimCount:0});

    const encodedMixed = encodeFinancialDocument({ ...mixed, profileId:'minimal',
        examPeriod:period, examWriteRevision:result.certificate.revision });
    const { examDisplayR14, ...withoutDisplay } = encodedMixed;
    assert(examDisplayR14);
    const batch = sdk.writeBatch(site);
    batch.set(rawRcp(site,'valid-no-display'),withoutDisplay);
    batch.set(claim(site,'minimal'),{ ...claimPayload, receiptId:'valid-no-display' });
    await batch.commit();
    const canonical = (await sdk.getDocFromServer(rcp(site,'valid-no-display'))).data();
    assert.equal(canonical.components.find(part=>part.kind==='exam').amount,250000);
    assert.equal(expand(canonical).reduce((sum,part)=>sum+part.amount,0),800000);
    const malformed = { ...wire, amount:100000, examAmount:0, ordinaryAmountR14:100000, type:'Học phí', paymentPartsR14:{tuition:[null]} };
    assert(decodeFinancialDocument(malformed).financialIntegrityR14);
    accepted('Valid missing display produces identical ledger and mixed accounting', {wireAmount:800000,examAmount:250000});

    const priorQuarter = await certifyExamQuarter({ db: owner, sdk, clubId: tenant, period: '2026-Q3', operatorUid: operator });
    assert.equal(priorQuarter.certificate.phase, 'REVIEW_REQUIRED');
    useAdmin(site, admin, '2026-08');
    assert.equal((await FinanceService.resolveExamPaymentForWrite({ studentName: 'blocked', amount: 250000 })).status, 'REVIEW_REQUIRED');
    accepted('Relevant unresolved history blocks its own quarter');

    const proof = { status: 'PASS', projectId, tested: 'actual integrated R2 Rules, privileged certification and app FinanceService', cases: reports };
    fs.writeFileSync(output, JSON.stringify(proof, null, 2) + '\n');
    console.log(JSON.stringify(proof));
} finally {
    await env.cleanup();
}
