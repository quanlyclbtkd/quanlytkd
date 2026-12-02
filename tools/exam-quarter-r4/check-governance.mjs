import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { examQuarterR4 } from './pin.mjs';
import { restoreR3Runtime } from './scope.mjs';
import { examFeeOrderingCheckpoint } from '../exam-fee-ordering-r3/pin.mjs';
import { digest } from '../v11r2/cutover.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { verifyModuleUrls } from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import { resolveCheckerAuthority } from '../current-lineage-governance-r1-1/checker-authority.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');

export function verifyExamQuarterR4(root) {
    const {identity} = verifyRuntimeProfile(root);
    assert.equal(identity.id,examQuarterR4.id);
    assert.equal(identity.examWriteContract,'quarter-read-only-v1');
    assert.equal(identity.testOnly,true);
    const { restored, parent, newRuntime } = restoreR3Runtime(root);
    const manifest = resolveCheckerAuthority(root).currentManifest;
    assert.equal(manifest.parentRuntimeSHA256,examFeeOrderingCheckpoint.runtimeSHA256);
    const originalFiles = Object.keys(parent.canonicalRuntimeFiles).sort();
    const restoredHashes = originalFiles.map(name => {
        const h = sha(Object.hasOwn(restored,name) ? restored[name] : fs.readFileSync(path.join(root,name)));
        assert.equal(h,parent.canonicalRuntimeFiles[name],name);
        return [name,h];
    });
    assert.equal(digest(restoredHashes),examFeeOrderingCheckpoint.runtimeSHA256);
    assert.deepEqual(Object.keys(newRuntime).sort(),['js/core/examPeriod.js','js/core/examQuarterLedger.js']);
    const urls = verifyModuleUrls(root);
    const single = ['js/services/finance.service.js','js/core/examPeriod.js','js/core/examQuarterLedger.js',
        'js/listeners/exam.listeners.js','js/modules/students.js','js/ui/render/computation/studentsRenderer.js','app.js'];
    for (const file of single) {
        const paths = urls.graph.edges.filter(e => e.to === file).map(e =>
            new URL(e.url,new URL(e.kind==='script-loader'?'index.html':e.from,'https://test.invalid/')).href);
        assert.equal(new Set(paths).size,1,file);
    }
    const signed = name => sha(fs.readFileSync(path.join(root,name)));
    assert.equal(signed('tools/v11r2/release-gate.mjs'),'09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(signed('tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json'),
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.id!==examFeeOrderingCheckpoint.id && qr.pin===identity.id && qr.pixelValidatorUnchanged);
    return {status:'PASS',identity:identity.id,runtime:identity.runtimeSHA256,ancestor:manifest.parentRuntimeSHA256,
        rootPublicPairs:identity.canonicalFileCount,writeContract:identity.examWriteContract,oneRuntimeInstanceEach:single,qr};
}
if (process.argv[1] && path.basename(process.argv[1])==='check-governance.mjs') {
    console.log(JSON.stringify(verifyExamQuarterR4(path.resolve(process.argv[2]||process.cwd())),null,2));
}
