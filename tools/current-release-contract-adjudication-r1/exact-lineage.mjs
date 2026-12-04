import { examParticipantIdentityPin } from '../exam-participant-identity-r14/pin.mjs';
import { examUsability } from '../exam-usability-r13/pin.mjs';
import { examLegacyScope } from '../exam-legacy-scope-r12/pin.mjs';
import { examAutoCollection } from '../exam-auto-collection-r11/pin.mjs';
import {examActivation} from '../exam-activation-r10/pin.mjs';
import {examFeeCheckpoint} from '../exam-fee-setting-context-r2/pin.mjs';
import {examFeeOrderingCheckpoint} from '../exam-fee-ordering-r3/pin.mjs';
import {examQuarterR4} from '../exam-quarter-r4/pin.mjs';
import {mobileProfileFix} from '../exam-mobile-profile-fix/pin.mjs';
import {examReadFix} from '../exam-quarter-evidence-fix/pin.mjs';
import {examQuarterRecovery} from '../exam-quarter-recovery-r8/pin.mjs';
import {examGuardedCollection} from '../exam-collection-r9/pin.mjs';
import {debtRenderCheckpoint} from '../debt-filter-render-cache-key-r1/pin.mjs';
import {debtFilterPin} from '../debt-filter-accessible-name-r1/pin.mjs';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {verifySourceIdentity} from '../v11r2/source-identity.mjs';

const known=new Map([
  [examFeeOrderingCheckpoint.runtimeSHA256,examFeeOrderingCheckpoint.id],
  [examQuarterR4.runtimeSHA256,examQuarterR4.id],
  [mobileProfileFix.runtimeSHA256,mobileProfileFix.id],
  [examReadFix.runtimeSHA256,examReadFix.id],
  [examQuarterRecovery.runtimeSHA256,examQuarterRecovery.id],
  [examGuardedCollection.runtimeSHA256,examGuardedCollection.id],
  [examActivation.runtimeSHA256,examActivation.id],
  [examAutoCollection.runtimeSHA256,examAutoCollection.id],
  [examLegacyScope.runtimeSHA256,examLegacyScope.id],
  [examUsability.runtimeSHA256,examUsability.id],
  [examParticipantIdentityPin.runtimeSHA256,examParticipantIdentityPin.id],
  [examFeeCheckpoint.runtimeSHA256,examFeeCheckpoint.id],
  [debtRenderCheckpoint.runtimeSHA256,debtRenderCheckpoint.id],
  [debtFilterPin.runtimeSHA256,debtFilterPin.id],
  ['9367fe9a148d8963b311471b3e4fa42cf9257593bbd660a281cb3c328b6e02ec',
   'V11R6_A9R18_MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1'],
  ['b668965a6e7948ed092209bdfe69863e53c8475456dacb51d4fdeecdc2aebf9f',
   'V11R6_A9R18_MULTIITEM_LOCK_RELEASE_CLOSURE_R1_2'],
]);
export function hasAdjudicatedAuthority(root) {
  const runtime=runtimeHash(root);
  const expected=known.get(runtime);
  if (!expected) return false;
  const identity=verifySourceIdentity(root,runtime);
  if (identity.id!==expected || identity.derivedFrom) throw Error('Adjudication runtime identity mismatch');
  return true;
}

