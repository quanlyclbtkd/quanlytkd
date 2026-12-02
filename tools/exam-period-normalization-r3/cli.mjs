import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { buildInventory } from './inventory.mjs';
import { openNormalizationEmulator } from './emulator.mjs';

const { values } = parseArgs({
    options: {
        action: { type: 'string', default: 'inventory' },
        club: { type: 'string' }, uid: { type: 'string' }, checkpoint: { type: 'string' },
        'sdk-root': { type: 'string', default: '.' },
        'page-size': { type: 'string', default: '300' }, limit: { type: 'string', default: '8' },
        period: { type: 'string' },
    },
});
assert(['inventory', 'apply', 'rollback', 'quarter'].includes(values.action));
assert(values.club && values.uid && values.checkpoint, 'Provide --club, --uid and --checkpoint');
const checkpoint = path.resolve(values.checkpoint);
const read = name => fs.existsSync(name) ? JSON.parse(fs.readFileSync(name, 'utf8')) : undefined;
function save(name, data) {
    const file = name + '.' + process.pid + '.tmp';
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(file, name);
}
const req = createRequire(path.resolve(values['sdk-root'], 'package.json'));
const session = await openNormalizationEmulator({
    testing: req('@firebase/rules-unit-testing'), sdk: req('firebase/firestore'), clubId: values.club, uid: values.uid,
});
try {
    if (values.action === 'inventory') {
        const old = read(checkpoint);
        const attempt = await session.inventory(old, { pageSize: Number(values['page-size']),
            maxPages: Number(values.limit), onPage: state => save(checkpoint, state) });
        if (attempt.report) save(checkpoint + '.plan.json', attempt.report);
        console.log(JSON.stringify({ action: 'dry-run', complete: attempt.complete, writes: 0,
            counts: attempt.report?.counts, planDigest: attempt.report?.digest ?? null }));
    } else if (values.action === 'quarter') {
        const result = await session.quarterEvidence(values.period, {
            pageSize: Number(values['page-size']), maxPages: Number(values.limit),
        });
        console.log(JSON.stringify({ action: 'quarter-field-evidence', ...result }));
    } else {
        const report = read(checkpoint + '.plan.json');
        const state = read(checkpoint);
        assert(state?.profiles.complete && state?.transactions.complete && report, 'Complete inventory and plan required');
        const expected = buildInventory(state.scope, state.profiles.rows, state.transactions.rows);
        assert.equal(report.digest, expected.digest, 'Plan no longer matches the completed inventory');
        const filename = checkpoint + '.journal.json';
        const result = await session.apply(report, read(filename), {
            operation: values.action, maxRecords: Number(values.limit), onRecord: journal => save(filename, journal),
        });
        console.log(JSON.stringify({ action: values.action, processed: result.processed, complete: result.complete,
            completed: result.completed, outstanding: result.outstanding }));
        if (result.outstanding && result.processed < Number(values.limit)) process.exitCode = 2;
    }
} finally {
    await session.close();
}
