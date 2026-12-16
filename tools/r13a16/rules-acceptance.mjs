import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { InventoryService } from '../../js/services/inventory.service.js';
import { FinanceService } from '../../js/services/finance.service.js';
import { accountingComponents, encodeFinancialDocument, getFinancialComponentAmountForMonth } from '../../js/core/examFinancialDocument.js';

const mode = process.argv[2];
assert(['tuition', 'inventory'].includes(mode));
const measureWorstCase = process.argv[3] === '--measure-inventory-access';
if (measureWorstCase) assert.equal(mode, 'inventory');
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
assert.match(projectId || '', /^demo-/);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
const env = await initializeTestEnvironment({
  projectId,
  firestore: { host: '127.0.0.1', port: 8180, rules: fs.readFileSync('firestore.rules', 'utf8') },
});

const clubId = 'R13A16_RULES_CLUB';
const month = '2026-11';
const date = '2026-12-16';
const profileId = 'SyntheticStudent';
const receiptId = 'SyntheticReceipt';
const sku = 'Võ phục|||170';
const sku2 = 'Áo thun|||M';
const base = ['clubs', clubId];
const cases = [];
let caseCount = 0;
const ref = (db, ...parts) => sdk.doc(db, ...base, ...parts);
const ledgerRef = db => ref(db, 'settings', 'inventory_stats');
const itemRef = (db, id) => ref(db, 'inventory', id);
const profileRef = db => ref(db, 'profiles', profileId);
const receiptRef = db => ref(db, 'transactions', receiptId);
const claimRef = (db, key) => ref(db, 'tuitionClaims', profileId + '__' + key);
const ledgerData = (key, balance) => ({ [key + '_in']: 20, [key + '_out']: 20 - balance, [key + '_balance']: balance });
const inventoryRow = (qty = 1, type = 'Xuất bán', category = 'Võ phục', size = '170') =>
  ({ type, category, size, qty, date, amount: 100000 });
const txData = options => ({
  type: 'Học phí', amount: 400000, branch: 'CS1', studentName: profileId, profileId, ...options,
});
const stamp = { status: 'VERIFIED_NON_EXAM', receiptId, revision: 'synthetic-revision', sourceDigest: 'a'.repeat(64) };

await env.clearFirestore();

async function owner(callback) {
  let result;
  await env.withSecurityRulesDisabled(async context => { result = await callback(context.firestore()); });
  return result;
}
async function run(name, callback) {
  if (measureWorstCase && !name.startsWith('I16 ')) return;
  caseCount++;
  try {
    const details = await callback();
    cases.push({ name, result: 'PASS', details });
    console.log('PASS', name);
  } catch (error) {
    cases.push({ name, result: 'FAIL', message: String(error.stack || error), code: error.code });
    console.error('FAIL', name, error);
    process.exitCode = 1;
  }
}
async function seed(seedData) {
  await env.clearFirestore();
  await owner(async (db) => {
    const batch = sdk.writeBatch(db);
    batch.set(sdk.doc(db, ...base), { accountStatus: 'active', expiryDate: '2099-12-31' });
    batch.set(sdk.doc(db, 'users', 'admin-a'), { role: 'admin', clubId, status: 'active' });
    batch.set(sdk.doc(db, 'users', 'admin-b'), { role: 'admin', clubId, status: 'active' });
    batch.set(sdk.doc(db, 'users', 'coach-a'), { role: 'coach', clubId, status: 'active' });
    batch.set(sdk.doc(db, 'users', 'outside-admin'), { role: 'admin', clubId: 'OUTSIDE', status: 'active' });
    batch.set(ref(db, 'settings', 'main_config'), { branchCount: 1 });
    seedData(batch, db);
    await batch.commit();
  });
}
function principal(uid = 'admin-a', role = 'admin') {
  const db = env.authenticatedContext(uid).firestore();
  globalThis.window = {
    userRole: role,
    currentClubId: clubId,
    __store: {
      db, clubId, currentUser: { uid },
      invRef: sdk.collection(db, ...base, 'inventory'),
      colRef: sdk.collection(db, ...base, 'transactions'),
    },
    __verifiedAuthContextState: { ready: true, uid, role, clubId, generation: 1 },
    _fb_init: sdk,
  };
  return db;
}
async function persisted() {
  return owner(async db => {
    const snapshot = {};
    for (const collection of ['profiles', 'transactions', 'tuitionClaims', 'tuitionDeleteAudits', 'inventory']) {
      const entries = await sdk.getDocs(sdk.collection(db, ...base, collection));
      snapshot[collection] = Object.fromEntries(entries.docs.map(doc => [doc.id, doc.data()]));
    }
    snapshot.stats = (await sdk.getDoc(ledgerRef(db))).data();
    return snapshot;
  });
}
function isDenied(error) {
  for (let found = error; found; found = found.cause) {
    if (found.code === 'permission-denied') return true;
  }
  return false;
}
async function denyWithoutWrites(action) {
  const before = await persisted();
  await assert.rejects(action, isDenied);
  assert.deepEqual(await persisted(), before);
}
function income(data, key) {
  return Object.entries(data.transactions).reduce((sum, [id, receipt]) => sum
    + accountingComponents({ id, ...receipt }).reduce((total, part) => total + getFinancialComponentAmountForMonth(part, key), 0), 0);
}

