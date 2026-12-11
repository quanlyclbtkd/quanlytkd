#!/usr/bin/env node
import {verifyR13A2DCandidateTest} from '../r13a-current-test/r13a2d-candidate-authority.mjs';
const r=verifyR13A2DCandidateTest(process.cwd(),import.meta.url);
console.log(JSON.stringify(r,null,2));
