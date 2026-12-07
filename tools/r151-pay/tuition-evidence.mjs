import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [source, variant, output] = process.argv.slice(2);
assert(source && ['red', 'green'].includes(variant) && output);
globalThis.window = globalThis;
const imported = (file) => import(pathToFileURL(path.join(path.resolve(source), file)).href);
const { runtimeHash } = await imported('tools/v11r2/cutover.mjs');
await imported('js/core/tuitionDebtCanonical.js');
const { FinanceService } = await imported('js/services/finance.service.js');
const { TuitionCommandBoundary } = await imported('js/core/tuitionCommandBoundary.js');
window.FinanceService = FinanceService;
window.userRole = 'admin';
window.getCanonicalTransactionReadMode = () => 'legacy';
window.getProfilesListenerMetrics = () => ({ fullAuthorityComplete: true, authorityServerConfirmed: true });
window.guardFinancialWriteIntent = () => true;
const clubId = 'demo-tuition-proof';
const month = '2026-12';
const sibling = '2027-01';
const profile = { profileId: 'p', displayName: 'Demo Same Name', branch: 'CS1' };
const server = { fromCache: false, hasPendingWrites: false };
const cases = [];
const receipt = (id, payer = 'p', months = [month]) => ({
    id,
    data: () => ({
        id: 'embedded-id', type: 'Học phí', amount: 100000, date: month + '-01',
        txMonth: month, profileId: payer, studentName: profile.displayName, branch: 'CS1',
        packageMonths: months, accountingMonths: months,
    }),
});
const expense = (index) => ({
    id: String(index).padStart(3, '0'),
    data: () => ({ type: 'Chi phí', amount: 1000, date: '2026-09-01', txMonth: '2026-09', branch: 'CS1' }),
});
const other = Array.from({ length: 201 }, (_, index) => expense(index));
const marker = (months, { club = clubId, revision = 'demo-fin-revision' } = {}) => ({
    canonicalTransactionReadVersion: 1, canonicalTransactionReadMonths: months,
    financialMonthCoverage: {
        clubId: club, revision, schema: 'r14-financial-month-coverage-v1',
        months: Object.fromEntries(months.map(value => [value, {
            receipts: 0, unresolved: 0, idDigest: 'a'.repeat(64), totalsDigest: 'b'.repeat(64),
        }])),
    },
});
const periodMonths = (length) => Array.from({ length }, (_, index) => {
    const shifted = new Date(Date.UTC(2026, 11 + index, 1));
    return shifted.toISOString().slice(0, 7);
});
const sdkError = (code, message) => Object.assign(new Error(message), { code });
const runCase = async (test, options, expected) => {
    const rows = options.rows || [];
    const auth = { clubId, uid: 'fixture-admin', generation: 1, sessionEpoch: 1, ready: true, role: 'admin' };
    window.__verifiedAuthContextState = auth;
    window.__receiptSettingsAuthority = null;
    const currentProfile = { ...profile, ...options.profile };
    window.__store = {
        clubId, db: {}, profiles: { p: currentProfile, ...(options.sameName ? { peer: { ...profile, profileId: 'peer' } } : {}) },
    };
    window.allProfiles = window.__store.profiles;
    const parent = { id: clubId };
    const reads = { point: 0, count: 0, pages: 0, listeners: 0, commit: 0, filters: [] };
    const selected = (ref) => {
        const field = ref.filters.find(filter => filter.field);
        return rows.filter(row => !field || [field.value].flat().some(value => row.data().accountingMonths?.includes(value)));
    };
    const response = async (ref) => {
        reads.pages++;
        const candidates = selected(ref);
        const after = ref.filters.find(filter => filter.cursor)?.cursor;
        const limit = ref.filters.find(filter => filter.limit).limit;
        const page = candidates.slice(after ? candidates.indexOf(after) + 1 : 0, (after ? candidates.indexOf(after) + 1 : 0) + limit);
        const docs = options.page ? await options.page(page, reads.pages, auth) : page;
        return { docs, size: docs.length, empty: docs.length === 0, metadata: options.pageMetadata || server };
    };
    window._fb_init = {
        collection: () => ({ id: 'transactions', parent }),
        doc: (...parts) => ({ parts }),
        query: (ref, ...filters) => ({ ref, filters }),
        limit: (limit) => ({ limit }),
        where: (field, op, value) => ({ field, op, value }),
        startAfter: (cursor) => ({ cursor }),
        getDocFromServer: async () => {
            reads.point++;
            const config = options.configAt ? options.configAt(reads.point) : options.config;
            return { data: () => config || {}, metadata: options.settingsMetadata || server };
        },
        getCountFromServer: async (ref) => {
            reads.count++;
            reads.filters.push(ref.filters.map(filter => filter.field || filter.limit));
            const count = Math.min(selected(ref).length, ref.filters.find(filter => filter.limit).limit);
            return { data: () => ({ count }) };
        },
        getDocsFromServer: response,
        onSnapshot: () => { reads.listeners++; throw Error('Unexpected listener'); },
    };
    if (options.noCount) delete window._fb_init.getCountFromServer;
    const oldCommit = FinanceService.commitAtomicWritePlan;
    FinanceService.commitAtomicWritePlan = async () => { reads.commit++; return { txIds: ['demo-fixture'] }; };
    const months = options.months || [month];
    const expectedContext = FinanceService.captureFinancialWriteContext();
    try {
        const decision = await TuitionCommandBoundary.resolveTuitionSettlementForWrite({
            profile: currentProfile, studentName: 'p', targetMonths: months, expectedContext,
        });
        assert.equal(decision.status, expected.status, test);
        if (expected.code) assert.equal(decision.code, expected.code, test);
        if (expected.blocked) assert.deepEqual(Object.keys(decision.evidence.blocked), expected.blocked);
        if (expected.reads) assert.deepEqual([reads.point, reads.count, reads.pages], expected.reads, test);
        let verification;
        if (variant === 'green' && expected.code && decision.status === 'UNKNOWN') {
            const error = TuitionCommandBoundary.tuitionWriteDecisionError(decision);
            verification = error.verification;
            assert.equal(error.code, expected.code);
            assert.deepEqual(error.verification.targetMonths, months);
            assert(!JSON.stringify(error.verification).includes('console.firebase.google.com'));
            if (expected.indexRequired !== undefined) assert.equal(error.verification.indexRequired === true, expected.indexRequired);
            if (expected.coverageReasons) assert.deepEqual(error.verification.coverage,
                {legacyCap:200,legacyCountAtLeast:201,reasonsByMonth:expected.coverageReasons});
        }
        if (expected.verifyNoCommit) {
            const result = await TuitionCommandBoundary.collectTuition({
                studentName: 'p', months, branch: 'CS1', amount: 100000, expectedContext,
            });
            assert.equal(result.ok, false);
            assert.equal(reads.commit, 0);
        }
        assert.equal(reads.listeners, 0);
        cases.push({
            test, status: decision.status, code: decision.code, months,
            verifiedMonths: decision.evidence?.verifiedMonths, blocked: decision.evidence?.blocked, reads,
            diagnostic: decision.evidence?.diagnostic, verification,
        });
    } finally {
        FinanceService.commitAtomicWritePlan = oldCommit;
    }
};
const green = variant === 'green';
await runCase('legacy-paid-full', { rows: [receipt('paid')] }, { status: 'PAID', reads: [1, 1, 1] });
await runCase('legacy-server-page-missing-paid-receipt', { rows: [receipt('paid')], page: () => [] },
    green ? { status: 'UNKNOWN', code: 'finance/source-count-mismatch', reads: [1, 1, 1], verifyNoCommit: true }
        : { status: 'VERIFIED_UNPAID', reads: [1, 1, 1] });
