import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export const period = '2026-Q4', revision = 'demo-quarter-proof', fee = 250000;
export const quarter = { periodKey: period, year: 2026, quarter: 4, startMonth: '2026-10', endMonth: '2026-12' };
const confirmed = { fromCache: false, hasPendingWrites: false };
let run = 0;

export function records(n) {
    return Array.from({length:n}, (_,index)=>{
        const suffix=String(index+1).padStart(4,'0');
        return { id:`tx-${suffix}`, profileId:`p-${suffix}`, type:'Lệ phí thi', amount:fee, examAmount:fee,
            examPeriod:period, examWriteRevision:revision, date:'2026-10-01', txMonth:'2026-10', branch:'CS1',
            currentBeltAtPayment:'Đai vàng - Cấp 7', examTargetBelt:'Đai xanh lá - Cấp 6',
            financialSchemaR14:'typed-payment-parts-v2' };
    });
}

export async function setupQuarter(source, n, options={}) {
    const target = pathToFileURL(path.resolve(source,'js/services/finance.service.js'));
    const { FinanceService:finance } = await import(`${target.href}?quarter-proof=${++run}`);
    const rows=records(n);
    if (options.expenseOverlap) rows.push({ id:'tx-expense', type:'Chi phí kỳ thi', amount:45000,
        examPeriod:period, txMonth:'2026-10', date:'2026-10-02', branch:'CS1', description:'Chi phí giả lập' });
    options.prepareRows?.(rows);
    if (options.legacyOverlap) rows[0]={...rows[0],examTitle:'Thi Quý 4/2026'};
    const principal={uid:'demo-admin',clubId:'demo-club',role:'admin',ready:true,generation:1,sessionEpoch:1,authGeneration:1};
    const store={db:{app:{options:{projectId:'demo-exam-proof'}}},clubId:principal.clubId,auth:{currentUser:{uid:principal.uid}},
        profiles:Object.fromEntries(rows.filter(row=>row.profileId).map(row=>[row.profileId,{displayName:row.profileId,
            branch:'CS1',status:'active',belt:'Đai vàng - Cấp 7'}]))};
    const mock={month:'2026-12',ops:[],inFlight:0,maxInFlight:0};
    const ref=(_db,...parts)=>({path:parts.join('/')});
    const snapshot=(data,metadata=confirmed)=>({metadata,exists:()=>data!==undefined,data:()=>data});
    const doc=(row,collection)=>({id:row.id,ref:{path:`${collection}/${row.id}`},data:()=>row});
    const matches=(row,filter)=>{
        if (filter.kind==='and') return filter.filters.every(item=>matches(row,item));
        if (filter.kind==='or') return filter.filters.some(item=>matches(row,item));
        if (filter.kind!=='where') return true;
        return filter.op==='in'?filter.value.includes(row[filter.key]):row[filter.key]===filter.value;
    };
    const baseRows=q=>rows.filter(row=>q.filters.every(filter=>matches(row,filter)));
    const findSource=q=>q.filters.find(filter=>filter.kind==='where'&&['examPeriod','txMonth','examTitle'].includes(filter.key))?.key||'historical-month';
    const io=async (event,action)=>{
        mock.ops.push(event);
        mock.maxInFlight=Math.max(mock.maxInFlight,++mock.inFlight);
        try { return await action(); } finally { mock.inFlight--; }
    };
    let canonicalPages=0, canonicalCounts=0, certificates=0;
    const sdk={doc:ref,collection:ref,
        where:(key,op,value)=>({kind:'where',key,op,value}),
        and:(...filters)=>({kind:'and',filters}),or:(...filters)=>({kind:'or',filters}),
        documentId:()=> '__name__', orderBy:key=>({kind:'order',key}),limit:size=>({kind:'limit',size}),
        startAfter:document=>({kind:'cursor',document}),
        query:(collection,...filters)=>({path:collection.path,filters:[...collection.filters||[],...filters]}),
        getDocFromServer:ref=>io({kind:'point',path:ref.path},async()=>{
            const parts=ref.path.split('/');
            if (options.waitForPoint) await options.waitForPoint(parts);
            if (parts.length===2) {
                if (options.sealed!==undefined) return snapshot({examEnabled:true,examQuarterSealV1:{phase:'sealed-read-only',
                    revision,periods:{[period]:{documents:options.sealed,unresolved:0}}}});
                return snapshot({examEnabled:true,examCancellationR15:'test-only'});
            }
            if (options.sealed!==undefined||options.legacyOverlap) return snapshot(undefined);
            return snapshot({schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',phase:'ACTIVE',
                period:parts[3],revision:++certificates===2&&options.newRevision?'demo-changed':revision,
                unresolved:0,blockedProfiles:options.blockedProfiles || {},historyDigest:'a'.repeat(64)});
        }),
        getDocsFromServer:q=>io({kind:'page',source:findSource(q),after:q.filters.find(item=>item.kind==='cursor')?.document.id}, async()=>{
            assert.equal(q.filters.find(item=>item.kind==='order')?.key,'__name__');
            const canonical=q.filters.find(item=>item.key==='examPeriod');
            const index=canonical?.value===period?++canonicalPages:0;
            const after=q.filters.find(item=>item.kind==='cursor')?.document.id||'';
            const pageSize=q.filters.find(item=>item.kind==='limit').size;
            let docs=baseRows(q).filter(row=>row.id>after).slice(0,pageSize).map(row=>doc(row,q.path));
            if (options.page) docs=await options.page({docs,index,canonical,after,finance,source:findSource(q)});
            const entry=mock.ops.at(-1);
            assert.equal(entry.kind,'page');
            Object.assign(entry,{documents:docs.length,lastId:docs.at(-1)?.id});
            return { docs,size:docs.length,metadata:options.snapshotMetadata||confirmed };
        }),
        getCountFromServer:q=>io({kind:'count',source:findSource(q)},async()=>{
            assert(!q.filters.some(filter=>['cursor','limit'].includes(filter.kind)));
            const index=findSource(q)==='examPeriod'?++canonicalCounts:0;
            const count=options.count?await options.count({count:baseRows(q).length,index,source:findSource(q)}):baseRows(q).length;
            mock.ops.at(-1).documents=count;
            return {data:()=>({count})};
        }),
    };
    globalThis.document={getElementById:id=>id==='filterMonth'?{value:mock.month}:null};
    globalThis.location={protocol:'http:',hostname:'127.0.0.1'};
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:!options.offline}});
    globalThis.window={__store:store,__verifiedAuthContextState:principal,userRole:principal.role,_fb_init:sdk};
    return {finance,store,principal,mock,seed:rows};
}

export function pause() {
    let begin, release;
    const started=new Promise(resolve=>{begin=resolve;});
    const pending=new Promise(resolve=>{release=resolve;});
    return {started,release,wait:async()=>{begin();await pending;}};
}
