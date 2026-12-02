import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { examReadFix } from './pin.mjs';
import { restoreR6Runtime } from './scope.mjs';
import { mobileProfileFix } from '../exam-mobile-profile-fix/pin.mjs';
import { HANDLER_START, HANDLER_END } from '../multiitem-single-flight-lock-ownership-r1/policy.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyModuleUrls } from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
function section(text,start,end) {
    const a = text.indexOf(start);
    const b = text.indexOf(end,a);
    assert(a >= 0 && b > a,start);
    return text.slice(a,b);
}

export function verifyExamReadFix(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id,examReadFix.id);
    assert(identity.testOnly && identity.examWriteContract===mobileProfileFix.examWriteContract);
    assert.equal(identity.examCoverageContract,mobileProfileFix.examCoverageContract);
    assert.equal(identity.rulesSHA256,mobileProfileFix.rulesSHA256);
    assert.equal(identity.indexesSHA256,mobileProfileFix.indexesSHA256);
    const r6 = restoreR6Runtime(root);
    const read = file => fs.readFileSync(path.join(root,file),'utf8');
    const app = read('app.js');
    assert.equal(section(app,HANDLER_START,HANDLER_END),section(r6['app.js'],HANDLER_START,HANDLER_END));
    for (const [start,end] of [
        ['window.processBatchUpgrade =','window.renderExamList ='],
        ['window.cancelExamPayment =','window.debugExamPaymentIdentity ='],
        ['window.finishExamSession =','window.updateNextBeltPreview ='],
    ]) assert.equal(section(app,start,end),section(r6['app.js'],start,end),start);
    const finance = 'js/services/finance.service.js';
    const portion = ['async resolveExamPaymentForWrite','async getTransactionsPage'];
    assert.equal(section(read(finance),...portion),section(r6[finance],...portion));
    const html = read('index.html');
    assert.equal((html.match(/\bgetDocsFromServer\b/g)||[]).length,2);
    assert.equal((html.match(/\bgetDocFromServer\b/g)||[]).length,2);
    assert(html.indexOf('id="examQuarterPaidRoster"') < html.indexOf('id="examList"'));
    assert.equal(sha(read('tools/v11r2/release-gate.mjs')),'09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(sha(read('tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json')),
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    const { graph } = verifyModuleUrls(root);
    const singleton = ['app.js','js/main.js','js/services/finance.service.js','js/core/examPeriod.js',
        'js/core/examQuarterLedger.js','js/listeners/exam.listeners.js','js/listeners/profiles.listeners.js'];
    for (const file of singleton) {
        const urls = graph.edges.filter(edge=>edge.to===file).map(edge=>
            new URL(edge.url,new URL(edge.kind==='script-loader'?'index.html':edge.from,'https://test.invalid/')).href);
        assert.equal(new Set(urls).size,1,file);
    }
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin===identity.id && qr.pixelValidatorUnchanged,JSON.stringify(qr));
    return {status:'PASS',id:identity.id,runtimeSHA256:identity.runtimeSHA256,parentRuntimeSHA256:mobileProfileFix.runtimeSHA256,
        rootPublicPairs:identity.canonicalFileCount,writeContract:identity.examWriteContract,qr,singleton};
}

