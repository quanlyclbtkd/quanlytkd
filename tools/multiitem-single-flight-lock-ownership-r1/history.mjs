import fs from 'node:fs';
import path from 'node:path';
import { sha } from '../current-lineage-governance-r1/build-manifest.mjs';
import { parse } from '../v11r2/vendor/acorn.mjs';
import { MANIFEST } from './policy.mjs';

const SUCCESSOR='MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE';
export function history(root) {
    const text=fs.readFileSync(path.join(root,'tools/v11r2/source-identity.mjs'),'utf8');
    const tree=parse(text,{ecmaVersion:'latest',sourceType:'module'});
    const pins=new Map();
    let successorCount=0;
    for(const statement of tree.body) {
        for(const node of (statement.declaration??statement).declarations??[]) {
            const init=node.init, value=init?.arguments?.[0];
            if(init?.callee?.object?.name!=='Object'||init.callee.property?.name!=='freeze'||
                value?.type!=='ObjectExpression'||!value.properties.some(p=>(p.key?.name??p.key?.value)==='runtimeSHA256')) continue;
            if(node.id.name===SUCCESSOR) successorCount++;
            else pins.set(node.id.name,sha(text.slice(node.start,node.end)));
        }
    }
    const directory=path.posix.dirname(MANIFEST);
    const manifests=fs.readdirSync(path.join(root,directory)).sort()
        .filter(name=>name.endsWith('.json')&&directory+'/'+name!==MANIFEST)
        .map(name=>[directory+'/'+name,sha(fs.readFileSync(path.join(root,directory,name)))]);
    const entries=[...pins].sort();
    return {pinCount:entries.length,manifestCount:manifests.length,successorCount,
        pinDigest:sha(JSON.stringify(entries)),manifestDigest:sha(JSON.stringify(manifests)),
        pins:Object.fromEntries(entries),manifests:Object.fromEntries(manifests)};
}
