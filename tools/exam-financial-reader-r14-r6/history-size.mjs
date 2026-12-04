import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const chain = path.resolve(process.argv[2] || '.missing'), output = process.argv[3];
assert(output && /^127\.0\.0\.1:\d+$/u.test(process.env.FIRESTORE_EMULATOR_HOST || ''), 'Synthetic loopback only');
const original = fs.readFileSync(path.join(chain,'qa/history-corpus.mjs'),'utf8');
assert.equal(createHash('sha256').update(original).digest('hex'),'9d85f0d772cb4abcb631392069ee07f7f07c4106e7c3cd70fba4a0408431c577');
const mark = "        blockedProfiles:count, estimatedMapBytes:mapBytes,";
assert.equal(original.split(mark).length,2);
const sizeCode = `
        estimatedCompleteDocumentBytes: certificateDocumentSize(quarterRef(operatorDb,club).path,
            shouldPublish ? recordDoc : {
                phase:'ACTIVE', period, revision:recordDoc.revision, operatorUid:actor, schema:recordDoc.schema,
                financialSchema:recordDoc.financialSchema, inventoryVersion:1, historyDigest:'a'.repeat(64),
                proof:{profiles:0,receipts:0,claims:0,duplicateGroups:0},
                blockedProfiles:Object.fromEntries(Array.from({length:count},(_,i)=>[longKey(i),marker])), unresolved:0,
            }),
`;
const declarations = `
const stringSize = text => Buffer.byteLength(text,'utf8')+1;
function mapSize(value) {
    return 32 + Object.entries(value).reduce((sum,[key,field])=>{
        let fieldSize;
        if(typeof field==='string') fieldSize=stringSize(field);
        else if(typeof field==='number') fieldSize=8;
        else if(field && typeof field==='object' && !Array.isArray(field)) fieldSize=mapSize(field);
        else throw Error('Unexpected certificate size fixture field: '+key);
        return sum+stringSize(key)+fieldSize;
    },0);
}
const certificateDocumentSize = (name, value) => 16 + name.split('/').reduce((sum,key)=>sum+stringSize(key),0) + mapSize(value);
`;
const insertion = 'async function certificateSizeBoundary(count, shouldPublish) {';
assert.equal(original.split(insertion).length,2);
const decorated=original.replace(insertion,declarations+insertion).replace(mark,mark+sizeCode);
const file = path.join(process.cwd(),'tools/exam-financial-reader-r14-r6','.r6-size-'+randomUUID()+'.mjs');
try {
    fs.writeFileSync(file,decorated,{flag:'wx'});
    const run=spawnSync(process.execPath,[file,output],{stdio:'inherit',env:process.env});
    if (run.error) throw run.error;
    process.exitCode=run.status ?? 1;
} finally {
    fs.rmSync(file,{force:true});
}
