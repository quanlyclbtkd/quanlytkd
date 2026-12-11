import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {root,writeJson,now} from './common.mjs';

const output=process.argv[2]||path.join(root,'evidence/R121E/R121E_STATIC_FOOTPRINT.json');
const stat=(rel)=>{
  const p=path.join(root,rel),buf=fs.readFileSync(p);
  return {file:rel,rawBytes:buf.length,gzipBytes:zlib.gzipSync(buf,{level:9}).length};
};
function walk(dir){
  const out=[];
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,e.name);
    if(e.isDirectory()){
      if(['node_modules','.git','evidence','tools','handoff'].includes(e.name))continue;
      out.push(...walk(p));
    }else if(/\.(?:js|mjs)$/.test(e.name))out.push(p);
  }
  return out;
}
const jsFiles=walk(root);
let text='';
for(const p of jsFiles)text+=fs.readFileSync(p,'utf8')+'\n';
const counts={
  getDoc:(text.match(/\bgetDoc\s*\(/g)||[]).length,
  getDocFromServer:(text.match(/\bgetDocFromServer\s*\(/g)||[]).length,
  getDocs:(text.match(/\bgetDocs\s*\(/g)||[]).length,
  getDocsFromServer:(text.match(/\bgetDocsFromServer\s*\(/g)||[]).length,
  onSnapshot:(text.match(/\bonSnapshot\s*\(/g)||[]).length
};
const result={
  status:'PASS',at:now(),
  app:stat('app.js'),main:stat('js/main.js'),
  examCancellation:stat('js/services/examCancellationTransaction.js'),
  financeService:stat('js/services/finance.service.js'),
  sourceJsFileCount:jsFiles.length,
  broadStaticCallSites:counts,
  note:'Static call-site counts are source occurrences, not runtime or billable Firestore reads.'
};
writeJson(output,result);
console.log(JSON.stringify(result,null,2));
