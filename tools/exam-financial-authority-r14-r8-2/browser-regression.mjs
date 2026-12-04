import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = path.dirname(import.meta.dirname);
const parent = path.join(root, 'exam-financial-authority-r14-r8-1', 'browser-checks.mjs');
const source = fs.readFileSync(parent,'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'), '7b73852746e917dc84b9c6bc96c6e3926844e9061eada69e85026ccaf62d1266');
const expected = String.raw`assert.match(facade, /\?v=a9r18-exam-allocation-r14-r8-1-20261204$/u);`;
assert.equal(source.split(expected).length,2);
const runner = path.join(path.dirname(parent), '.r82-regression-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, source.replace(expected,
        String.raw`assert.match(facade, /\?v=a9r18-exam-report-integrity-r14-r8-2-20261204$/u);`), {flag:'wx'});
    process.exitCode = spawnSync(process.execPath, [runner,...process.argv.slice(2)], {stdio:'inherit'}).status ?? 1;
} finally {
    fs.rmSync(runner,{force:true});
}
