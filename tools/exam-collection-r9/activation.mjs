import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createNormalizationSession } from '../exam-period-normalization-r3/emulator.mjs';
import { hash, buildInventory } from '../exam-period-normalization-r3/inventory.mjs';
import { reviewExamHistory, verifyNormalizedHistory } from '../exam-active-quarter-r5/historical.mjs';
import { isExamPeriod } from '../../js/core/examPeriod.js';

const same = isDeepStrictEqual;
const server = snapshot => snapshot.metadata.fromCache === false && snapshot.metadata.hasPendingWrites === false;
const readAuthority = snapshot => snapshot.data()?.examQuarterSealV1 ?? null;
const activeSchema = 'guarded-receipt-v1';

async function inventory(session) {
    let result;
    do { result = await session.inventory(result?.state, { pageSize: 300, maxPages: 25 }); }
    while (!result.complete);
    return result;
}

function selectQuarters(report, periods) {
    const { digest: previous, ...body } = report;
    body.plan = body.plan.filter(row => periods.includes(row.examPeriod));
    return { ...body, digest: hash(body) };
}

export async function planExamActivation({ db, sdk, scope, periods }) {
    assert(periods?.length && periods.every(isExamPeriod) && new Set(periods).size === periods.length, 'Select exact YYYY-Qn quarters');
    assert(scope?.clubId && scope?.uid && scope?.fenceRevision && scope.projectId === db.app.options.projectId, 'Invalid activation scope');
    const club = sdk.doc(db, 'clubs', scope.clubId);
    const first = await sdk.getDocFromServer(club);
    assert(server(first) && first.exists(), 'Verified club required');
    const previousAuthority = readAuthority(first);
    assert(previousAuthority?.phase !== 'normalizing', 'An existing normalization must be finished or resumed from its saved plan');
    assert(!periods.some(period => previousAuthority?.phase === 'active' && previousAuthority.periods?.[period]), 'Choose a quarter that is not already open');
    const input = await inventory(createNormalizationSession({ db, sdk, scope, strictHistory: true }));
    const last = await sdk.getDocFromServer(club);
    assert(server(last) && same(previousAuthority, readAuthority(last)), 'Club authority changed during review');
    const report = selectQuarters(input.report, periods);
    const review = reviewExamHistory(report, periods);
    const plan = { scope, periods, previousAuthority, state: input.state, report, review };
    return { ...plan, digest: hash(plan) };
}

async function claimsForQuarter(db, sdk, clubId, period) {
    const col = sdk.collection(db, 'clubs', clubId, 'examObligations', period, 'participants');
    const claims = new Map();
    let cursor;
    for (;;) {
        const page = await sdk.getDocsFromServer(sdk.query(col, sdk.orderBy(sdk.documentId()),
            ...(cursor ? [sdk.startAfter(cursor)] : []), sdk.limit(300)));
        assert(server(page), 'Obligations require a server snapshot');
        for (const doc of page.docs) claims.set(doc.id, doc.data());
        if (page.size < 300) return { col, claims };
        cursor = page.docs.at(-1);
    }
}

function expectedClaims(detail) {
    return new Map(detail.obligations.map(({ profileId, receiptId, amount }) => [profileId, { receiptId, amount, origin: 'history' }]));
}

async function seedClaims(db, sdk, clubId, period, detail) {
    const expected = expectedClaims(detail);
    assert.equal(expected.size, detail.obligations.length);
    const { col, claims } = await claimsForQuarter(db, sdk, clubId, period);
    for (const [id, existing] of claims) assert.deepEqual(existing, expected.get(id), 'Unexpected existing obligation: ' + id);
    const missing = [...expected].filter(([id]) => !claims.has(id));
    // Keep the rules access limit bounded while seeding historical obligations.
    for (let offset = 0; offset < missing.length; offset += 5) {
        const batch = sdk.writeBatch(db);
        for (const [id, claim] of missing.slice(offset, offset + 5)) batch.set(sdk.doc(col, id), claim);
        await batch.commit();
    }
    const observed = await claimsForQuarter(db, sdk, clubId, period);
    assert.deepEqual(observed.claims, expected, 'Incomplete historical obligations');
    return expected.size;
}

