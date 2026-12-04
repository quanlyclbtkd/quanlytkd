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
const capacity = `
async function representativeCapacity(count, keyBytes) {
    const club = 'capacity-' + count;
    const key = index => id('p-',index) + 'x'.repeat(keyBytes - Buffer.byteLength(id('p-',index)));
    const known = 9;
    const rawHistory = Array.from({ length: known }, (_, i) => historicalWire(i,key(i)));
    const unresolved = ['unknown-name','unknown-owner'];
    await putFixture(club, db => [
        ...Array.from({length:count}, (_,i) => [profileRef(db,club,key(i)),
            {displayName:i>=count-2?'Same display name':id('Synthetic profile ',i),branch:'CS1',status:'active'}]),
        ...rawHistory.map((receipt,i)=>[receiptRef(db,club,id('typed-or-legacy-',i)),receipt]),
        [receiptRef(db,club,'duplicate-confirmed'),examFields(key(0))],
        [receiptRef(db,club,unresolved[0]),{...examFields(''),studentName:'Same display name'}],
        [receiptRef(db,club,unresolved[1]),examFields('missing-canonical-owner')],
        ...Array.from({length:count-known}, (_,i)=>[claimRef(db,club,key(i+known)),
            {receiptId:id('unconfirmed-old-receipt-',i),amount:250000,origin:'history'}]),
    ]);
    const result=await run(club,{});
    const stored=await read(quarterRef(operatorDb,club));
    assert.equal(stored.phase,'REVIEW_REQUIRED');
    assert.equal(stored.proof.profiles,count);
    assert.equal(stored.proof.receipts,known+3);
    assert.equal(stored.proof.claims,known);
    assert.equal(stored.proof.duplicateGroups,1);
    assert.equal(stored.unresolved,2);
    assert.equal(Object.keys(stored.blockedProfiles).length,count-known);
    assert.deepEqual(result.unresolvedReceipts.map(row=>row.receiptId).sort(),unresolved);
    assert.equal(stored.historyDigest,result.certificate.historyDigest);
    const representativeSize=certificateDocumentSize(quarterRef(operatorDb,club).path,stored);
    assert(representativeSize<1048576);
    for (let index=0;index<known;index++) {
        const primary=await read(receiptRef(operatorDb,club,id('typed-or-legacy-',index)));
        assert.equal(primary.profileId,key(index));
        assert.equal(primary.amount,rawHistory[index].amount);
    }
    record('Full recorded certificate for representative profile corpus', {
        profiles:count, canonicalIdBytes:Buffer.byteLength(key(0)), receiptCount:known+3,
        validHistoricalClaims:stored.proof.claims, duplicateGroups:1, unresolved:stored.unresolved,
        blockedProfiles:Object.keys(stored.blockedProfiles).length, typedMixed:rawHistory.filter(row=>row.type==='Thu gộp').length,
        completeDocumentBytes:representativeSize, sizeMethod:'Firestore storage-size formula on complete server-read document',
        storedPhase:stored.phase, pages:result.readPages, writes:result.writes,
    });
}
`;
const marker = "    await certificateSizeBoundary(735,false);";
assert.equal(original.split(marker).length,2);
const decorated=original.replace(insertion,declarations+capacity+insertion)
    .replace(mark,mark+sizeCode)
    .replace(marker,marker+"\n    await representativeCapacity(1000,20);\n    await representativeCapacity(1500,220);");
const file = path.join(process.cwd(),'tools/exam-financial-authority-r14-r7','.r7-size-'+randomUUID()+'.mjs');
try {
    fs.writeFileSync(file,decorated,{flag:'wx'});
    const run=spawnSync(process.execPath,[file,output],{stdio:'inherit',env:process.env});
    if (run.error) throw run.error;
    process.exitCode=run.status ?? 1;
} finally {
    fs.rmSync(file,{force:true});
}
