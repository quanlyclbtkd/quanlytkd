import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const load = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = load('app.js');
const roster = load('js/ui/examRoster.js');
const html = load('index.html');
function block(source, start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    assert(from >= 0 && to > from, start);
    return source.slice(from, to);
}
const bridgeCode = block(app, '    function getExamAutoSelectActionState()', '    window.toggleAllExam =');
const ownerCode = block(roster, 'function selectPaid(', 'function toggleAll(');
const matchCode = block(roster, 'function paidMatches(', 'function currentSelection(');
const rosterFilters = block(roster, 'function updateFilters(', 'function paidMatches(');
const belt = 'Đai vàng - Cấp 7', next = 'Đai xanh lá - Cấp 6';
const period = '2026-Q4', month = '2026-12';
const statusMarkup = html.match(/<p id="examAutoSelectStatus"[^>]*>/u)?.[0] || '';
const statusText = new Map([...statusMarkup.matchAll(/(data-[a-z-]+)="([^"]+)"/gu)].map(([, key, value]) => [key, value]));
const current = overrides => ({
    period, verifiedComplete: true, state: 'COMPLETE', freshnessState: 'CURRENT', ledger: { byProfile: {} },
    ...overrides,
});

function fixture() {
    const paid = { disabled: true };
    const status = { textContent: '', getAttribute: name => statusText.get(name) };
    const upgrade = { disabled: false };
    const preview = {};
    const filters = {
        exam_filter_belt: { value: belt }, filterMonth: { value: month },
        selectPaidExamStudents: paid, examAutoSelectStatus: status, btnBatchUpgrade: upgrade, nextBeltPreview: preview,
    };
    const db = {};
    const selection = new Map([['manual', 'manual']]);
    const model = { selected: selection, eligible: new Map(), belt, month, branch:'all', scope:period, db, search:'', filterKey:[] };
    let view = current();
    let ownerCalls = 0;
    const toasts = [], syncs = [];
    const forbidden = () => { throw Error('Auto-select started I/O'); };
    const finance = { getExamQuarterView: () => view, loadExamQuarterEvidence: forbidden };
    const window = {
        userRole:'admin', __store:{ db, selectedMonth:month }, BELT_NEXT:{ [belt]:next },
        FinanceService:finance, showToast:message => toasts.push(message), renderExamList:() => {},
        requestExamQuarterRefresh:forbidden, isNewlyUpgradedExamStudent:(_id,p) => p.justUpgraded === true,
        _fb_init:Object.fromEntries(['getDoc','getDocs','getDocsFromServer','onSnapshot','runTransaction','writeBatch'].map(key=>[key,forbidden])),
    };
    const navigator = { onLine:true };
    const sandbox = vm.createContext({
        window, navigator, document:{ getElementById:id=>filters[id] },
        FinanceService:finance, state:model, syncSelection:v=>syncs.push(v),
        scope:q=>q, selectedBranch:()=> 'all', normalize:s=>s || '',
    });
    vm.runInContext(matchCode + ownerCode + bridgeCode, sandbox);
    const select = sandbox.selectPaid;
    window.ExamRoster = { selectPaid:v=>{ownerCalls++;return select(v);} };
    return {window, finance, navigator, model, selection, paid, status, upgrade, preview, filters, toasts, syncs,
        setView:nextView=>{view=nextView;}, calls:()=>ownerCalls,
        pick:()=>window.selectPaidStudents(), render:()=>window.updateNextBeltPreview(),
        ids:()=>[...model.selected.keys()],
    };
}

const cases = [
    ['in-flight takes priority', f=>{f.window.__examUpgradeInFlight=true;f.filters.exam_filter_belt.value='';}, /đang xác nhận/u],
    ['all belts', f=>{f.filters.exam_filter_belt.value='';}, /Chọn một cấp đai/u],
    ['highest belt', f=>{f.filters.exam_filter_belt.value='Đai Đen';}, /không có cấp tiếp theo/u],
    ['owner absent', f=>{delete f.window.ExamRoster;}, /khởi tạo/u],
    ['owner incompatible', f=>{f.window.ExamRoster={selectPaid:true};}, /khởi tạo/u],
    ['getter absent', f=>{delete f.finance.getExamQuarterView;}, /khởi tạo/u],
    ['viewer', f=>{f.window.userRole='viewer';}, /quản trị viên/u],
    ['access denied even with ledger', f=>f.setView(current({accessDenied:true})), /chưa có quyền/u],
    ['waiting for view', f=>f.setView(null), /Đang tải/u],
    ['initial loading', f=>f.setView({state:'LOADING',freshnessState:'LOADING'}), /Đang tải/u],
    ['loading previous evidence', f=>f.setView({state:'LOADING',retainedEvidence:true}), /Đang xác minh lại/u],
    ['retained evidence', f=>f.setView(current({retainedEvidence:true})), /đã cũ/u],
    ['expired evidence', f=>f.setView(current({freshnessState:'STALE'})), /đã cũ/u],
    ['partial evidence', f=>f.setView(current({state:'PARTIAL',verifiedComplete:false})), /Chưa xác minh đủ/u],
    ['offline evidence', f=>{f.navigator.onLine=false;}, /ngoại tuyến/u],
    ['timeout with drain', f=>f.setView(current({state:'PARTIAL',readFailure:'read-timeout',sdkDraining:true})), /vẫn đang xử lý/u],
    ['timeout without drain', f=>f.setView(current({state:'PARTIAL',readFailure:'read-timeout'})), /quá thời gian/u],
    ['missing ledger index', f=>f.setView(current({ledger:{byProfile:[]}})), /Chưa xác minh đủ/u],
];
for (const [name, prepare, message] of cases) {
    const f = fixture();
    prepare(f);
    f.render();
    assert.equal(f.paid.disabled,true,name);
    assert.match(f.status.textContent,message,name);
    assert.equal(f.pick(),false,name);
    assert.equal(f.calls(),0,name);
    assert.equal(f.toasts.length,1,name);
    assert.match(f.toasts[0],message,name);
    assert.equal(f.model.selected,f.selection,name);
    assert.deepEqual(f.ids(),['manual'],name);
    console.log('PASS',name);
}
{
    const f=fixture();
    f.setView({state:'LOADING',freshnessState:'LOADING'});
    f.render();
    assert.equal(f.paid.disabled,true);
    f.setView(current());
    f.render();
    assert.equal(f.paid.disabled,false);
    assert.equal(f.upgrade.disabled,false);
    assert.equal(f.preview.textContent,'→ Thăng lên: ' + next);
    assert.equal(f.status.textContent,'');
    console.log('PASS loading to complete without changing belt');
}
{
    const f=fixture();
    const paid = { beltAtPayment:belt, targetBelt:next };
    const byProfile = { right:paid, wrongSource:{...paid,beltAtPayment:'other'}, wrongTarget:{...paid,targetBelt:'other'}, upgraded:paid };
    for (const id of ['right','wrongSource','wrongTarget','upgraded','unpaid']) {
        f.model.eligible.set(id,{profile:{justUpgraded:id==='upgraded'}});
    }
    for (let index=0;index<43;index++) {
        const id='page-'+index;
        byProfile[id]=paid;
        f.model.eligible.set(id,{profile:{}});
    }
    f.setView(current({ledger:{byProfile:{...byProfile,outsideFilter:paid}}}));
    assert.equal(f.pick(),true);
    assert.equal(f.calls(),1);
    assert.deepEqual(f.ids(),['right',...Array.from({length:43},(_,i)=>'page-'+i)]);
    assert.equal(f.syncs.length,1);
    assert.match(f.toasts[0],/Đã chọn 44/u);
    console.log('PASS owner selects the full eligible roster and matches the receipt source and target');
}
{
    const f=fixture();
    assert.equal(f.pick(),true);
    assert.deepEqual(f.ids(),[]);
    assert.match(f.toasts[0],/Chưa có chứng từ/u);
    console.log('PASS validated zero matching profiles');
}
for (const timing of ['during render','during candidate scan']) {
    const f=fixture();
    f.model.eligible.set('paid',{profile:{}});
    f.setView(current({ledger:{byProfile:{paid:{beltAtPayment:belt,targetBelt:next}}}}));
    f.render();
    const expire=()=>f.setView(current({state:'PARTIAL',verifiedComplete:false,freshnessState:'STALE'}));
    if (timing==='during render') f.window.renderExamList=expire;
    else f.window.isNewlyUpgradedExamStudent=()=>{expire();return false;};
    assert.equal(f.pick(),false,timing);
    assert.equal(f.calls(),1,timing);
    assert.equal(f.paid.disabled,true,timing);
    assert.match(f.status.textContent,/đã cũ/u,timing);
    assert.equal(f.model.selected,f.selection,timing);
    assert.deepEqual(f.ids(),['manual'],timing);
    assert.equal(f.syncs.length,0,timing);
    assert.equal(f.toasts.length,1,timing);
    console.log('PASS expired quarter',timing);
}
const markup=html.match(/<button id="selectPaidExamStudents"[^>]*>/)?.[0];
assert(markup && /\bdisabled\b/.test(markup) && markup.includes('aria-describedby="examAutoSelectStatus"'));
assert.match(html,/<p id="examAutoSelectStatus"[^>]*aria-live="polite"[^>]*>Chọn/u);
assert.match(html,/#selectPaidExamStudents:disabled\s*\{[^}]*cursor:not-allowed/u);
assert.match(rosterFilters,/row\.belt === belt/);
assert.match(rosterFilters,/row\.branch === branch/);
assert.match(matchCode,/view\.ledger\.byProfile/);
assert.match(matchCode,/receipt\.beltAtPayment/);
assert.match(matchCode,/receipt\.targetBelt/);
assert.match(matchCode,/isNewlyUpgradedExamStudent/);
assert(!/\b(?:getDoc(?:s|FromServer|sFromServer)?|onSnapshot|writeBatch|runTransaction|loadExamQuarterEvidence|requestExamQuarterRefresh)\s*\(/u
    .test(bridgeCode+ownerCode));
console.log('PASS markup, owner scope, and action I/O boundary');
console.log('R13-A5 AUTO SELECT PASS ' + (cases.length + 6));

