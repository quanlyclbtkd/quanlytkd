import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parse } from '../v11r2/vendor/acorn.mjs';

const root = path.resolve(process.argv[2] ?? process.cwd());
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const slice = (source, start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert(from >= 0 && to > from, start);
    return source.slice(from, to);
};
const main = read('js/main.js');
const declarations = parse(main, { ecmaVersion: 'latest', sourceType: 'module' }).body.filter(
    node => node.type === 'FunctionDeclaration' && node.id?.name === '_installExamFeeSettingBridges'
);
assert.equal(declarations.length, 1);
const bridge = main.slice(declarations[0].start, declarations[0].end);
const app = read('app.js');
const multi = slice(app, 'function resetMultiItemExamAmount()', 'window.toggleMultiItemOther =');
const currency = slice(app, '(function setupMiCurrencyAll() {', '    setupMiCurrency(\'mi_other_display\'') + '})();';
const quick = slice(read('js/modules/finance.js'), 'window.quickCollectExam = ', '/** Ghi hai khoản học phí');
const deferred = () => Promise.withResolvers();

function fixture() {
    const databases = new Map();
    const rows = new Map([['a/general', { examFee: 340000 }], ['b/general', { examFee: 410000 }]]);
    const ui = new Map();
    const ops = { reads: [], writes: [], prompts: [], collected: [], alerts: [], timers: [] };
    let readGate = null;
    let writeGate = null;
    let nextReadError = null;
    let nextWriteError = null;
    let metadata = { fromCache: false, hasPendingWrites: false };
    let manualAmount = null;
    let renders = 0;
    const document = {
        getElementById(id) {
            if (!ui.has(id)) {
                ui.set(id, { value: '', textContent: '', checked: false, style: {}, dataset: {},
                    listeners: {}, addEventListener(type, listener) { this.listeners[type] = listener; } });
            }
            return ui.get(id);
        },
        querySelector: () => null,
    };
    const field = document.getElementById;
    const window = {
        _fb_init: {
            doc(db, clubs, club, settings, key) {
                assert.deepEqual([clubs, db.club, settings], ['clubs', club, 'settings']);
                return club + '/' + key;
            },
            async getDoc(ref) {
                ops.reads.push(ref);
                const result = rows.get(ref);
                const snapshot = { metadata, exists: () => result !== undefined, data: () => result };
                const gate = readGate;
                const error = nextReadError;
                readGate = nextReadError = null;
                if (gate) await gate.promise;
                if (error) throw error;
                return snapshot;
            },
            async setDoc(ref, data, opts) {
                ops.writes.push({ ref, examFee: data.examFee, merge: opts.merge });
                const gate = writeGate;
                const error = nextWriteError;
                writeGate = nextWriteError = null;
                if (gate) await gate.promise;
                if (error) throw error;
                rows.set(ref, { ...rows.get(ref), ...data });
            },
        },
        buildCanonicalExamPaymentLedger: () => ({ byName: {} }),
        mergeTransactionIntoRuntimeStore() {},
        showToast() {},
        invalidateCurrentTab() { renders += 1; },
    };
    vm.runInNewContext([bridge, multi, currency, quick, '_installExamFeeSettingBridges();'].join('\n'), {
        window, document, updateMultiItemTotal() {}, console: { warn() {}, info() {}, error() {} },
        setTimeout: callback => ops.timers.push(callback),
        alert: message => ops.alerts.push(message),
        prompt: (_message, suggestion) => { ops.prompts.push(suggestion); return manualAmount; },
        _profiles: () => ({ 'fixture-profile': { name: 'Võ sinh mẫu' } }),
        _clubId: () => window.__store.clubId,
        _vMonth: month => month === '2026-12',
        getLocalToday: () => '2026-12-02',
        _positiveAmount: amount => Number.isSafeInteger(amount) && amount > 0 ? amount : null,
        _guardAllowed: () => true,
        _finCtx: () => ({}),
        _finCtxCurrent: () => true,
        FinanceService: { getExamQuarterView: () => ({ canCollect: true }),
            requireExamUnpaidForWrite: async () => ({ status: 'UNPAID', intent: { period: '2026-Q4' } }),
            addTransaction: async tx => ops.collected.push(tx) },
    });
    function context(club = 'a', generation = 1, role = 'admin') {
        const uid = 'test-' + club;
        if (!databases.has(club)) databases.set(club, { club });
        window.__store = { clubId: club, db: databases.get(club), currentUser: { uid } };
        window.__verifiedAuthContextState = { uid, clubId: club, role, generation,
            sessionEpoch: generation, authGeneration: generation, ready: true, branchSelectionPending: false };
    }
    field('filterMonth').value = '2026-12';
    context();
    window.initExamFeeSettingUI();
    return { window, rows, ops, field, context,
        state: (status, amount) => {
            const state = window.getClubExamFeeState();
            assert.equal(state.status, status);
            assert.equal(state.amount, amount);
        },
        saveUI(value) {
            field('examFeeInput').value = String(value);
            return field('saveExamFeeBtn').listeners.click({ preventDefault() {} });
        },
        holdRead() { return readGate = deferred(); },
        holdWrite() { return writeGate = deferred(); },
        failRead() { nextReadError = new Error('read not verified'); },
        failWrite() { nextWriteError = new Error('write rejected'); },
        setMetadata(value) { metadata = value; },
        setManual(value) { manualAmount = value; },
        renderCount: () => renders,
    };
}

