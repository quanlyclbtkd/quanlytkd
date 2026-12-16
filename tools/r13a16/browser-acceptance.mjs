import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { browserExecutable, loadPlaywright } from '../test-runtime.mjs';

const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const playwright = loadPlaywright();
const { startRuntimeServer } = await import(pathToFileURL(path.join(root, 'tools/r121e/runtime-server.mjs')));
const projectId = 'demo-a9r18-r121e';
const emulatorPort = 8180;
const authPort = 9099;
const baseUrl = 'http://127.0.0.1:4173/index.html';
const uniformSize = 'Size 1m7';
const sku = 'Võ phục|||' + uniformSize;
const password = 'Synthetic-R13-A16-Only!';
const stage = process.env.R13A16_STAGE || 'after';
const fixture429 = stage === 'before';
const report = { stage, projectId, emulatorPort, sdk: '10.7.1', scenarios: [] };
const out = path.resolve(process.env.R13A16_BROWSER_OUTPUT || 'evidence/R13A16_BROWSER_ACCEPTANCE.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
assert(['before', 'after'].includes(stage));
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
const env = await initializeTestEnvironment({
  projectId, firestore: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') },
});
const server = await startRuntimeServer();
const browser = await playwright.chromium.launch({
  executablePath: browserExecutable(playwright),
  args: ['--no-sandbox', '--disable-background-networking'],
});

const fixtureName = 'Test Tuition Member';
const receiptId = 'TX_R13A16_CLASSIFIED';
const testDate = '2026-12-16';
const testMonth = '2026-12';
const previousMonth = '2026-11';
const profile = {
  status: 'active', branch: 'CS1', displayName: fixtureName, profileId: fixtureName,
  tuitionFee: 400000, paidMonths: [previousMonth], paidUntil: previousMonth,
  admissionDate: '2026-10-01', admissionMonth: '2026-10', createdAt: '2026-10-01',
};
async function createUser(label) {
  const email = 'r13a16-' + label.toLowerCase() + '-' + Date.now().toString(36) + '@example.test';
  const response = await fetch('http://127.0.0.1:' + authPort + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.ok, true, 'Auth emulator could not create fixture');
  return { email, uid: (await response.json()).localId };
}

async function seed(clubId, user, kind, balance) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = sdk.writeBatch(db);
    const club = ['clubs', clubId];
    const write = (parts, data) => batch.set(sdk.doc(db, ...parts), data);
    write(club, { clubName: clubId, accountStatus: 'active', expiryDate: '2099-12-31', coachAclEpoch: 1 });
    write(['users', user.uid], { role: 'admin', status: 'active', clubId, branch: 'CS1', email: user.email });
    write([...club, 'settings', 'main_config'], { branchCount: 1, branchNames: ['CS1'], location: 'Test' });
    write([...club, 'settings', 'inventory_stats'], {
      [sku + '_balance']: balance, [sku + '_in']: balance + 1, [sku + '_out']: 1,
      inventoryHistoryRevision: 'SeedInventoryRevision1',
    });
    write([...club, 'profiles', fixtureName], profile);
    if (kind.startsWith('delete')) {
      write([...club, 'transactions', receiptId], {
        type: 'Học phí', amount: 400000, branch: 'CS1', date: testDate, txMonth: previousMonth,
        recordedMonth: testMonth, accountingMonth: previousMonth, packageMonths: [previousMonth],
        studentName: fixtureName, description: fixtureName, profileId: fixtureName,
        ...(kind === 'delete-claims' ? { tuitionClaimSchema: 'tuition-claim-v1' } : {}),
        financialClassificationR14: {
          status: 'VERIFIED_NON_EXAM', receiptId, revision: 'r13a16-classified-legacy', sourceDigest: 'a'.repeat(64),
        },
      });
    }
    if (kind === 'delete-claims') {
      write([...club, 'tuitionClaims', fixtureName + '__' + previousMonth], {
        schema: 'tuition-claim-v1', profileId: fixtureName, profileDocId: fixtureName, receiptId, month: previousMonth, branch: 'CS1', amount: 400000,
      });
    }
    if (kind.startsWith('multi')) {
      write([...club, 'inventory', 'INVENTORY_DEBT'], {
        type: 'Xuất bán', category: 'Võ phục', size: uniformSize, qty: 1, unpaid: true,
        amount: 100000, profileId: fixtureName, studentName: fixtureName, desc: fixtureName,
        date: testDate, timestamp: 1797379200000,
      });
    }
    await batch.commit();
  });
}

