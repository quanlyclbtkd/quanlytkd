import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { examQuarterRecovery } from './pin.mjs';
import { restoreR7Runtime } from './scope.mjs';
import { examReadFix } from '../exam-quarter-evidence-fix/pin.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyModuleUrls } from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';

export function verifyExamQuarterRecovery(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examQuarterRecovery.id);
    assert(identity.testOnly);
    for (const key of ['rulesSHA256', 'indexesSHA256', 'examWriteContract', 'examCoverageContract']) {
        assert.equal(identity[key], examReadFix[key]);
    }
    const previous = restoreR7Runtime(root);
    const read = file => fs.readFileSync(path.join(root, file), 'utf8');
    const app = read('app.js');
    assert.equal(app.slice(0, app.indexOf('window.renderExamList =')),
        previous['app.js'].slice(0, previous['app.js'].indexOf('window.renderExamList =')));
    assert.equal(app.slice(app.indexOf('window.cancelExamPayment =')),
        previous['app.js'].slice(previous['app.js'].indexOf('window.cancelExamPayment =')));
    const service = 'js/services/finance.service.js';
    const unchanged = (start, end) => {
        const segment = text => {
            const a = text.indexOf(start);
            const b = end ? text.indexOf(end, a) : text.length;
            assert(a >= 0 && b > a, start);
            return text.slice(a, b);
        };
        assert.equal(segment(read(service)), segment(previous[service]), start);
    };
    unchanged('function _assertExamPaymentWritable', '    /** This checkpoint');
    unchanged('    examQuarterForMonth');
    const html = read('index.html');
    for (const bridge of ['and', 'or', 'getDocsFromServer', 'getDocFromServer']) {
        assert.equal((html.match(new RegExp('(?:import \\{|window\\._fb_init = \\{)[^}]*\\b' + bridge + '\\b', 'g')) || []).length, 2);
    }
    assert(html.indexOf('id="examQuarterPaidRoster"') < html.indexOf('id="examList"'));
    const { graph } = verifyModuleUrls(root);
    for (const file of ['app.js', 'js/main.js', service, 'js/listeners/exam.listeners.js',
        'js/core/examPeriod.js', 'js/core/examQuarterLedger.js']) {
        const urls = graph.edges.filter(edge => edge.to === file).map(edge =>
            new URL(edge.url, new URL(edge.kind === 'script-loader' ? 'index.html' : edge.from, 'https://test.invalid/')).href);
        assert.equal(new Set(urls).size, 1, file);
    }
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged, JSON.stringify(qr));
    return { status: 'PASS', id: identity.id, runtimeSHA256: identity.runtimeSHA256, parent: examReadFix.id,
        rootPublicPairs: identity.canonicalFileCount, writeContract: identity.examWriteContract, qr };
}