await runCase('legacy-duplicate-physical-id', { rows: [receipt('paid')], page: (docs) => [docs[0], docs[0]] },
    { status: 'UNKNOWN', code: green ? 'finance/source-count-mismatch' : 'finance/coverage-changed', reads: [1, 1, 1] });
await runCase('legacy-at-cap', { rows: other.slice(0, 200) }, { status: 'VERIFIED_UNPAID', reads: [1, 1, 1] });
await runCase('legacy-over-cap', { rows: other }, { status: 'UNKNOWN', code: 'finance/report-coverage-unverified',
    reads: [1, 1, 0], coverageReasons: {[month]:'canonical-version-unverified'} });
await runCase('canonical-above-cap', { rows: other, config: marker([month]) },
    { status: 'VERIFIED_UNPAID', reads: [2, green ? 1 : 0, 1] });
await runCase('canonical-small-page-omits-paid', { rows: [receipt('paid')], config: marker([month]), page: () => [] },
    green ? { status: 'UNKNOWN', code: 'finance/source-count-mismatch', reads: [1, 1, 1], verifyNoCommit: true }
        : { status: 'VERIFIED_UNPAID', reads: [2, 0, 1] });
await runCase('canonical-wrong-club', { rows: other, config: marker([month], { club: 'other-club' }) },
    { status: 'UNKNOWN', code: 'finance/report-coverage-unverified', reads: [1, 1, 0],
        coverageReasons: {[month]:'coverage-club-mismatch'} });
if (green) await runCase('canonical-month-without-coverage-marker', {
    rows: other, config:{canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[month]},
}, { status:'UNKNOWN', code:'finance/report-coverage-unverified', reads:[1,1,0], verifyNoCommit:true,
    coverageReasons:{[month]:'coverage-marker-missing'} });