export async function activateExamCollection({ db, sdk, scope, plan, approvedDigest }) {
    const { digest, ...content } = plan;
    assert.equal(digest, approvedDigest, 'Review digest must match the saved plan');
    assert.equal(hash(content), digest, 'Saved activation plan has changed');
    assert.deepEqual(scope, plan.scope, 'Plan belongs to another operator, project, club or review');
    assert.equal(scope.projectId, db.app.options.projectId);
    const report = selectQuarters(buildInventory(scope, plan.state.profiles.rows, plan.state.transactions.rows), plan.periods);
    assert.equal(report.digest, plan.report.digest);
    const review = reviewExamHistory(report, plan.periods);
    assert.deepEqual(plan.review, review);
    for (const details of Object.values(review.periods)) assert.equal(details.issues.length, 0, 'Resolve historical exam issues before opening this quarter');

    const { clubId, fenceRevision } = scope;
    const ref = sdk.doc(db, 'clubs', clubId);
    const isFence = current => current?.phase === 'normalizing' && current.revision === fenceRevision && current.r9Review === digest;
    const previous = plan.previousAuthority;
    const certified = Object.fromEntries(plan.periods.map(period => [period, { unresolved: 0, historyDigest: hash(review.periods[period]) }]));
    const active = {
        phase: 'active', schema: activeSchema, revision: fenceRevision, activatedReview: digest,
        periods: { ...(previous?.phase === 'active' ? previous.periods : {}), ...certified },
    };
    const opened = await sdk.runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        assert(server(snap) && snap.exists(), 'Verified club required');
        const current = readAuthority(snap);
        if (current?.phase === 'active' && current.activatedReview === digest) return 'already-active';
        if (!isFence(current)) {
            assert(same(previous, current), 'Club authority changed after review');
            tx.update(ref, { examQuarterSealV1: { phase: 'normalizing', revision: fenceRevision, r9Review: digest } });
        }
        return 'fenced';
    });
    if (opened === 'already-active') return { status: 'ALREADY_ACTIVE', periods: plan.periods };
    try {
        const session = createNormalizationSession({ db, sdk, scope, strictHistory: true, checkFence: true });
        let applied;
        do { applied = await session.apply(report, applied?.journal, { maxRecords: 100 }); }
        while (!applied.complete && applied.processed === 100);
        assert(applied.complete, 'Historical transactions changed during review');
        const current = await inventory(session);
        const integrity = verifyNormalizedHistory(plan.state, report, current.state);
        assert.deepEqual(reviewExamHistory(current.report, plan.periods).periods, review.periods);
        let obligations = 0;
        for (const period of plan.periods) {
            const detail = review.periods[period];
            const exact = await session.quarterEvidence(period, { pageSize: 300, maxPages: 100 });
            assert(exact.completeForField && same(exact.rows.map(row => row.docId).sort(), detail.verifiedReceiptIds),
                'Canonical quarter does not match reviewed receipts');
            obligations += await seedClaims(db, sdk, clubId, period, detail);
        }
        await sdk.runTransaction(db, async tx => {
            const snap = await tx.get(ref);
            assert(server(snap) && isFence(readAuthority(snap)), 'Activation fence changed');
            tx.update(ref, { examQuarterSealV1: active });
        });
        const ready = await sdk.getDocFromServer(ref);
        assert(server(ready) && ready.data()?.examQuarterSealV1?.activatedReview === digest, 'Activation was not verified');
        return { status: 'ACTIVE', periods: plan.periods, obligations, ...integrity };
    } catch (error) {
        // Preserve the previous authority on a failed review. Historical references are
        // create-only and can be reused after the source has been reviewed again.
        await sdk.runTransaction(db, async tx => {
            const snap = await tx.get(ref);
            if (server(snap) && isFence(readAuthority(snap))) tx.update(ref, { examQuarterSealV1: previous ?? sdk.deleteField() });
        });
        throw error;
    }
}
