import fs from 'node:fs';
import assert from 'node:assert/strict';
import {writeJson,readJson,now} from './common.mjs';
const output=process.argv[2], browserFile=process.argv[3];assert(output);
const source=fs.readFileSync('firestore.rules','utf8');
function block(name){const marker=`function ${name}(`;const start=source.indexOf(marker);assert(start>=0,'missing '+name);const brace=source.indexOf('{',start);let depth=0,end=brace;for(;end<source.length;end++){if(source[end]==='{')depth++;else if(source[end]==='}'&&--depth===0){end++;break;}}return source.slice(start,end);}
function calls(text){const names=['get','exists','getAfter','existsAfter'];return Object.fromEntries(names.map(n=>[n,(text.match(new RegExp(`(?<![A-Za-z0-9_.])${n}\\s*\\(`,'g'))||[]).length]));}
const helpers=['validTuitionDeleteAuditR18','allTuitionClaimsGoneR19','tuitionClaimsGoneHeadR20','tuitionClaimsGoneTailR20','tuitionClaimGoneR19','tuitionDeleteCompanionR18','tuitionClaimDeleteCompanionR18','tuitionPaymentFieldsOnly','pureTuitionReceiptR18'];
const staticPaths=Object.fromEntries(helpers.map(name=>[name,{direct:calls(block(name)),source:block(name)}]));
const browser=browserFile&&fs.existsSync(browserFile)?readJson(browserFile):null;
const monthCases=[1,3,6,9,12].map(n=>{const name=`TUITION_DELETE_${n}_MONTH${n===1?'':'S'}`;const found=browser?.cases?.find(c=>c.name===name);return{months:n,actualAuthenticatedCommand:found?.status||'NOT_RUN',rulesLimitBehavior:found?.status==='PASS'?'NO_LIMIT_REJECTION_OBSERVED':'NOT_PROVEN'};});
const claimCompletenessSplit={transactionDeleteHead:8,auditCreateTail:4,maxReceiptMonths:12};
const report={claimCompletenessSplit,status:browser?.status==='PASS'&&monthCases.every(c=>c.actualAuthenticatedCommand==='PASS')?'PASS':'BLOCKED',method:'static source-path call inventory + authenticated 1/3/6/9/12-month command outcomes; static counts are not billable reads and do not assume Rules caching',staticPaths:Object.fromEntries(Object.entries(staticPaths).map(([k,v])=>[k,{direct:v.direct}])),monthCases,notes:['R12.1-B v10 distributes deterministic claim absence checks as 8 on transaction-delete + 4 on audit-create to stay within the per-operation Rules budget while retaining all 12 checks.','A successful 12-month authenticated batch is behavioral evidence that the currently loaded Rules did not reject that path for access-call limit.','Static function-local counts do not equal Firestore billed reads or exact uncached per-operation totals.'],at:now()};writeJson(output,report);console.log(JSON.stringify(report,null,2));
