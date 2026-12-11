#!/usr/bin/env node
import {verifyR13A2CCandidateTest} from '../r13a-current-test/r13a2c-candidate-authority.mjs';
const r=verifyR13A2CCandidateTest(process.cwd(),import.meta.url);
if(r.identity.releaseAuthorized!==false||r.identity.productionDeployAuthorized!==false||r.identity.stagingPromotionAuthorized!==false||r.identity.cutoverAuthorized!==false||r.identity.writeAuthorized!==false)throw Error('R13A2C_PRIVILEGE_ESCALATION');
console.log(JSON.stringify(r));
