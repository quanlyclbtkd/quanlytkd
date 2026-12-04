import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const output = process.argv[2];
const mode = process.argv[3];
assert(output && ['baseline','candidate'].includes(mode));
assert(['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'].every(
    name => /^127\.0\.0\.1:\d+$/u.test(process.env[name] || '')), 'Synthetic loopback only');
const runner = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const original = fs.readFileSync(runner,'utf8');
assert.equal(createHash('sha256').update(original).digest('hex'),'9a6a19351b91b103afd17267121bc80bfb4a4f43a7479c35c19b4276ae8171e6');
const marker = "if (process.env.R14_R4_CACHE_ONLY === '1') {";
assert.equal(original.split(marker).length,2);
const helper = new URL('./post-ack-controls.mjs',import.meta.url).href;
const changed = original.replace(marker,
    `if (process.env.R7_ACK_PROBE) {
        const info = await enter(origin, first, 430);
        devices.push(info);
        await openExam(info);
        const { provePostAck } = await import(${JSON.stringify(helper)});
        proof.postAck = await provePostAck({ info, sdk, db:operatorDb, period, club, mode:process.env.R7_ACK_PROBE });
    } else `+marker);
const temp = path.join(path.dirname(runner), '.r7-ack-'+randomUUID()+'.mjs');
try {
    fs.writeFileSync(temp,changed,{flag:'wx'});
    const result=spawnSync(process.execPath,[temp,'tools/a9r13/vendor/firebase-10.7.1',output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'],
        {stdio:'inherit',env:{...process.env,R7_ACK_PROBE:mode}});
    if(result.error) throw result.error;
    process.exitCode=result.status ?? 1;
} finally { fs.rmSync(temp,{force:true}); }