const passed = [];
async function check(id, run) {
    await run(fixture());
    passed.push(id);
}
await check('F01', async f => {
    const pending = f.window.loadClubExamFeeSetting();
    f.state('LOADING', null);
    await pending;
    f.state('CONFIGURED', 340000);
    assert.equal(f.field('exam_fee_all_actual').value, '340000');
    assert.deepEqual(f.ops.reads, ['a/general']);
});
await check('F02', async f => {
    f.rows.set('a/general', { unrelated: true });
    f.rows.set('a/main_config', { examFee: '360.000' });
    await f.window.loadClubExamFeeSetting();
    f.state('CONFIGURED', 360000);
    f.rows.delete('a/main_config');
    await f.window.loadClubExamFeeSetting();
    f.state('ABSENT', 250000);
    assert.equal(f.field('exam_fee_all_actual').value, '250000');
    assert.deepEqual(f.ops.reads, ['a/general', 'a/main_config', 'a/general', 'a/main_config']);
});
await check('F03', async f => {
    await f.window.loadClubExamFeeSetting();
    const gate = f.holdWrite();
    const pending = f.saveUI('390.000');
    assert.equal(f.field('examFeeStatus').textContent, 'Đang lưu...');
    assert.equal(f.renderCount(), 0);
    assert.equal(f.rows.get('a/general').examFee, 340000);
    gate.resolve();
    await pending;
    assert.match(f.field('examFeeStatus').textContent, /Đã lưu/);
    assert.equal(f.renderCount(), 1);
    assert.deepEqual(f.ops.writes, [{ ref: 'a/general', examFee: 390000, merge: true }]);
    await f.window.loadClubExamFeeSetting();
    f.state('CONFIGURED', 390000);
});
await check('F04', async f => {
    await f.window.loadClubExamFeeSetting();
    const gate = f.holdRead();
    const old = f.window.loadClubExamFeeSetting();
    assert.equal(await f.window.saveClubExamFeeSetting(390000), 390000);
    gate.resolve();
    assert.equal(await old, null);
    f.state('CONFIGURED', 390000);
    assert.equal(f.rows.get('a/general').examFee, 390000);
});
await check('F05', async f => {
    const gate = f.holdRead();
    const old = f.window.loadClubExamFeeSetting();
    f.rows.set('a/general', { examFee: 415000 });
    await f.window.loadClubExamFeeSetting();
    gate.resolve();
    assert.equal(await old, null);
    f.state('CONFIGURED', 415000);
});
await check('F06', async f => {
    const gate = f.holdWrite();
    const pending = f.saveUI(430000);
    assert.equal(f.field('saveExamFeeBtn').disabled, true);
    await f.saveUI(440000);
    assert.equal(await f.window.saveClubExamFeeSetting(450000), null);
    assert.equal(await f.window.loadClubExamFeeSetting(), null);
    assert.equal(f.ops.reads.length, 0);
    assert.equal(f.ops.writes.length, 1);
    gate.resolve();
    await pending;
    f.state('CONFIGURED', 430000);
    assert.equal(f.field('saveExamFeeBtn').disabled, false);
});
await check('F07', async f => {
    await f.window.loadClubExamFeeSetting();
    f.failWrite();
    await f.saveUI(390000);
    f.state('UNVERIFIED', null);
    assert.equal(f.rows.get('a/general').examFee, 340000);
    assert.match(f.field('examFeeStatus').textContent, /Lưu thất bại/);
    assert.equal(f.renderCount(), 0);
    assert.equal(f.ops.timers.length, 0);
});
await check('F08', async f => {
    const gate = f.holdRead();
    const old = f.window.loadClubExamFeeSetting();
    f.context('b', 2);
    f.state('UNVERIFIED', null);
    await f.window.loadClubExamFeeSetting();
    gate.resolve();
    assert.equal(await old, null);
    f.state('CONFIGURED', 410000);
});
await check('F09', async f => {
    const gate = f.holdWrite();
    const pending = f.saveUI(390000);
    f.context('b', 2);
    await f.window.loadClubExamFeeSetting();
    gate.resolve();
    await pending;
    assert.equal(f.rows.get('a/general').examFee, 390000);
    f.state('CONFIGURED', 410000);
    assert.equal(f.field('examFeeStatus').textContent, '');
    assert.equal(f.renderCount(), 0);
});
await check('F10', async f => {
    const gate = f.holdRead();
    const old = f.window.loadClubExamFeeSetting();
    f.context('a', 2);
    f.rows.set('a/general', { examFee: 380000 });
    await f.window.loadClubExamFeeSetting();
    gate.resolve();
    assert.equal(await old, null);
    f.state('CONFIGURED', 380000);
});
await check('F11', async f => {
    f.rows.set('a/main_config', { examFee: 450000 });
    f.failRead();
    assert.equal(await f.window.loadClubExamFeeSetting(), null);
    f.state('UNVERIFIED', null);
    assert.deepEqual(f.ops.reads, ['a/general']);
    for (const meta of [{ fromCache: true, hasPendingWrites: false },
        { fromCache: false, hasPendingWrites: true }, undefined]) {
        f.setMetadata(meta);
        await f.window.loadClubExamFeeSetting();
        f.state('UNVERIFIED', null);
        assert.equal(f.field('exam_fee_all_actual').value, '');
    }
});
await check('F12', async f => {
    for (const role of ['coach', 'viewer']) {
        f.context('a', 1, role);
        f.window.refreshExamFeeUI();
        assert.equal(f.field('saveExamFeeBtn').disabled, true);
        assert.equal(await f.window.saveClubExamFeeSetting(500000), null);
        await f.saveUI(500000);
    }
    assert.equal(f.ops.writes.length, 0);
});
await check('F13', async f => {
    const collect = () => f.window.quickCollectExam('fixture-profile', 'CS1');
    f.field('exam_fee_all_actual').value = '250000';
    assert.equal(await collect(), false);
    assert.equal(f.ops.prompts.at(-1), '');
    f.setManual('420.000');
    assert.equal(await collect(), true);
    assert.equal(f.ops.collected.at(-1).amount, 420000);
    await f.window.loadClubExamFeeSetting();
    await collect();
    assert.equal(f.ops.prompts.at(-1), 340000);
    f.rows.delete('a/general');
    await f.window.loadClubExamFeeSetting();
    await collect();
    assert.equal(f.ops.prompts.at(-1), 250000);
});
await check('F14', async f => {
    const actual = f.field('mi_exam_actual'), display = f.field('mi_exam_display');
    f.field('mi_exam_toggle').checked = true;
    f.field('exam_fee_all_actual').value = '250000';
    f.window.toggleMultiItemExam();
    assert.equal(actual.value, '');
    await f.window.loadClubExamFeeSetting();
    f.window.toggleMultiItemExam();
    assert.equal(actual.value, '340000');
    display.value = '470.000';
    display.listeners.input({ target: display });
    f.window.toggleMultiItemExam();
    assert.equal(actual.value, '470000');
    assert.equal(actual.dataset.examFeeSource, 'manual');
    f.rows.delete('a/general');
    await f.window.loadClubExamFeeSetting();
    f.window.toggleMultiItemExam();
    assert.equal(actual.value, '470000');
});
await check('F15', async f => {
    await f.saveUI(390000);
    const oldTimer = f.ops.timers[0];
    await f.saveUI(430000);
    oldTimer();
    assert.match(f.field('examFeeStatus').textContent, /430.000/);
    f.ops.timers[1]();
    assert.equal(f.field('examFeeStatus').textContent, '');
});
await check('F16', async f => {
    for (const value of [-340000, 1.5, Infinity, 'abc 340000', '12.34', null, {}, 0, Number.MAX_SAFE_INTEGER + 1]) {
        f.rows.set('a/general', { examFee: value });
        await f.window.loadClubExamFeeSetting();
        f.state('UNVERIFIED', null);
    }
    assert.equal(f.ops.writes.length, 0);
});
console.log(JSON.stringify({ status: 'PASS', passed, savedThrough: 'actual settings owner', realConsumers: ['QuickCollectExam', 'MultiItem'] }));