async function tuitionCase(test) {
  const months = test.months || [month];
  const claimSchema = test.claims ? 'tuition-claim-v1' : '';
  const receipt = test.receipt || txData({ date, txMonth: month, packageMonths: months, financialClassificationR14: stamp });
  const rawMonths = test.rawMonths || receipt.packageMonths || [receipt.paymentMonth || receipt.txMonth || receipt.month || months[0]];
  const profile = { status: 'active', branch: 'CS1', ...(test.rawProfile ?? { paidUntil: months.at(-1), paidMonths: months }) };
  await seed((batch, db) => {
    batch.set(profileRef(db), profile);
    batch.set(receiptRef(db), claimSchema ? { ...receipt, tuitionClaimSchema: claimSchema } : receipt);
    if (test.duplicate) batch.set(ref(db, 'transactions', 'RemainingReceipt'), txData({ packageMonths: months, date, txMonth: month }));
    if (test.claims) for (const key of months) {
      batch.set(claimRef(db, key), { receiptId, profileDocId: profileId, profileId, month: key, schema: claimSchema });
    }
  });
  const db = principal(test.uid, test.role);
  if (test.generic) return denyWithoutWrites(() => sdk.deleteDoc(receiptRef(db)));
  const kept = test.duplicate ? months : [];
  const action = () => FinanceService.deleteTuitionReceiptAtomic({
    txId: receiptId, studentName: profileId, profileId,
    expectedReceiptMonths: months, expectedReceiptMonthsRaw: rawMonths,
    monthsToRemove: test.duplicate ? [] : months, claimSchema,
    expectedPaidUntil: typeof profile.paidUntil === 'string' ? profile.paidUntil : '',
    expectedPaidUntilPresent: Object.hasOwn(profile, 'paidUntil'), expectedPaidUntilRaw: profile.paidUntil ?? null,
    expectedPaidMonths: months, expectedPaidMonthsPresent: Object.hasOwn(profile, 'paidMonths'),
    expectedPaidMonthsRaw: test.stale ? ['2026-10'] : profile.paidMonths ?? null,
    nextPaidUntil: kept.at(-1) || '', nextPaidMonths: kept,
  });
  if (test.denied) return denyWithoutWrites(action);
  const before = await persisted();
  assert.equal((await action()).primaryCommitted, true);
  const after = await persisted();
  assert.equal(after.transactions[receiptId], undefined);
  assert.deepEqual(after.profiles[profileId].paidMonths, kept);
  assert.equal(after.profiles[profileId].paidUntil, kept.at(-1) || '');
  assert(after.profiles[profileId].tuitionMutationRevision);
  assert.deepEqual(after.tuitionDeleteAudits[receiptId].receiptMonths, months);
  assert.equal(Object.keys(after.tuitionClaims).length, 0);
  if (test.accounting) {
    assert.equal(income(after, '2026-11') - income(before, '2026-11'), -400000);
    assert.equal(income(after, '2026-12') - income(before, '2026-12'), 0);
  }
  return { deleted: true, removedClaimCount: Object.keys(before.tuitionClaims).length, debtMonthsRestored: months.filter(key => !kept.includes(key)) };
}

