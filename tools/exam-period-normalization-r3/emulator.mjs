import assert from 'node:assert/strict';
import { buildInventory, captureProfile, captureTransaction, fingerprint, hash } from './inventory.mjs';
import { isExamPeriod } from './period.mjs';

const docIdOK = value => typeof value === 'string' && value.length > 0
    && !value.includes('/') && value !== '.' && value !== '..';
const verified = snapshot => snapshot.metadata.fromCache === false && snapshot.metadata.hasPendingWrites === false;
const initialPage = () => ({ rows: [], cursor: null, complete: false, queries: 0, results: 0 });

export async function openNormalizationEmulator({ testing, sdk, clubId, uid, syntheticFenceRevision = null }) {
    const projectId = process.env.GCLOUD_PROJECT;
    const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '').split(':');
    assert(/^demo-[a-z0-9-]+$/u.test(projectId ?? '') && host === '127.0.0.1' && /^\d+$/u.test(port ?? ''),
        'Use a demo Firestore Emulator on 127.0.0.1');
    assert(Number(port) > 0 && Number(port) <= 65535);
    assert(docIdOK(clubId) && docIdOK(uid));
    assert(syntheticFenceRevision === null || (typeof syntheticFenceRevision === 'string' && syntheticFenceRevision.length > 0));
    const privileged = syntheticFenceRevision !== null;
    const scope = privileged ? { projectId, clubId, uid, fenceRevision: syntheticFenceRevision } : { projectId, clubId, uid };
    const env = await testing.initializeTestEnvironment({ projectId, firestore: { host, port: Number(port) } });
    const db = env.authenticatedContext(uid, privileged ? { role: 'super_admin' } : {}).firestore();
    const clubRef = sdk.doc(db, 'clubs', clubId);
    try {
        if (privileged) assertNormalizationFence(await sdk.getDocFromServer(clubRef), syntheticFenceRevision);
        else {
            const operator = await sdk.getDocFromServer(sdk.doc(db, 'users', uid));
            const user = operator.data();
            assert(verified(operator) && user?.clubId === clubId && ['admin', 'owner'].includes(user.role)
                && !['locked', 'disabled', 'suspended'].includes(user.status), 'Authenticated demo tenant Admin or Owner required');
        }
    } catch (error) {
        await env.cleanup();
        throw error;
    }
    return createNormalizationSession({ db, sdk, scope, strictHistory: privileged, checkFence: privileged, close: () => env.cleanup() });
}

function assertNormalizationFence(snap, revision) {
    const seal = snap.data()?.examQuarterSealV1;
    assert(verified(snap) && seal?.phase === 'normalizing' && seal.revision === revision,
        'Normalization fence changed or is missing');
}