await runCase('canonical-revision-changes',
    { configAt: (read) => marker([month], { revision: 'revision-' + read }) },
    { status: 'UNKNOWN', code: 'finance/coverage-changed', reads: [2, green ? 1 : 0, 1] });
await runCase('package-one-month-unverified', { rows: other, months: periodMonths(3), config: marker(periodMonths(3).slice(0, 2)) },
    { status: 'UNKNOWN', code: 'finance/report-coverage-unverified', blocked: ['2027-02'],
        coverageReasons:{'2027-02':'canonical-month-not-enabled'} });
for (const size of [1, 3, 6, 9, 12]) {
    const months = periodMonths(size);
    await runCase('verified-period-' + size, { rows: other, months, config: marker(months) },
        { status: 'VERIFIED_UNPAID', reads: [2, green ? 1 : 0, 1] });
}
await runCase('paid-part-of-package', { rows: [receipt('paid')], months: [month, sibling] }, { status: 'PARTIAL_SETTLED' });
await runCase('fee-exempt', { profile: { feeExempt: true } }, { status: 'NON_CHARGEABLE', reads: [0, 0, 0] });
await runCase('skip-month', { profile: { skippedMonths: [month] } }, { status: 'NON_CHARGEABLE', reads: [0, 0, 0] });
await runCase('same-name-other-id', { rows: [receipt('other', 'peer')], sameName: true }, { status: 'VERIFIED_UNPAID' });
await runCase('same-name-legacy-ambiguous', { rows: [receipt('legacy', '')], sameName: true },
    { status: 'UNKNOWN', code: 'TUITION_PARTICIPANT_UNVERIFIED' });
for (const error of [
    sdkError('permission-denied', 'Fixture disallowed'),
    sdkError('unavailable', 'Fixture network'),
    sdkError('failed-precondition', 'The query requires an index. https://console.firebase.google.com/fixture'),
    sdkError('failed-precondition', 'Fixture other unmet precondition'),
]) {
    await runCase(error.code + ' ' + (error.message.includes('index') ? 'index' : 'other'), { page: () => { throw error; } },
        { status: 'UNKNOWN', code: error.code, indexRequired: error.message.includes('requires an index') });
}
await runCase('cached-page', { pageMetadata: { ...server, fromCache: true } },
    { status: 'UNKNOWN', code: 'finance/snapshot-unverified' });
await runCase('pending-page', { pageMetadata: { ...server, hasPendingWrites: true } },
    { status: 'UNKNOWN', code: 'finance/snapshot-unverified' });
await runCase('logout-during-legacy-page', { page: (_, number, auth) => { auth.ready = false; return []; } },
    { status: 'UNKNOWN', code: 'FINANCE_EVIDENCE_CONTEXT_STALE', reads: [1, 1, 1] });
if (green) {
    if (FinanceService.getCurrentMonthProjection) {
        await runCase('canonical-page-outside-verified-month', {
            rows:[receipt('paid')],config:marker([month]),page:()=>[receipt('unrelated','peer',[sibling])],
        }, {status:'UNKNOWN',code:'finance/source-scope-mismatch',reads:[1,1,1],verifyNoCommit:true});
        await runCase('transaction-listener-epoch-changes-during-page', {
            page:(docs)=>{ window.__store._activeTxProjectionEpoch = {}; return docs; },
        }, {status:'UNKNOWN',code:'FINANCE_EVIDENCE_CONTEXT_STALE',reads:[1,1,1]});
    }
    await runCase('sdk-without-server-count', { noCount: true },
        { status: 'UNKNOWN', code: 'finance/source-count-unverified', reads: [1, 0, 0] });
    await runCase('settings-listener-observes-change-during-legacy-page', {
        page: (rows, number, auth) => {
            window.__receiptSettingsAuthority = {ready:true,clubId,
                principal:JSON.stringify([auth.uid,auth.clubId,auth.generation,auth.role,auth.coachBranch,auth.ready]),
                config:marker([month])};
            return rows;
        },
    }, { status: 'UNKNOWN', code: 'finance/coverage-changed', reads: [1, 1, 1] });
    const timeout = globalThis.setTimeout;
    globalThis.setTimeout = (callback, milliseconds, ...args) => timeout(callback, milliseconds === 20000 ? 5 : milliseconds, ...args);
    try {
        await runCase('unreturned-sdk-page-expires', { page: () => new Promise(() => {}) },
            { status: 'UNKNOWN', code: 'finance/read-timeout', reads: [1, 1, 1] });
    } finally {
        globalThis.setTimeout = timeout;
    }
}
fs.writeFileSync(output, JSON.stringify({ variant, status: 'PASS', runtimeSHA256: runtimeHash(path.resolve(source)), cases }, null, 2) + '\n');
console.log(variant, cases.length, 'tuition evidence cases');
