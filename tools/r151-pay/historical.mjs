import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runtimeHash } from '../v11r2/cutover.mjs';

const output=process.argv[2], base='tools/exam-financial-schema-r14/browser-r2.mjs';
assert(output && process.env.GCLOUD_PROJECT==='demo-exam-usability-r13-browser');
const source=fs.readFileSync(base,'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'),'9a6a19351b91b103afd17267121bc80bfb4a4f43a7479c35c19b4276ae8171e6');
const start=source.indexOf("    await recordCase('R3 partial Excel");
const end=source.indexOf("    await recordCase('R3 mixed Exam",start);
assert(start>0 && end>start);
const replacement=fs.readFileSync(path.join(import.meta.dirname,'historical-q3.txt'),'utf8');
const runner=path.join(path.dirname(base),'.r151-historical-'+randomUUID()+'.mjs');
try {
    fs.writeFileSync(runner,source.slice(0,start)+replacement+source.slice(end),{flag:'wx'});
    const result=spawnSync(process.execPath,[runner,'tools/a9r13/vendor/firebase-10.7.1',output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'],{
        stdio:'inherit',env:{...process.env,R14_R4_BROWSER_OPERATIONS:'1',R14_R4_CACHE_PREDECESSOR:''},
    });
    if(result.error)throw result.error;
    if(fs.existsSync(output)) {
        const proof=JSON.parse(fs.readFileSync(output,'utf8'));
        const runtimeSHA256=runtimeHash(process.cwd());
        assert.equal(runtimeSHA256,runtimeHash(path.join(process.cwd(),'public')));
        fs.writeFileSync(output,JSON.stringify({...proof,runtimeSHA256},null,2)+'\n');
    }
    process.exitCode=result.status??1;
} finally {
    fs.rmSync(runner,{force:true});
}