async function stockFixture(balance, rows = {}, ledger = {}) {
  return seed((batch, db) => {
    batch.set(ledgerRef(db), { ...ledgerData(sku, balance), ...ledger });
    batch.set(profileRef(db), { status: 'active', branch: 'CS1', paidMonths: [], paidUntil: '' });
    for (const [id, row] of Object.entries(rows)) batch.set(itemRef(db, id), row);
  });
}
function stockBatch(db, id, row, { omitLedger = false, fields = {}, omitted = [], operation = 'create' } = {}) {
  const batch = sdk.writeBatch(db);
  const key = row.category + '|||' + row.size;
  const isIn = row.type === 'Nhập kho';
  const dir = operation === 'delete' ? -1 : 1;
  const patch = {
    inventoryHistoryRevision: sdk.doc(sdk.collection(db, ...base, 'inventory')).id,
    stockMutationItemId: id,
    [key + '_balance']: sdk.increment((isIn ? 1 : -1) * dir * row.qty),
    [key + (isIn ? '_in' : '_out')]: sdk.increment(dir * row.qty),
    ...fields,
  };
  for (const name of omitted) delete patch[name];
  if (operation === 'delete') batch.delete(itemRef(db, id));
  else batch.set(itemRef(db, id), row);
  if (!omitLedger) batch.set(ledgerRef(db), patch, { merge: true });
  return batch;
}
async function assertBalance(balance, count) {
  const state = await persisted();
  assert.equal(state.stats[sku + '_balance'], balance);
  assert.equal(Object.keys(state.inventory).length, count);
  return state.stats;
}

