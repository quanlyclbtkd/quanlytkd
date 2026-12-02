export const APP_SHA='a9c92d0246b028df0aacdf1e2bc72ab684fb7f7b4df9744dd76fc2351deaa3a5';
export const APP_TOKEN='a9r18-mi-lock-r1-'+APP_SHA.slice(0,12);
export const PARENT_TOKEN='a9r18-qr-report-r1-1-d2d00435f6ee';

export function requireLock(ok,code) {
    if(!ok) throw Object.assign(Error(code),{code});
}

export function lockCacheLineage(scopes) {
    let count=0;
    const updated=scopes.map(({token,edges})=>{
        const entry=edges.filter(([from,to])=>from==='index.html'&&to==='app.js');
        if(entry.length===0) return Object.freeze({token,edges:Object.freeze(edges.map(e=>Object.freeze([...e])))});
        requireLock(entry.length===1 && edges.length===1 && token===PARENT_TOKEN,'LOCK_PARENT_APP_LINEAGE_INVALID');
        count++;
        return Object.freeze({token:APP_TOKEN,edges:Object.freeze([Object.freeze([...entry[0]])])});
    });
    requireLock(count===1,'LOCK_PARENT_APP_LINEAGE_INVALID');
    return Object.freeze(updated);
}