async function documents(clubId) {
  const state = {};
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const base = ['clubs', clubId];
    for (const name of ['profiles', 'transactions', 'inventory', 'tuitionClaims', 'tuitionDeleteAudits']) {
      const rows = await sdk.getDocs(sdk.collection(db, ...base, name));
      state[name] = Object.fromEntries(rows.docs.map((row) => [row.id, row.data()]));
    }
    const stats = await sdk.getDoc(sdk.doc(db, ...base, 'settings', 'inventory_stats'));
    state.stats = stats.data();
  });
  return state;
}

function listenForFirestore(scenario, context) {
  return context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort('blockedbyclient');
    if (scenario.actionActive && url.port === String(emulatorPort) && request.method() === 'POST') {
      const body = request.postData() || '';
      const isBatchGet = url.pathname.endsWith('documents:batchGet');
      if (isBatchGet) {
        scenario.batchGetCalls++;
        if (body.includes('/settings/inventory_stats')) {
          scenario.stockBatchGetCalls++;
          if (fixture429 && scenario.kind !== 'delete') {
            scenario.injected429++;
            return route.fulfill({ status: 429, json: { error: {
              code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded (stock BatchGet fixture)',
            } } });
          }
        }
      }
      if (/\/inventory\/|inventory_stats|tuitionDeleteAudit/.test(body) && !isBatchGet) {
        scenario.writeTransport.push({ path: url.pathname, method: request.method() });
      }
    }
    return route.continue();
  });
}

async function addStudent(page, name) {
  await page.evaluate(() => window.openAddModal());
  await page.waitForFunction(() => document.getElementById('add_shift').disabled === false);
  await page.evaluate(async ({ name, testDate, uniformSize }) => {
    window.renderAdmissionUniformSizeOptions?.({ reason: 'browser-test-hydrated-open' });
    const values = {
      add_name: name, add_date: testDate, add_package: '1', add_uniform_size: uniformSize,
      add_fee_actual: '400000', add_fee_display: '400.000', add_fee_default_actual: '400000',
      add_fee_default_display: '400.000', add_uniform_actual: '200000', add_uniform_display: '200.000',
    };
    for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
    if (document.getElementById('add_uniform_size').value !== uniformSize) throw Error('Uniform missing from hydrated form: ' + Array.from(document.getElementById('add_uniform_size').options, (option) => option.value).join(','));
    await window.addNewStudent();
  }, { name, testDate, uniformSize });
}

async function payMultiItem(page, quantity = 3) {
  await page.evaluate(async ({ fixtureName, testMonth, uniformSize, quantity }) => {
    window.openMultiItemModal();
    document.getElementById('mi_name').value = fixtureName;
    document.getElementById('mi_name_search').value = fixtureName;
    if (!window.__store.profiles[fixtureName]) throw Error('MultiItem profile not loaded');
    await window._refreshMiHistoryBadges(fixtureName, window.__store.profiles[fixtureName]);
    const debt = document.querySelector('.mi-inv-debt-check[data-inv-id="INVENTORY_DEBT"]');
    if (!debt) throw Error('Inventory debt missing from MultiItem');
    debt.checked = true;
    document.getElementById('mi_tuition_enabled').checked = true;
    document.getElementById('mi_inv_toggle').checked = true;
    document.getElementById('mi_inv_category').value = 'Võ phục';
    window.toggleMiInvCategory();
    const values = {
      mi_tuition_month: testMonth, mi_tuition_pkg: '1', mi_tuition_actual: '400000',
      mi_inv_size_select: uniformSize, mi_inv_qty: String(quantity), mi_inv_price_actual: '200000',
      mi_inv_total_actual: String(quantity * 200000),
    };
    for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
    await window.processMultiItem('pay');
  }, { fixtureName, testMonth, uniformSize, quantity });
}