try {
  if (mode === 'tuition') {
    const months12 = Array.from({ length: 12 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0'));
    const matrix = [
      ['T01 typed tuition receipt', { receipt: encodeFinancialDocument(txData({ date, txMonth: month, packageMonths: [month] })) }],
      ['T02 legacy month', { receipt: txData({ month }) }],
      ['T03 legacy paymentMonth', { receipt: txData({ paymentMonth: month }) }],
      ['T04 legacy txMonth', { receipt: txData({ txMonth: month }) }],
      ['T05 classified non-exam tuition', {}],
      ['T06 classified with claims v1', { claims: true }],
      ['T07 classified legacy month with no claims', { receipt: txData({ financialClassificationR14: stamp, month }) }],
      ['T08 backdated receipt reduces November revenue only', { accounting: true,
        receipt: txData({ date, txMonth: month, recordedMonth: '2026-12', accountingMonth: month,
          packageMonths: [month], financialClassificationR14: stamp }) }],
      ['T09 raw legacy paidMonths', { rawProfile: { paidUntil: '2026-11-30', paidMonths: '2026-11' } }],
      ['T10 paidUntil and paidMonths absent', { rawProfile: {} }],
      ['T11 duplicate valid receipt covers the same month', { duplicate: true }],
      ['T12 twelve months with claims', { months: months12, claims: true }],
      ['T13 stale profile CAS denied', { stale: true, denied: true }],
      ['T14 Coach denied', { uid: 'coach-a', role: 'coach', denied: true }],
      ['T15 cross-club admin denied', { uid: 'outside-admin', denied: true }],
      ['T16 classified tuition requires a reversal companion', { generic: true }],
      ['T17 ordinary tuition proper atomic reversal', { receipt: txData({ date, packageMonths: [month] }), claims: true }],
      ['T18 exam authority remains protected', { denied: true,
        receipt: txData({ date, packageMonths: [month], examAmount: 250000, examPeriod: '2026-Q4', examWriteRevision: 'direct-payment-v1' }) }],
      ['T19 mixed receipt denied by tuition classifier', { denied: true,
        receipt: txData({ date, packageMonths: [month], relatedInvId: 'HistoricalInventory', financialClassificationR14: stamp }) }],
      ['T20 classified mixed components remain protected', { generic: true,
        receipt: txData({ date, packageMonths: [month], financialClassificationR14: stamp,
          components: [{ kind: 'tuition', amount: 200000 }, { kind: 'inventory', amount: 200000 }] }) }],
      ['T21 classified legacy tuition component can reverse', {
        receipt: txData({ type: 'Thu gộp', date, financialClassificationR14: stamp,
          components: [{ kind: 'tuition', amount: 400000, month }] }) }],
      ['T22 legacy tuition component requires atomic reversal even with a generic label', { generic: true,
        receipt: txData({ type: 'Khoản thu', date, financialClassificationR14: stamp,
          paymentComponents: [{ kind: 'tuition', amount: 400000, month }] }) }],
    ];
    for (const [name, test] of matrix) await run(name, () => tuitionCase(test));
  } else {
    await run('I01 inbound creates ledger when missing', async () => {
      await stockFixture(0);
      await owner(db => sdk.deleteDoc(ledgerRef(db)));
      const db = principal();
      await stockBatch(db, 'first-in', inventoryRow(5, 'Nhập kho')).commit();
      const stats = await assertBalance(5, 1);
      assert.equal(stats[sku + '_in'], 5);
    });
    await run('I02 outbound verifies counter and balance', async () => {
      await stockFixture(5);
      principal();
      await InventoryService.addItem(inventoryRow(3));
      const stats = await assertBalance(2, 1);
      assert.equal(stats[sku + '_out'], 18);
    });
    const wrong = [
      ['I03 row with no companion', { omitLedger: true }],
      ['I04 balance not decremented', { fields: { [sku + '_balance']: sdk.increment(0) } }],
      ['I05 wrong outbound counter', { omitted: [sku + '_out'] }],
      ['I06 wrong inbound counter', { fields: { [sku + '_in']: sdk.increment(1) } }],
      ['I07 unrelated SKU changed', { fields: { [sku2 + '_balance']: sdk.increment(1) } }],
      ['I08 companion refers to another inventory row', { fields: { stockMutationItemId: 'other-row' } }],
    ];
    for (const [name, options] of wrong) await run(name, async () => {
      await stockFixture(5);
      const db = principal();
      await denyWithoutWrites(() => stockBatch(db, 'sale', inventoryRow(), options).commit());
    });
    await run('I09 companion cannot update stock without actual inventory movement', async () => {
      await stockFixture(5, { existing: inventoryRow() });
      const db = principal();
      await denyWithoutWrites(() => sdk.setDoc(ledgerRef(db), {
        stockMutationItemId: 'existing', inventoryHistoryRevision: 'RevisionUpdated12345678',
        [sku + '_balance']: sdk.increment(3),
      }, { merge: true }));
    });
    await run('I10 oversale and unpaid oversale denied atomically', async () => {
      await stockFixture(1);
      const db = principal();
      await denyWithoutWrites(() => stockBatch(db, 'sale', inventoryRow(2)).commit());
      await denyWithoutWrites(() => stockBatch(db, 'unpaid', { ...inventoryRow(2), unpaid: true }).commit());
    });
    await run('I11 independent admins compete for the last item', async () => {
      await stockFixture(1);
      const db1 = principal('admin-a');
      const db2 = principal('admin-b');
      const results = await Promise.allSettled([
        stockBatch(db1, 'sale-a', inventoryRow()).commit(), stockBatch(db2, 'sale-b', inventoryRow()).commit(),
      ]);
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      assert(isDenied(results.find(result => result.status === 'rejected').reason));
      await assertBalance(0, 1);
      return { committed: 1, denied: 1, negativeBalances: 0 };
    });
    for (const [name, uid, role] of [['I12 cross-club admin denied', 'outside-admin', 'admin'], ['I13 coach denied', 'coach-a', 'coach']]) {
      await run(name, async () => {
        await stockFixture(5);
        const db = principal(uid, role);
        await denyWithoutWrites(() => stockBatch(db, 'restricted', inventoryRow()).commit());
      });
    }
    await run('I14 same SKU edit, SKU move and deletion apply exact reversals', async () => {
      const previous = inventoryRow(1);
      await stockFixture(3, { original: previous }, ledgerData(sku2, 7));
      principal();
      const qtyEdit = await InventoryService.updateItem('original', { qty: 2 }, { previous });
      await assertBalance(2, 1);
      const moved = await InventoryService.updateItem('original', { category: 'Áo thun', size: 'M' }, { previous: qtyEdit });
      const afterMove = await assertBalance(4, 1);
      assert.equal(afterMove[sku2 + '_balance'], 5);
      assert.equal(afterMove[sku + '_out'], 16);
      assert.equal(afterMove[sku2 + '_out'], 15);
      await InventoryService.deleteItem('original', { previous: moved });
      const afterDelete = await assertBalance(4, 0);
      assert.equal(afterDelete[sku2 + '_balance'], 7);
      assert.equal((await InventoryService.deleteItem('original', { previous: moved })).deleted, false);
    });
    await run('I15 historical negative balance may recover through inbound only', async () => {
      await stockFixture(-2);
      principal();
      await denyWithoutWrites(() => InventoryService.addItem(inventoryRow()));
      await InventoryService.addItem(inventoryRow(1, 'Nhập kho'));
      await assertBalance(-1, 1);
    });
    await run('I16 twelve claims, profile, bundle, inventory and stats atomic write', async () => {
      const debt = { ...inventoryRow(), unpaid: true };
      await stockFixture(5, { debt });
      const db = principal();
      const targetMonths = Array.from({ length: 12 }, (_, i) => '2027-' + String(i + 1).padStart(2, '0'));
      const item = InventoryService.prepareAddItemMutation(inventoryRow(3));
      const batch = InventoryService.createStockMutationBatch({ mutations: [{ item: item.payload, direction: 1 }] });
      batch.update(profileRef(db), { paidUntil: targetMonths.at(-1), paidMonths: sdk.arrayUnion(...targetMonths) });
      batch.update(itemRef(db, 'debt'), InventoryService.prepareMarkPaidPatch({ txId: receiptId, paidDate: date }));
      batch.set(item.itemRef, item.payload);
      batch.set(item.statsRef, item.summaryPatch, { merge: true });
      FinanceService.stageTuitionClaims(batch, receiptRef(db), { studentName: profileId, targetMonths, branch: 'CS1' }, 4800000);
      batch.set(receiptRef(db), encodeFinancialDocument({
        ...txData({ date, txMonth: targetMonths[0], packageMonths: targetMonths }),
        type: 'Thu gộp', amount: 4900000,
        components: [
          { kind: 'tuition', type: 'Học phí', amount: 4800000, packageMonths: targetMonths },
          { kind: 'inventory', type: 'Thu Võ phục', amount: 100000, category: 'Võ phục', size: '170', qty: 3, relatedInvId: item.itemRef.id },
        ],
      }));
      await batch.commit();
      const after = await persisted();
      assert.equal(after.stats[sku + '_balance'], 2);
      assert.equal(Object.keys(after.tuitionClaims).length, 12);
      assert.equal(after.inventory.debt.unpaid, false);
      assert(after.transactions[receiptId]);
      assert.deepEqual(after.profiles[profileId].paidMonths, targetMonths);
      return { claims: 12, operations: 17, balance: 2 };
    });
    await run('I17 stock-changing update requires a companion', async () => {
      await stockFixture(5, { original: inventoryRow() });
      const db = principal();
      await denyWithoutWrites(() => sdk.updateDoc(itemRef(db, 'original'), { qty: 2 }));
    });
    await run('I18 delete requires an exact companion', async () => {
      await stockFixture(5, { original: inventoryRow() });
      const db = principal();
      await denyWithoutWrites(() => sdk.deleteDoc(itemRef(db, 'original')));
      await denyWithoutWrites(() => stockBatch(db, 'original', inventoryRow(), {
        operation: 'delete', fields: { [sku + '_out']: sdk.increment(0) },
      }).commit());
    });
  }
  if (measureWorstCase) {
    assert.equal(caseCount, 1);
    const directory = process.env.R13A16_OUTPUT;
    assert(directory, 'Rule access measurement requires an evidence directory');
    const coverage = await fetch('http://127.0.0.1:8180/emulator/v1/projects/' + projectId + ':ruleCoverage');
    assert.equal(coverage.ok, true);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(directory + '/inventory-12-claim-rule-coverage.json', await coverage.text());
  }
} finally {
  await env.cleanup();
  const report = { mode, projectId, caseCount, passed: cases.filter(result => result.result === 'PASS').length, cases };
  const directory = process.env.R13A16_OUTPUT;
  if (directory) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(directory + '/' + mode + '-rules.json', JSON.stringify(report, null, 2) + '\n');
  }
  console.log('R13-A16 RULES', mode, report.passed + '/' + caseCount);
}
