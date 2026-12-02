import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parse} from '../v11r2/vendor/acorn.mjs';

const owners=new Set(['window','globalThis']);
const equality=new Set(['==','===','!=','!==']);
export function inspectGlobals(source, file='app.js') {
  const tokens=[], comments=[], mutations=[];
  const ast=parse(source,{ecmaVersion:'latest',sourceType:file==='app.js'?'script':'module',onToken:tokens,onComment:comments});
  function record(target, kind, operator) {
    if (target?.type==='MemberExpression'&&target.object.type==='Identifier'&&owners.has(target.object.name)){
      const key=!target.computed?target.property.name:
        target.property.type==='Literal'?String(target.property.value):null;
      mutations.push({owner:target.object.name,key,computed:target.computed,kind,operator,start:target.start});
    } else if (target?.type==='ObjectPattern') {
      for (const item of target.properties) record(item.type==='RestElement'?item:item.value,'destructure',operator);
    } else if (target?.type==='ArrayPattern') {
      for (const item of target.elements) record(item,'destructure',operator);
    } else if (target?.type==='RestElement') record(target.argument,'destructure',operator);
    else if (target?.type==='AssignmentPattern') record(target.left,'destructure',operator);
  }
  function walk(node) {
    if (!node||typeof node.type!=='string') return;
    if (node.type==='AssignmentExpression') record(node.left,node.operator==='='?'simple':'compound',node.operator);
    if (node.type==='UpdateExpression') record(node.argument,'update',node.operator);
    for (const value of Object.values(node)) {
      if(Array.isArray(value)) value.forEach(walk);
      else if(value&&typeof value==='object') walk(value);
    }
  }
  walk(ast);
  const compatible=mutations.filter(m=>m.owner==='window'&&!m.computed&&m.kind==='simple');
  const command=/window\.[A-Za-z_$][A-Za-z0-9_$]*\s*=/g;
  const started=new Set(compatible.map(site=>site.start));
  const legacyMatches={assignment:0,equality:0,comment:0,other:0};
  let tokenIndex=0, commentIndex=0;
  for (const m of source.matchAll(command)) {
    const loc=m.index+m[0].length-1;
    while(tokens[tokenIndex]?.end<=loc)tokenIndex++;
    while(comments[commentIndex]?.end<=loc)commentIndex++;
    const token=tokens[tokenIndex];
    if(started.has(m.index))legacyMatches.assignment++;
    else if(comments[commentIndex]?.start<=loc)legacyMatches.comment++;
    else if(token&&equality.has(source.slice(token.start,token.end)))legacyMatches.equality++;
    else legacyMatches.other++;
  }
  return {compatible,mutations,legacyMatches};
}

function keyed(rows,keyOf) {
  const keys=new Map();
  for(const row of rows){
    const key=keyOf(row);
    keys.set(key,(keys.get(key)??0)+1);
  }
  return Object.fromEntries([...keys].sort(([a],[b])=>a.localeCompare(b)));
}
export function compatibleSignature(source) {
  return keyed(inspectGlobals(source).compatible,site=>site.key);
}
export function requireSameCurrentWindowOwners(reference, observed) {
  assert.deepEqual(observed,reference,'UNAUTHORIZED_CURRENT_WINDOW_ASSIGNMENT');
}
function jsFiles(root,dir='js') {
  return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(entry=>{
    const rel=dir+'/'+entry.name;
    if(entry.isDirectory()) return ['migrations','diagnostics'].includes(entry.name)?[]:jsFiles(root,rel);
    return entry.name.endsWith('.js')?[rel]:[];
  }).sort();
}
export function measureTree(root) {
  const app=inspectGlobals(fs.readFileSync(path.join(root,'app.js'),'utf8'));
  const paths=jsFiles(root);
  const files=paths.map(file=>[file,inspectGlobals(fs.readFileSync(path.join(root,file),'utf8'),file)]);
  const appNames=new Set(app.compatible.map(s=>s.key));
  const moduleCompatible=files.flatMap(([,stats])=>stats.compatible);
  const duplicates=[...new Set(moduleCompatible.map(s=>s.key))].filter(name=>appNames.has(name)).sort();
  return {
    legacyRegexCount:Object.values(app.legacyMatches).reduce((a,b)=>a+b,0),
    legacyRegexCategories:app.legacyMatches,
    compatibilityMetric:{directWindowAssignments:app.compatible.length,duplicateAcrossAppAndModules:duplicates,
      include:['noncomputed window.property with plain assignment ='],countedBy:'AST assignment occurrences'},
    expandedAppMetrics:keyed(app.mutations,row=>[row.owner,row.kind,row.computed?'computed':'direct'].join(':')),
    modulesExamined:paths.length,
    expandedModuleMetrics:keyed(files.flatMap(([,stats])=>stats.mutations),row=>[row.owner,row.kind,row.computed?'computed':'direct'].join(':')),
    computedKeys:'Literal keys tracked. Dynamic keys lack a fixed owner name.',
    duplicatePolicy:'Intersection of distinct compatible window property names in app.js and js/** modules',
    excluded:['comparisons','comments','strings and template literal text'],
    historicalASTThreshold:null,
  };
}

