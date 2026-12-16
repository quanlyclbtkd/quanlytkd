import fs from 'node:fs';
import path from 'node:path';
import {buildImportGraph,affectedModules} from '../v11r2/import-graph.mjs';
const root=path.resolve(process.argv[2]||'.'); const token='a9r18-r13a15-tuition-recorded-accounting-month-20261216';
const changed=['app.js','js/main.js','js/store.js','js/ui/render.js','js/ui/render/listComputationRefresh.js','js/ui/render/computation/financeRenderer.js','js/services/finance.service.js','js/modules/searchRuntime.js','js/modules/finance.js','js/modules/finance/finance.pagination.js','js/core/tuitionCommandBoundary.js','js/core/transactionCanonicalBoundary.js'];
const g=buildImportGraph(root); const scope=affectedModules(g,changed); const S=new Set(scope);
function withToken(url){const [base,frag]=url.split('#');const i=base.indexOf('?');const pathname=i<0?base:base.slice(0,i);const params=new URLSearchParams(i<0?'':base.slice(i+1));params.set('v',token);return pathname+'?'+params.toString()+(frag===undefined?'':'#'+frag)}
for(const file of scope){const p=path.join(root,file);let text=fs.readFileSync(p,'utf8');const reps=g.edges.filter(e=>e.from===file&&e.to&&S.has(e.to)).map(e=>({start:e.start,end:e.end,value:e.quoted?JSON.stringify(withToken(e.url)):withToken(e.url)}));for(const r of reps.sort((a,b)=>b.start-a.start))text=text.slice(0,r.start)+r.value+text.slice(r.end);fs.writeFileSync(p,text)}
console.log(JSON.stringify({token,count:scope.length,scope},null,2));
