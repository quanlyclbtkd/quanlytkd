import {parse} from '../v11r2/vendor/acorn.mjs';

export function importedName(source, relativeModule, exported, local=exported) {
  const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  return tree.body.flatMap(node=>node.type==='ImportDeclaration'&&node.source.value.split('?')[0]===relativeModule?
    node.specifiers.filter(s=>s.type==='ImportSpecifier'&&s.imported.name===exported&&s.local.name===local):[]).length===1;
}
export function declaredSource(source,names) {
  const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  return names.map(name=>{
    const rows=tree.body.map(node=>node.type==='ExportNamedDeclaration'?node.declaration:node)
      .filter(node=>node?.type==='FunctionDeclaration'&&node.id.name===name);
    if(rows.length!==1)throw Error('Expected exactly one function declaration: '+name);
    return source.slice(rows[0].start,rows[0].end);
  }).join('\n');
}

