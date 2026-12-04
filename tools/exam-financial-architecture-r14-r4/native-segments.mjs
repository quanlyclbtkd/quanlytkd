import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { certifyExamQuarter, pauseExamQuarterCertification } from '../../js/services/examQuarterCertification.js';

const host = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
const output = process.argv[2];
assert(host && output);
const projectId = 'demo-exam-segments-r14-r4';
const env = await initializeTestEnvironment({ projectId, firestore: {
    host: '127.0.0.1', port: Number(host[1]), rules: fs.readFileSync('firestore.rules', 'utf8'),
} });
const owner = 'demo-operator';
const successor = 'demo-successor';
const primary = env.authenticatedContext(owner, { role: 'super_admin' }).firestore();
const replacement = env.authenticatedContext(successor, { role: 'super_admin' }).firestore();
const period = '2026-Q4';
let clubId = 'segmentation-demo';
const club = db => sdk.doc(db, 'clubs', clubId);
const quarter = db => sdk.doc(club(db), 'examObligations', period);
const profile = (db, i) => sdk.doc(club(db), 'profiles', 'p' + String(i).padStart(6, '0'));
const source = (db, revision) => sdk.doc(quarter(db), 'inventoryRuns', revision, 'sources', 'profiles');
const head = (db, revision) => sdk.doc(source(db, revision), 'progress', 'head');
const segment = (db, revision, i) => sdk.doc(source(db, revision), 'segments', String(i));
const get = async ref => (await sdk.getDocFromServer(ref)).data();
const hold = new Error('Synthetic interruption after durable checkpoint');
const invalid = { code: 'exam/history-checkpoint-invalid' };
const proof = { status: 'FAIL', projectId, cases: [] };
const add = (name, result = {}) => {
    proof.cases.push({ name, status: 'PASS', ...result });
    fs.writeFileSync(output, JSON.stringify(proof, null, 2) + '\n');
    console.log(name);
};
const inspect = options => certifyExamQuarter({ db: primary, sdk, clubId, period, operatorUid: owner, ...options });
async function addProfiles(from, to) {
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        for (let start = from; start < to; start += 400) {
            const batch = sdk.writeBatch(db);
            for (let i = start; i < Math.min(to, start + 400); i++) {
                batch.set(profile(db, i), { displayName: 'Demo ' + i, memberId: 'demo-' + i, branch: 'CS1' });
            }
            await batch.commit();
        }
    });
}
async function assertPreparing(revision) {
    const status = await get(quarter(primary));
    assert.equal(status.phase, 'PREPARING');
    assert.equal(status.revision, revision);
}
async function pause(revision) {
    await pauseExamQuarterCertification({ db: primary, sdk, clubId, period, operatorUid: owner, expectedRevision: revision });
}
function logInventory(result) {
    return { profiles: result.certificate.proof.profiles, pages: result.readPages, returned: result.documentsReturned,
        checkpoint: result.inventoryEvidence.profiles.stats, totalWrites: result.writes };
}
try {
    await env.withSecurityRulesDisabled(async context => {
        await sdk.setDoc(club(context.firestore()), { clubName: 'Demo checkpoint', examEnabled: true });
    });
    let revision;
    if (process.env.R14_R4_SEGMENT_EXPIRY_ONLY === '1') {
        await addProfiles(0, 8001);
        await assert.rejects(inspect({ onStage(stage, values) {
            if (stage === 'inventory-checkpoint' && !values.terminal && values.position === 0) {
                revision = values.revision;
                throw hold;
            }
        } }), error => error === hold);
        await assertPreparing(revision);
        assert.equal((await get(head(primary, revision))).total, 8000);
        await env.withSecurityRulesDisabled(async context => {
            await sdk.updateDoc(club(context.firestore()), {
                'examHistoryFenceR14.expiresAt': sdk.Timestamp.fromMillis(Date.now() - 60_000),
            });
        });
        await assert.rejects(inspect({ resumeRevision: revision }), { code: 'exam/history-takeover-required' });
        await assertPreparing(revision);
        const successorResult = await inspect({ db: replacement, operatorUid: successor, takeoverRevision: revision });
        assert.equal(successorResult.certificate.phase, 'ACTIVE');
        assert.equal(successorResult.certificate.proof.profiles, 8001);
        assert.notEqual(successorResult.certificate.revision, revision);
        assert.equal(successorResult.inventoryEvidence.profiles.stats.replayedSegments, 0);
        add('Lease expiry between segments holds the old revision and a fresh operator completes all 8001 profiles',
            logInventory(successorResult));
    } else {
        if (process.env.R14_R4_SEGMENTS_SMALL_ONLY === '1') {
            await addProfiles(0, 251);
        } else {
            let prior = 0;
            for (const count of [7999, 8000, 8001]) {
                await addProfiles(prior, count);
                const result = await inspect({});
                assert.equal(result.certificate.phase, 'ACTIVE');
                assert.equal(result.certificate.proof.profiles, count);
                assert.equal(result.inventoryEvidence.profiles.stats.newSegments, Math.ceil(count / 8000));
                add('Certified ' + count + ' profiles in a complete corpus', logInventory(result));
                prior = count;
            }
            await addProfiles(prior, 16001);
            await assert.rejects(inspect({ onStage(stage, values) {
                if (stage === 'inventory-checkpoint' && values.source.endsWith('/profiles') && values.position === 0) {
                    revision = values.revision;
                    throw hold;
                }
            } }), error => error === hold);
            await assertPreparing(revision);
            const sealed = await get(head(primary, revision));
            assert.equal(sealed.total, 8000);
            assert.equal(sealed.terminal, false);
            const resumed = await inspect({ resumeRevision: revision });
            assert.equal(resumed.certificate.phase, 'ACTIVE');
            assert.equal(resumed.certificate.proof.profiles, 16001);
            assert.equal(resumed.certificate.revision, revision);
            assert.equal(resumed.inventoryEvidence.profiles.stats.newSegments, 2);
            assert.equal(resumed.inventoryEvidence.profiles.stats.replayedSegments, 1);
            add('Interrupt and resume three immutable segments in the same revision', logInventory(resumed));

            clubId = 'segmentation-controls';
            await env.withSecurityRulesDisabled(async context => {
                await sdk.setDoc(club(context.firestore()), { clubName: 'Demo checkpoint controls', examEnabled: true });
            });
            await addProfiles(0, 251);
        }
        let queries = 0;
        let firstPage;
        await assert.rejects(inspect({ sdk: { ...sdk, async getDocsFromServer(query) {
            if (++queries === 2) return firstPage;
            firstPage = await sdk.getDocsFromServer(query);
            return firstPage;
        } } }), invalid);
        revision = (await get(quarter(primary))).revision;
        await assertPreparing(revision);
        assert.equal(await get(head(primary, revision)), undefined);
        await pause(revision);
        add('Duplicate page is detected and leaves the segment uncommitted', { queries });

        async function preview() {
            return inspect({ inspectOnly: true });
        }
        const beforeMissing = await preview();
        await assert.rejects(inspect({ resumeRevision: beforeMissing.revision, sdk: { ...sdk, async getDocsFromServer(query) {
            const page = await sdk.getDocsFromServer(query);
            // Simulate a missing replay page without writing or changing Rules.
            return { metadata: page.metadata, docs: [], size: 0, empty: true };
        } } }), invalid);
        await assertPreparing(beforeMissing.revision);
        add('Replay detects a missing source page');

        await env.withSecurityRulesDisabled(async context => {
            await sdk.deleteDoc(segment(context.firestore(), beforeMissing.revision, 0));
        });
        await assert.rejects(inspect({ resumeRevision: beforeMissing.revision }), invalid);
        await assertPreparing(beforeMissing.revision);
        await pause(beforeMissing.revision);
        add('Missing checkpoint segment is detected before certification');

        const beforeMutation = await preview();
        await env.withSecurityRulesDisabled(async context => {
            await sdk.updateDoc(profile(context.firestore(), 0), { memberId: 'demo-digest-changed' });
        });
        await assert.rejects(inspect({ resumeRevision: beforeMutation.revision }), invalid);
        await assertPreparing(beforeMutation.revision);
        await pause(beforeMutation.revision);
        add('Replaying a changed source document invalidates prior checkpoint evidence');

        const beforeExpiry = await preview();
        await env.withSecurityRulesDisabled(async context => {
            await sdk.updateDoc(club(context.firestore()), {
                'examHistoryFenceR14.expiresAt': sdk.Timestamp.fromMillis(Date.now() - 60_000),
            });
        });
        await assert.rejects(inspect({ resumeRevision: beforeExpiry.revision }), { code: 'exam/history-takeover-required' });
        await assertPreparing(beforeExpiry.revision);
        const tookOver = await inspect({ db: replacement, operatorUid: successor, takeoverRevision: beforeExpiry.revision });
        assert.notEqual(tookOver.certificate.revision, beforeExpiry.revision);
        assert.equal(tookOver.certificate.phase, 'ACTIVE');
        assert.equal(tookOver.inventoryEvidence.profiles.stats.replayedSegments, 0);
        await assert.rejects(inspect({ resumeRevision: beforeExpiry.revision }), { code: 'exam/history-fence-stale' });
        add('Expiry and takeover preserve isolation between old and new inventories', logInventory(tookOver));
    }
    proof.status = 'PASS';
} catch (error) {
    proof.failure = String(error.stack || error);
    throw error;
} finally {
    fs.writeFileSync(output, JSON.stringify(proof, null, 2) + '\n');
    await env.cleanup();
}
