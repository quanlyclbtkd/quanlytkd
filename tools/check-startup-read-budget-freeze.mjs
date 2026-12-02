import {adjudicatedStartupMetric} from './current-release-contract-adjudication-r1/startup-contract.mjs';
import fs from 'node:fs'; import path from 'node:path'; const b=JSON.parse(fs.readFileSync('tools/v5u6a-read-budget-baseline.json','utf8')); let p=0,f=0; const c=(n,x,d='')=>{(x?(p++,console.log('✅',n)):(f++,console.error('❌',n,d)))};
function walk(dir,out=[]){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const q=path.join(dir,e.name); if(e.isDirectory()){if(['migrations','diagnostics'].includes(e.name))continue;walk(q,out)}else if(e.name.endsWith('.js'))out.push(q)}return out}
const files=['app.js',...walk('js')]; const pats={getDoc:/(?<![A-Za-z0-9_$])(?:getDoc|_getDoc|fbGetDoc)\s*\(/g,getDocs:/(?<![A-Za-z0-9_$])(?:getDocs|_getDocs|fbGetDocs|_pG4k)\s*\(/g,onSnapshot:/(?<![A-Za-z0-9_$])(?:onSnapshot|fbOnSnapshot)\s*\(/g}; const counts={getDoc:0,getDocs:0,onSnapshot:0}; for(const file of files){for(const line of fs.readFileSync(file,'utf8').split('\n')){const t=line.trim();if(t.startsWith('//')||t.startsWith('*')||t.startsWith('/*'))continue;for(const [k,r] of Object.entries(pats)){r.lastIndex=0;if(r.test(line))counts[k]++}}}
for(const k of Object.keys(counts)) c(`${k} runtime call sites do not increase (${counts[k]} <= ${b.callSiteCounts[k]})`,counts[k]<=b.callSiteCounts[k]);
const app=fs.readFileSync('app.js','utf8'), js=files.filter(x=>x!=='app.js').map(x=>fs.readFileSync(x,'utf8')).join('\n'); const wa=(app.match(/window\.[A-Za-z_$][A-Za-z0-9_$]*\s*=/g)||[]).length; const A=new Set((app.match(/window\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)||[]).map(x=>x.match(/window\.([A-Za-z_$][A-Za-z0-9_$]*)/)[1])); const M=new Set((js.match(/window\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)||[]).map(x=>x.match(/window\.([A-Za-z_$][A-Za-z0-9_$]*)/)[1])); const dup=[...A].filter(x=>M.has(x)).length;
const astMetric=adjudicatedStartupMetric(process.cwd());
if(astMetric){
    const {historical,current}=astMetric;
    console.log(`Historical regex diagnostic: ${current.regexMatches} / ${historical.legacyRegexCeiling}`);
    c(`AST direct window assignments do not increase (${current.directWindowAssignments} <= ${historical.directWindowAssignments})`,
        current.directWindowAssignments<=historical.directWindowAssignments);
    c(`AST duplicate window owners do not increase (${current.duplicateWindowOwners} <= ${historical.duplicateWindowOwners})`,
        current.duplicateWindowOwners<=historical.duplicateWindowOwners);
} else {
    c(`window assignments do not increase (${wa} <= ${b.globalMetrics.windowAssignments})`,wa<=b.globalMetrics.windowAssignments); c(`duplicate globals do not increase (${dup} <= ${b.globalMetrics.duplicateGlobals})`,dup<=b.globalMetrics.duplicateGlobals);
}
const startup=app.slice(app.indexOf('async function initSaaSDatabase'),app.indexOf('//  SUPER ADMIN: NÂNG CẤP')); c('no polling added to tenant startup',!startup.includes('setInterval(')); c('notification startup one-shot removed',!/(^|\n)\s*(?:window\.)?checkAdminNotifications\s*\(/m.test(startup)); c('transaction startup still delegates existing owner',startup.includes('startTransactionListenerAfterSettings'));
console.log('Current static counts:',counts); console.log(`PASS ${p}/${p+f}`); if(f) process.exit(1);