async function saleForm(page) {
  await page.evaluate(async ({ testDate, uniformSize }) => {
    const fields = {
      inv_category: 'Võ phục', inv_type: 'Xuất bán', inv_date: testDate, inv_size: uniformSize,
      inv_qty: '1', inv_desc: 'Counter Sale', inv_priceActual: '200000', inv_totalActual: '200000',
    };
    for (const [id, value] of Object.entries(fields)) document.getElementById(id).value = value;
    document.getElementById('inv_unpaid').checked = false;
    const form = document.getElementById('inventoryForm');
    await form.onsubmit({ preventDefault() {}, target: form });
  }, { testDate, uniformSize });
}

function stockCommitBarrier() {
  let arrivals = 0;
  let release;
  let reject;
  let timer;
  const gate = new Promise((resolve, fail) => { release = resolve; reject = fail; });
  return () => {
    arrivals++;
    if (arrivals === 1) timer = setTimeout(() => reject(Error('The peer did not stage a stock write')), 10000);
    if (arrivals === 2) {
      clearTimeout(timer);
      release();
    }
    return gate;
  };
}

async function installCounters(page, beforeStockCommit) {
  if (beforeStockCommit) await page.exposeFunction('__a16StockCommit', beforeStockCommit);
  await page.evaluate(() => {
    const owner = window._fb_init;
    const runTransaction = owner.runTransaction;
    const writeBatch = owner.writeBatch;
    const counters = { runTransactions: 0, transactionGets: 0, stockBatches: [] };
    window.__testA16Counters = counters;
    owner.runTransaction = (db, action, opts) => {
      counters.runTransactions++;
      return runTransaction(db, transaction => {
        const get = transaction.get.bind(transaction);
        transaction.get = (...args) => { counters.transactionGets++; return get(...args); };
        return action(transaction);
      }, opts);
    };
    owner.writeBatch = (db) => {
      const batch = writeBatch(db);
      const commit = batch.commit.bind(batch);
      const paths = [];
      for (const method of ['set', 'update', 'delete']) {
        const stage = batch[method].bind(batch);
        batch[method] = (ref, ...args) => {
          paths.push(ref.path);
          return stage(ref, ...args);
        };
      }
      batch.commit = async () => {
        if (paths.some(path => path.endsWith('/settings/inventory_stats'))) {
          counters.stockBatches.push(paths);
          await window.__a16StockCommit?.();
        }
        return commit();
      };
      return batch;
    };
  });
}

