import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mobileProfileFix } from './pin.mjs';
import { restoreR4Runtime } from './scope.mjs';
import { examQuarterR4 } from '../exam-quarter-r4/pin.mjs';
import { HANDLER_START, HANDLER_END } from '../multiitem-single-flight-lock-ownership-r1/policy.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyModuleUrls } from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');

export function verifyMobileProfileFix(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id,mobileProfileFix.id);
    assert.equal(identity.testOnly,true);
    assert.equal(identity.examWriteContract,examQuarterR4.examWriteContract);
    assert.equal(identity.examCoverageContract,examQuarterR4.examCoverageContract);
    assert.equal(identity.rulesSHA256,examQuarterR4.rulesSHA256);
    assert.equal(identity.indexesSHA256,examQuarterR4.indexesSHA256);
    const read = file => fs.readFileSync(path.join(root,file),'utf8');
    const restored = restoreR4Runtime(root);
    const section = (file,start,end) => {
        const begin = file.indexOf(start);
        const finish = file.indexOf(end,begin);
        assert(begin >= 0 && finish > begin);
        return file.slice(begin,finish);
    };
    assert.equal(section(read('app.js'),HANDLER_START,HANDLER_END),section(restored['app.js'],HANDLER_START,HANDLER_END));
    assert.equal(sha(read('tools/v11r2/release-gate.mjs')),'09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(sha(read('tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json')),
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    const { graph } = verifyModuleUrls(root);
    const singleton = ['app.js','js/main.js','js/ui/legacyUiShell.js','js/legacy/legacyUiFallbacks.js',
        'js/listeners/profiles.listeners.js','js/listeners/exam.listeners.js','js/services/finance.service.js'];
    for (const file of singleton) {
        const urls = graph.edges.filter(edge => edge.to===file).map(edge => {
            const from = edge.kind==='script-loader' ? 'index.html' : edge.from;
            return new URL(edge.url,new URL(from,'https://test.invalid/')).href;
        });
        assert.equal(new Set(urls).size,1,file);
    }
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin===identity.id && qr.pixelValidatorUnchanged,JSON.stringify(qr));
    return {status:'PASS',id:identity.id,runtimeSHA256:identity.runtimeSHA256,
        parentRuntimeSHA256:examQuarterR4.runtimeSHA256,pairs:identity.canonicalFileCount,
        examWriteContract:identity.examWriteContract,multiItemFinancialHandlerUnchanged:true,qr,singleton};
}

