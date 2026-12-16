import {trialRequested,verifyExperimentalAuthority} from '../r15-cancellation/test-authority.mjs';
import {examUsability} from '../exam-usability-r13/pin.mjs';
import {verifyExamUsability} from '../exam-usability-r13/check-governance.mjs';
import {examParticipantIdentityPin} from '../exam-participant-identity-r14/pin.mjs';
import {verifyExamParticipantIdentityCheckpoint} from '../exam-participant-identity-r14/check-governance.mjs';
import {examLegacyScope} from '../exam-legacy-scope-r12/pin.mjs';
import {verifyExamLegacyScope} from '../exam-legacy-scope-r12/check-governance.mjs';
import {examAutoCollection} from '../exam-auto-collection-r11/pin.mjs';
import {verifyExamAutoCollection} from '../exam-auto-collection-r11/check-governance.mjs';
import {examActivation} from '../exam-activation-r10/pin.mjs';
import {verifyExamActivation} from '../exam-activation-r10/check-governance.mjs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {runtimeSHA256} from './pin.mjs';
import {checkpointRuntimeSHA256} from '../debt-filter-render-cache-key-r1/pin.mjs';
import {verifyDebtCheckpoint} from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import {examFeeCheckpoint} from '../exam-fee-setting-context-r2/pin.mjs';
import {examFeeOrderingCheckpoint} from '../exam-fee-ordering-r3/pin.mjs';
import {examQuarterR4} from '../exam-quarter-r4/pin.mjs';
import {mobileProfileFix} from '../exam-mobile-profile-fix/pin.mjs';
import {examReadFix} from '../exam-quarter-evidence-fix/pin.mjs';
import {examQuarterRecovery} from '../exam-quarter-recovery-r8/pin.mjs';
import {examGuardedCollection} from '../exam-collection-r9/pin.mjs';
import {verifyExamFeeCheckpoint} from '../exam-fee-setting-context-r2/check-governance.mjs';
import {verifyExamFeeOrderingCheckpoint} from '../exam-fee-ordering-r3/check-governance.mjs';
import {verifyCandidate} from './check-governance.mjs';
import {verifyExamQuarterR4} from '../exam-quarter-r4/check-governance.mjs';
import {verifyMobileProfileFix} from '../exam-mobile-profile-fix/check-governance.mjs';
import {verifyExamReadFix} from '../exam-quarter-evidence-fix/check-governance.mjs';
import {verifyExamQuarterRecovery} from '../exam-quarter-recovery-r8/check-governance.mjs';
import {verifyExamGuardedCollection} from '../exam-collection-r9/check-governance.mjs';
import {R13A2B_RUNTIME_SHA256,R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,verifyCurrentQrMultiitemTest} from '../r13a-current-test/qr-multiitem-authority.mjs';

const root = path.resolve(process.argv[2] ?? process.cwd());
const runtime = runtimeHash(root);
const quarterVerifiers = new Map([[examQuarterR4.runtimeSHA256,verifyExamQuarterR4],
    [mobileProfileFix.runtimeSHA256,verifyMobileProfileFix],[examReadFix.runtimeSHA256,verifyExamReadFix],
    [examQuarterRecovery.runtimeSHA256,verifyExamQuarterRecovery],
    [examGuardedCollection.runtimeSHA256,verifyExamGuardedCollection],
    [examActivation.runtimeSHA256,verifyExamActivation],
    [examAutoCollection.runtimeSHA256,verifyExamAutoCollection],
    [examLegacyScope.runtimeSHA256,verifyExamLegacyScope],
    [examUsability.runtimeSHA256,verifyExamUsability],
    [examParticipantIdentityPin.runtimeSHA256,verifyExamParticipantIdentityCheckpoint]]);
if (quarterVerifiers.has(runtime) || trialRequested()) {
    const verify = trialRequested() ? location => verifyExperimentalAuthority(location).identity : quarterVerifiers.get(runtime);
    console.log(JSON.stringify(verify(root), null, 2));
    const fixtures = ['debt-filter-render-cache-key-r1/fixture.mjs', 'exam-fee-setting-context-r2/fixture.mjs',
        'exam-fee-ordering-r3/fixture.mjs', 'exam-period-normalization-r3/fixture.mjs', 'exam-quarter-r4/runtime-contract.mjs'];
    if (runtime === examParticipantIdentityPin.runtimeSHA256 || trialRequested()) fixtures.push('exam-participant-identity-r14/check.mjs');
    for (const name of fixtures) {
        const result = spawnSync(process.execPath, [path.join(root, 'tools', name), root], { cwd: root, stdio: 'inherit' });
        if (result.error) throw result.error;
        if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
    }
} else if (runtime === examFeeOrderingCheckpoint.runtimeSHA256) {
    console.log(JSON.stringify(verifyExamFeeOrderingCheckpoint(root), null, 2));
    for (const name of ['debt-filter-render-cache-key-r1/fixture.mjs', 'exam-fee-setting-context-r2/fixture.mjs', 'exam-fee-ordering-r3/fixture.mjs', 'exam-period-normalization-r3/fixture.mjs']) {
        const result = spawnSync(process.execPath, [path.join(root, 'tools', name), root], { cwd: root, stdio: 'inherit' });
        if (result.error) throw result.error;
        if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
    }
} else if (runtime === examFeeCheckpoint.runtimeSHA256) {
    console.log(JSON.stringify(verifyExamFeeCheckpoint(root), null, 2));
    for (const pathName of ['debt-filter-render-cache-key-r1/fixture.mjs','exam-fee-setting-context-r2/fixture.mjs']) {
        const result = spawnSync(process.execPath,[path.join(root,'tools',pathName),root],{cwd:root,stdio:'inherit'});
        if (result.error) throw result.error;
        if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
    }
} else if (runtime === checkpointRuntimeSHA256) {
    console.log(JSON.stringify(verifyDebtCheckpoint(root), null, 2));
    const fixture = spawnSync(process.execPath,[path.join(root,'tools/debt-filter-render-cache-key-r1/fixture.mjs'),root],{cwd:root,stdio:'inherit'});
    if(fixture.error) throw fixture.error;
    process.exitCode = fixture.status ?? 1;
} else if (runtime === runtimeSHA256) {
    console.log(JSON.stringify(verifyCandidate(root), null, 2));
} else if (runtime === R13A2B_RUNTIME_SHA256 || runtime === R13A2C_RUNTIME_SHA256 || (runtime===R13A2D_RUNTIME_SHA256||(runtime===R13A3_RUNTIME_SHA256||runtime===R13A4_RUNTIME_SHA256||runtime===R13A5_RUNTIME_SHA256||runtime===R13A6_RUNTIME_SHA256||runtime===R13A7_RUNTIME_SHA256||runtime===R13A8_RUNTIME_SHA256||runtime===R13A9R2_RUNTIME_SHA256||runtime===R13A10_RUNTIME_SHA256||runtime===R13A11_RUNTIME_SHA256||runtime===R13A12_RUNTIME_SHA256||(runtime===R13A13R2_RUNTIME_SHA256||(runtime===R13A14R2_RUNTIME_SHA256||runtime===R13A14R3_RUNTIME_SHA256||(runtime===R13A15_RUNTIME_SHA256||runtime===R13A16_RUNTIME_SHA256)))))) {
    console.log(JSON.stringify(verifyCurrentQrMultiitemTest(root, import.meta.url), null, 2));
} else {
    const historical = path.resolve(root, 'tools/multiitem-single-flight-lock-ownership-r1/check-governance.mjs');
    const result = spawnSync(process.execPath, [historical, root], {cwd: root, stdio: 'inherit'});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
}