async function run(kind, balance) {
  const scenario = { kind, status: 'FAIL', batchGetCalls: 0, stockBatchGetCalls: 0, injected429: 0,
    writeTransport: [], errors: [], dialogs: [], toasts: [] };
  report.scenarios.push(scenario);
  const context = await browser.newContext({ viewport: { width: 410, height: 890 }, timezoneId: 'Asia/Ho_Chi_Minh', serviceWorkers: 'block' });
  let page;
  let peerContext;
  const concurrent = kind.endsWith('-concurrent');
  const synchronizeStockWrites = concurrent ? stockCommitBarrier() : undefined;
  const clubId = 'R13A16_' + kind + '_' + Date.now().toString(36);
  try {
    const user = await createUser(kind);
    await seed(clubId, user, kind, balance);
    const before = await documents(clubId);
    await listenForFirestore(scenario, context);
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', event => {
      if ((event.type() === 'error' || event.type() === 'warning') && scenario.errors.length < 40)
        scenario.errors.push({ duringAction: !!scenario.actionActive, message: event.text() });
    });
    page.on('pageerror', error => scenario.errors.push({ duringAction: !!scenario.actionActive, unhandled: true, message: String(error.stack) }));
    page.on('dialog', async (dialog) => {
      scenario.dialogs.push(dialog.message());
      await dialog.accept();
    });
    await page.clock.setFixedTime(new Date('2026-12-16T03:00:00Z'));
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => typeof window.handleLogin === 'function', null, { timeout: 15000 });
    await page.fill('#emailInput', user.email);
    await page.fill('#passInput', password);
    await page.evaluate(() => window.handleLogin());
    await page.waitForFunction(() => window.__verifiedAuthContextState?.ready && window.__clubAccessBootstrapState?.ready,
      null, { timeout: 15000 });
    await page.waitForFunction(({ key, sku, balance }) => window.__store?.profiles?.[key]
        && window.__store?.inventoryStats?.[sku + '_balance'] === balance,
      { key: fixtureName, sku, balance }, { timeout: 15000 });
    await page.evaluate(() => {
      const showToast = window.showToast;
      window.__testA16Toasts = [];
      window.showToast = (...args) => { window.__testA16Toasts.push(String(args[0])); return showToast?.(...args); };
    });
    await installCounters(page, synchronizeStockWrites);
    let peer;
    if (concurrent) {
      const peerUser = await createUser(kind + '-peer');
      await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await sdk.setDoc(sdk.doc(db, 'users', peerUser.uid), {
          role: 'admin', status: 'active', clubId, branch: 'CS1', email: peerUser.email,
        });
      });
      peerContext = await browser.newContext({ viewport: { width: 410, height: 890 }, timezoneId: 'Asia/Ho_Chi_Minh', serviceWorkers: 'block' });
      await listenForFirestore(scenario, peerContext);
      peer = await peerContext.newPage();
      peer.on('dialog', async dialog => { scenario.dialogs.push(dialog.message()); await dialog.accept(); });
      peer.on('pageerror', error => scenario.errors.push({ client: 'peer', unhandled: true, message: String(error.stack) }));
      await peer.clock.setFixedTime(new Date('2026-12-16T03:00:00Z'));
      await peer.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await peer.waitForFunction(() => typeof window.handleLogin === 'function');
      await peer.fill('#emailInput', peerUser.email);
      await peer.fill('#passInput', password);
      await peer.evaluate(() => window.handleLogin());
      await peer.waitForFunction(({ key, sku, balance }) => window.__verifiedAuthContextState?.ready
        && window.__clubAccessBootstrapState?.ready && window.__store?.profiles?.[key]
        && window.__store?.inventoryStats?.[sku + '_balance'] === balance,
      { key: fixtureName, sku, balance }, { timeout: 15000 });
      await installCounters(peer, synchronizeStockWrites);
    }
    if (kind.startsWith('delete')) {
      await page.evaluate(() => {
        const filterMonth = document.getElementById('filterMonth');
        filterMonth.value = '2026-12';
        filterMonth.dispatchEvent(new Event('change', { bubbles: true }));
        window.switchTab('tx');
      });
      await page.waitForFunction((id) => window.__store?.transactions?.some((r) => r.id === id)
        || window.__store?.transactionDisplayRows?.some((r) => r.id === id)
        || window.allTransactions?.some((r) => r.id === id), receiptId);
      scenario.actionActive = true;
      if (stage === 'before') scenario.result = await page.evaluate((id) => window.deleteTx(id, ''), receiptId);
      else {
        const button = page.locator('tr[data-tx-id="' + receiptId + '"] button[onclick^="deleteTx("]');
        await button.click();
        await page.waitForFunction(() => window.__testA16Toasts.some(message => message.includes('Đã xóa!')));
        await page.waitForFunction(id => !document.querySelector('tr[data-tx-id="' + id + '"]'), receiptId);
        scenario.result = true;
      }
    } else {
      scenario.actionActive = true;
      if (kind === 'admission-concurrent') {
        await Promise.all([addStudent(page, 'First Uniform Member'), addStudent(peer, 'Second Uniform Member')]);
      } else if (kind === 'multi-concurrent') {
        await Promise.all([payMultiItem(page, 1), saleForm(peer)]);
      } else if (kind.startsWith('admission')) await addStudent(page, 'New Uniform Member');
      else if (kind.startsWith('multi')) await payMultiItem(page);
      else await saleForm(page);
    }
    scenario.actionActive = false;
    scenario.toasts = await page.evaluate(() => window.__testA16Toasts);
    scenario.sdkCalls = await page.evaluate(() => window.__testA16Counters);
    if (peer) scenario.peerSdkCalls = await peer.evaluate(() => window.__testA16Counters);
    const after = await documents(clubId);
    scenario.balance = after.stats[sku + '_balance'];
    scenario.writes = Object.fromEntries(Object.keys(before).map((key) => [key, JSON.stringify(after[key]) !== JSON.stringify(before[key])]));
    if (stage === 'before') {
      assert.deepEqual(after, before, 'Denied operation made a partial write');
      if (kind === 'delete') {
        assert.equal(scenario.result, false);
        assert(scenario.toasts.some((message) => message.includes('permission-denied')), 'Target Rules rejection missing');
      } else {
        assert.equal(scenario.stockBatchGetCalls, 1);
        assert.equal(scenario.injected429, 1);
      }
    } else if (kind.startsWith('delete')) {
      assert.equal(scenario.result, true);
      assert.equal(after.transactions[receiptId], undefined);
      assert(!after.profiles[fixtureName].paidMonths.includes(previousMonth));
      assert(after.tuitionDeleteAudits[receiptId]);
      assert.equal(Object.keys(after.tuitionClaims).length, 0);
      scenario.localRowsAbsent = await page.evaluate(id => {
        const store = window.__store || {};
        return ![...(store.transactions || []), ...(store.transactionDisplayRows || [])].some(row => row.id === id);
      }, receiptId);
      assert.equal(scenario.localRowsAbsent, true);
    } else {
      assert.equal(scenario.stockBatchGetCalls, 0);
      assert.equal(scenario.batchGetCalls, 0);
      assert.equal(scenario.sdkCalls.runTransactions, 0);
      assert.equal(scenario.sdkCalls.transactionGets, 0);
      assert.equal(scenario.sdkCalls.stockBatches.length, 1);
      if (concurrent) {
        assert.equal(scenario.peerSdkCalls.runTransactions, 0);
        assert.equal(scenario.peerSdkCalls.transactionGets, 0);
        assert.equal(scenario.peerSdkCalls.stockBatches.length, 1);
        assert.equal(after.stats[sku + '_balance'], 0);
        assert.equal(Object.keys(after.transactions).length, 1);
        assert.equal(Object.keys(after.inventory).length, Object.keys(before.inventory).length + 1);
        if (kind === 'admission-concurrent') assert.equal(Object.keys(after.profiles).length, 2);
        if (kind === 'multi-concurrent') {
          const paid = after.inventory.INVENTORY_DEBT.unpaid === false;
          assert.equal(after.profiles[fixtureName].paidMonths.includes(testMonth), paid);
          assert.equal(Object.keys(after.tuitionClaims).length, Number(paid));
        }
        scenario.completeCommits = 1;
      } else if (kind.endsWith('-insufficient')) {
        assert.deepEqual(after, before, 'Stock denial wrote part of the bundle');
        assert([...scenario.toasts, ...scenario.dialogs].some(text => text.includes('Tồn kho vừa thay đổi')));
      } else {
        assert.equal(after.stats[sku + '_balance'], balance - (kind.startsWith('multi') ? 3 : 1));
        assert.equal(Object.keys(after.transactions).length, 1);
        if (kind === 'multi') {
          assert.equal(after.inventory.INVENTORY_DEBT.unpaid, false);
          assert(after.profiles[fixtureName].paidMonths.includes(testMonth));
          assert.equal(Object.keys(after.tuitionClaims).length, 1);
        } else if (kind === 'admission') assert(after.profiles['New Uniform Member']);
      }
    }
    if (stage === 'after') {
      assert(!scenario.errors.some(error => error.unhandled || /Quota exceeded|429 \(Too Many Requests\)/.test(error.message)));
      if (kind.startsWith('delete')) {
        assert(!scenario.errors.some(error => error.duringAction && /permission-denied|PERMISSION_DENIED/i.test(error.message)));
      }
    }
    scenario.status = 'PASS';
  } catch (error) {
    scenario.failure = String(error.stack || error);
    if (page) scenario.browserState = await page.evaluate(() => ({
      ready: window.__verifiedAuthContextState?.ready,
      bootstrap: window.__clubAccessBootstrapState?.status,
      profileKeys: Object.keys(window.__store?.profiles || {}),
      inventoryStats: !!window.__store?.inventoryStats,
      toasts: window.__testA16Toasts,
    })).catch(() => null);
    process.exitCode = 1;
  } finally {
    await peerContext?.close();
    await context.close();
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
    console.log(scenario.kind, scenario.status, scenario.failure || '');
  }
}

try {
  const tests = [['delete', 3], ['admission', 1], ['multi', 5]];
  if (stage === 'after') tests.push(['delete-claims', 3], ['admission-insufficient', 0], ['multi-insufficient', 1], ['inventory-form', 1],
    ['admission-concurrent', 1], ['multi-concurrent', 1]);
  for (const [kind, balance] of tests) {
    if (!process.env.R13A16_SCENARIO || process.env.R13A16_SCENARIO === kind) await run(kind, balance);
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await env.cleanup();
}
