import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import * as sdk from 'firebase/firestore';
import { activateExamCollection, planExamActivation } from './activation.mjs';

const { values } = parseArgs({ options: {
    action: { type: 'string', default: 'plan' }, config: { type: 'string' }, club: { type: 'string' },
    period: { type: 'string', multiple: true }, checkpoint: { type: 'string' }, 'approve-digest': { type: 'string' },
} });
const { action, club, period: periods } = values;
assert(['plan', 'activate'].includes(action) && values.config && values.checkpoint && /^[^/]+$/u.test(club || ''),
    'Provide --config, --club, --checkpoint and --action plan|activate');
const config = JSON.parse(fs.readFileSync(values.config, 'utf8'));
assert(config.projectId && config.apiKey, 'Firebase Web config is required');
const filename = path.resolve(values.checkpoint);
const plan = action === 'activate' ? JSON.parse(fs.readFileSync(filename, 'utf8')) : null;
if (plan) assert.equal(plan.digest, values['approve-digest'], '--approve-digest must match the saved review');
const email = process.env.EXAM_OPERATOR_EMAIL;
const password = process.env.EXAM_OPERATOR_PASSWORD;
assert(email && password, 'Set EXAM_OPERATOR_EMAIL and EXAM_OPERATOR_PASSWORD for the existing SuperAdmin');
const app = initializeApp(config, 'exam-review-' + randomUUID());
const auth = getAuth(app);
const db = sdk.getFirestore(app);
try {
    const localFirestore = process.env.FIRESTORE_EMULATOR_HOST;
    const localAuth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (localFirestore || localAuth) {
        assert(config.projectId.startsWith('demo-') && /^127\.0\.0\.1:\d+$/u.test(localFirestore || '')
            && /^127\.0\.0\.1:\d+$/u.test(localAuth || ''), 'Use both local emulators with a demo project');
        connectAuthEmulator(auth, 'http://' + localAuth, { disableWarnings: true });
        sdk.connectFirestoreEmulator(db, '127.0.0.1', +localFirestore.split(':')[1]);
    }
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    const scope = { projectId: config.projectId, clubId: club, uid: user.uid,
        fenceRevision: plan?.scope.fenceRevision || 'exam-r9-' + randomUUID() };
    const result = plan
        ? await activateExamCollection({ db, sdk, scope, plan, approvedDigest: values['approve-digest'] })
        : await planExamActivation({ db, sdk, scope, periods });
    if (plan) console.log(JSON.stringify(result));
    else {
        fs.writeFileSync(filename, JSON.stringify(result, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
        const quarters = Object.fromEntries(Object.entries(result.review.periods).map(([key, value]) => [key, {
            historicalReceipts: value.verifiedReceiptIds.length,
            paidProfiles: value.obligations.length,
            unresolved: value.issues.length,
        }]));
        console.log(JSON.stringify({ status: 'REVIEW', project: scope.projectId, club, quarters, digest: result.digest }));
    }
} finally {
    try { await signOut(auth); } finally { await deleteApp(app); }
}