export function createNormalizationSession({ db, sdk, scope, strictHistory = false, checkFence = false, close = () => {} }) {
    const { clubId, fenceRevision } = scope;
    const { collection, deleteField, doc, documentId, getDocFromServer, getDocsFromServer,
        limit, orderBy, query, runTransaction, startAfter, where } = sdk;
    const clubRef = doc(db, 'clubs', clubId);
    const requireFence = snap => assertNormalizationFence(snap, fenceRevision);

    function newState() {
        return { scope, profiles: initialPage(), transactions: initialPage() };
    }
    function requireScope(saved) {
        assert.deepEqual(saved.scope, scope, 'Checkpoint belongs to another tenant, project or operator');
    }
    async function nextPage(name, state, pageSize) {
        const range = [orderBy(documentId()), ...(state.cursor == null ? [] : [startAfter(state.cursor)]), limit(pageSize)];
        const response = await getDocsFromServer(query(collection(db, 'clubs', clubId, name), ...range));
        assert(verified(response), 'Inventory requires acknowledged server data');
        const capture = name === 'profiles' ? captureProfile : captureTransaction;
        state.rows.push(...response.docs.map(snap => capture(snap, sdk, strictHistory)));
        state.cursor = response.docs.at(-1)?.id ?? state.cursor;
        state.queries += 1;
        state.results += response.size;
        state.complete = response.size < pageSize;
    }
    async function inventory(state = newState(), { pageSize = 300, maxPages = 8, onPage = () => {} } = {}) {
        requireScope(state);
        if (checkFence) requireFence(await getDocFromServer(clubRef));
        assert(Number.isSafeInteger(pageSize) && pageSize >= 1 && pageSize <= 500);
        assert(Number.isSafeInteger(maxPages) && maxPages >= 1 && maxPages <= 100);
        const work = structuredClone(state);
        let remaining = maxPages;
        for (const name of ['profiles', 'transactions']) {
            while (remaining > 0 && !work[name].complete) {
                await nextPage(name, work[name], pageSize);
                await onPage(work);
                remaining -= 1;
            }
        }
        if (checkFence) requireFence(await getDocFromServer(clubRef));
        const complete = work.profiles.complete && work.transactions.complete;
        return { state: work, complete, report: complete ? buildInventory(scope, work.profiles.rows, work.transactions.rows) : null };
    }
    function requirePlan(report) {
        requireScope(report);
        const { digest, ...body } = report;
        assert.equal(hash(body), digest, 'Plan has changed');
    }
    const txRef = id => doc(db, 'clubs', clubId, 'transactions', id);

    async function apply(report, journal, { operation = 'apply', maxRecords = 50, onRecord = () => {} } = {}) {
        requirePlan(report);
        assert(['apply', 'rollback'].includes(operation));
        assert(Number.isSafeInteger(maxRecords) && maxRecords >= 1 && maxRecords <= 500);
        const js = journal ? structuredClone(journal) : { scope, planDigest: report.digest, entries: {} };
        requireScope(js);
        assert.equal(js.planDigest, report.digest);
        let processed = 0;
        for (const item of report.plan) {
            assert(docIdOK(item.docId) && isExamPeriod(item.examPeriod));
            const existing = Object.hasOwn(js.entries, item.docId) ? js.entries[item.docId] : null;
            if (operation === 'apply' && ['APPLIED', 'ALREADY_NORMALIZED'].includes(existing?.result)) continue;
            if (operation === 'rollback' && existing?.result !== 'APPLIED' && !existing?.previouslyApplied) continue;
            if (processed >= maxRecords) break;
            const ref = txRef(item.docId);
            const result = await runTransaction(db, async tx => {
                if (checkFence) requireFence(await tx.get(clubRef));
                const snap = await tx.get(ref);
                if (!snap.exists()) return 'MISSING';
                const data = snap.data();
                const current = captureTransaction(snap, sdk, strictHistory);
                if (operation === 'apply') {
                    if (data.examPeriod === item.examPeriod && current.invariantDigest === item.invariantDigest) {
                        return 'ALREADY_NORMALIZED';
                    }
                    if (current.fullDigest !== item.expectedDigest) return 'SOURCE_CHANGED';
                    tx.update(ref, { examPeriod: item.examPeriod });
                    return 'APPLIED';
                }
                if (current.fullDigest === item.expectedDigest) return 'ALREADY_RESTORED';
                if (data.examPeriod !== item.examPeriod || current.invariantDigest !== item.invariantDigest) return 'SOURCE_CHANGED';
                tx.update(ref, { examPeriod: item.previous.present ? item.previous.value : deleteField() });
                return 'ROLLED_BACK';
            });
            const entry = { operation, result };
            if (operation === 'rollback' && ['SOURCE_CHANGED', 'MISSING'].includes(result)) entry.previouslyApplied = true;
            Object.defineProperty(js.entries, item.docId, { value: entry, configurable: true, enumerable: true, writable: true });
            await onRecord(js, item.docId, result);
            processed += 1;
            if (['SOURCE_CHANGED', 'MISSING'].includes(result)) break;
        }
        const entries = Object.values(js.entries);
        const expected = operation === 'apply' ? ['APPLIED', 'ALREADY_NORMALIZED'] : ['ROLLED_BACK', 'ALREADY_RESTORED'];
        const completed = entries.filter(entry => expected.includes(entry.result)).length;
        // An already-normalized row without an acknowledged local write needs manual reconciliation before rollback.
        const outstanding = operation === 'apply' ? report.plan.length - completed
            : entries.filter(e => !expected.includes(e.result)).length;
        return { journal: js, processed, completed, outstanding, complete: outstanding === 0 };
    }

    async function quarterEvidence(period, { pageSize = 300, maxPages = 8 } = {}) {
        assert(isExamPeriod(period));
        assert(Number.isSafeInteger(pageSize) && pageSize >= 1 && pageSize <= 500);
        assert(Number.isSafeInteger(maxPages) && maxPages >= 1 && maxPages <= 100);
        const ids = new Map();
        let cursor = null, results = 0;
        for (let count = 1; count <= maxPages; count += 1) {
            const resp = await getDocsFromServer(query(collection(db, 'clubs', clubId, 'transactions'),
                where('examPeriod', '==', period), orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
            assert(verified(resp), 'Period evidence requires acknowledged server data');
            for (const row of resp.docs) ids.set(row.id, { docId: row.id, digest: fingerprint(row.data(), sdk) });
            results += resp.size;
            cursor = resp.docs.at(-1)?.id ?? cursor;
            if (resp.size < pageSize || count === maxPages) {
                return { period, rows: [...ids.values()], queries: count, results,
                    completeForField: resp.size < pageSize, negativePaymentAuthority: false };
            }
        }
    }
    return { scope, newState, inventory, apply, quarterEvidence, close };
}
