import assert from 'node:assert/strict';
import { createExamParticipantResolver } from '../../js/core/examParticipantIdentity.js';
import { buildInventoryBody, transactionInventoryFields } from '../../js/core/examHistoryInventory.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { captureLegacyProfile, legacyScopeLookup, scopedLegacyReview } from '../../js/core/examLegacyScope.js';

const quarter = '2026-Q4';
const cash = 250000;
const q = { displayName: 'Võ sinh cùng tên', memberId: 'q-code', status: 'active' };
const p = { ...q, memberId: 'p-code', profileId: 'p-old', branch: 'CS1', belt: 'Đai vàng' };
const profiles = { p, q };
const shared = { p: { ...p, memberId: 'shared' }, q: { ...q, memberId: 'shared' } };
const base = { type: 'Lệ phí thi', amount: cash, examAmount: cash, examPeriod: quarter, examTitle: 'Thi Quý 4/2026' };
const cases = [];

function check(name, fields, { corpus = profiles, owner = null, status = 'AMBIGUOUS_PARTICIPANT', candidates, warnings = [] } = {}) {
    const snap = (id, data) => ({ id, data: () => data });
    const source = Object.entries(corpus).map(([id, data]) => captureLegacyProfile(snap(id, data)));
    const receipt = { ...base, ...fields, id: 'payload-id' };
    const physical = 'actual-document-id';
    const resolution = createExamParticipantResolver(source)(receipt, receipt.components);
    assert.equal(resolution.status, owner ? 'RESOLVED' : status, name);
    assert.equal(resolution.canonicalProfileId, owner, name);
    if (candidates) assert.deepEqual(resolution.candidates, candidates, name);
    assert.deepEqual(resolution.warnings, warnings, name);

    const inventory = buildInventoryBody({ clubId: 'demo-club' }, source,
        [{ docId: physical, fields: transactionInventoryFields(snap(physical, receipt), true) }], { scopeLegacy: true });
    const [row] = inventory.rows;
    assert.equal(row.docId, physical, name);
    assert.equal(row.status, resolution.status, name);
    assert.equal(row.profileDocId ?? null, owner, name);
    assert.equal(row.examAmount, cash, name);

    const ledger = buildExamQuarterLedger(quarter, [{ ...receipt, id: physical }], { profiles: corpus });
    assert.equal(ledger.receipts[0].id, physical, name);
    assert.equal(ledger.receipts[0].profileId || null, owner, name);
    assert.equal(ledger.revenue, cash, name);
    assert.equal(ledger.count, owner ? 1 : 0, name);
    const review = scopedLegacyReview(inventory, new Map([[physical, receipt]]), source, quarter);
    const scope = legacyScopeLookup(source)(receipt, row);
    if (owner) {
        assert.equal(ledger.byProfile[owner].amount, cash, name);
        assert.deepEqual(review.paid.get(owner), [{ receiptId: physical, amount: cash }], name);
        assert.deepEqual(scope.candidates, [owner], name);
    } else {
        assert.equal(review.paid.size, 0, name);
        assert.equal(ledger.issues[0].reason, 'PARTICIPANT_RECONCILIATION_REQUIRED', name);
    }
    cases.push({ name, status: 'PASS', expectedProfileId: owner, identityStatus: resolution.status, scopeCandidates: scope.candidates });
}

check('I01 Exact existing profile document ID', { profileId: 'p' }, { owner: 'p' });
check('I02 Existing document ID and retired alias', { profileId: 'p', memberId: 'retired' }, { owner: 'p', warnings: ['RETIRED_ALIAS'] });
check('I03 Existing document ID disambiguates shared member ID', { profileId: 'p', memberId: 'shared' },
    { corpus: shared, owner: 'p', warnings: ['SHARED_ALIAS'] });
check('I04 Existing document ID plus conflicting verified alias', { profileId: 'p', memberId: 'q-code' }, { candidates: ['p', 'q'] });
check('I05 Unique observed member alias', { memberId: 'p-code' }, { owner: 'p' });
check('I06 Shared alias without document ID', { memberId: 'shared' }, { corpus: shared, candidates: ['p', 'q'] });
check('I07 Name alone does not assign ownership', { studentName: 'Một Tên Khác' }, { candidates: [] });
check('I08 Shared display name does not assign ownership', { studentName: p.displayName }, { candidates: [] });
check('I09 A renamed profile keeps its payments', { profileId: 'p', studentName: 'Tên cũ' }, { owner: 'p' });
check('I10 A replaced member code does not lose a document-linked payment', { profileId: 'p', memberId: 'p-replaced' },
    { owner: 'p', warnings: ['RETIRED_ALIAS'] });
const component = { kind: 'exam', type: 'Lệ phí thi', profileId: 'p', amount: cash };
check('I11 Component carries document identity', { type: 'Thu gộp', components: [component] }, { owner: 'p' });
check('I12 Contradictory top-level and component identity', { type: 'Thu gộp', profileId: 'q', components: [component] }, { candidates: ['p', 'q'] });
check('I13 Orphan payment stays part of actual revenue', { profileId: 'removed-profile' }, { status: 'ORPHAN_PROFILE', candidates: [] });
check('I14 Quit profile retains its verified historical payment', { profileId: 'p' },
    { corpus: { ...profiles, p: { ...p, status: 'quit' } }, owner: 'p' });
check('I15 A belt change does not change the participant', { profileId: 'p', currentBeltAtPayment: 'Đai trắng' }, { owner: 'p' });
check('I16 A branch change does not change the participant', { profileId: 'p', branch: 'CS2' }, { owner: 'p' });
check('I17 Physical receipt ID wins over payload ID', { profileId: 'p' }, { owner: 'p' });
check('I18 A different tenant resolves its own alias only', { memberId: 'p-code' }, { corpus: { different: { ...q, memberId: 'p-code' } }, owner: 'different' });
check('I19 Duplicated profile alias without document ID stays unresolved', { profileId: 'p-old' },
    { corpus: { ...profiles, q: { ...q, profileId: 'p-old' } }, candidates: ['p', 'q'] });
check('I20 Invalid identifying field cannot be normalized into ownership', { profileId: 'p', memberId: ' p-code ' },
    { status: 'UNSUPPORTED_IDENTITY', candidates: ['p'] });

const historical = { ...base, id: 'sealed-receipt', profileId: 'archived-profile' };
const beforeSeal = buildExamQuarterLedger(quarter, [historical], { profiles, verifiedSeal: true });
assert.equal(beforeSeal.revenue, cash);
assert.equal(beforeSeal.count, 0);
const archived = buildExamQuarterLedger(quarter, [historical], { profiles, verifiedSeal: true, sealedHistorical: true });
assert.equal(archived.byProfile['archived-profile'].id, 'sealed-receipt');
assert.equal(archived.revenue, cash);
assert.equal(buildExamQuarterLedger(quarter, [{ ...historical, profileId: undefined, memberId: 'archived-code' }],
    { profiles, verifiedSeal: true, sealedHistorical: true }).count, 0);
cases.push({ name: 'I21 Authenticated read-only history retains a physical participant ID without assigning aliases', status: 'PASS' });

console.log(JSON.stringify({ status: 'PASS', cases }));
