import { encodeFirestore } from '../core/examHistoryInventory.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

const PAGE_SIZE = 250;
const PAGES_PER_SEGMENT = 32;
const MAX_SEGMENT_DOCUMENTS = PAGE_SIZE * PAGES_PER_SEGMENT;
const encoder = new TextEncoder();
const invalid = () => Object.assign(new Error('Chứng cứ phân đoạn đối soát không còn khớp nguồn đã khóa.'), {
    code: 'exam/history-checkpoint-invalid',
});

function compareIds(left, right) {
    const a = encoder.encode(left);
    const b = encoder.encode(right);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
}

export function requireVerifiedHistorySnapshot(snapshot) {
    if (snapshot?.metadata?.fromCache === false && snapshot.metadata.hasPendingWrites === false) return snapshot;
    throw Object.assign(new Error('Dữ liệu lịch sử chưa được máy chủ xác nhận.'), { code: 'exam/server-unverified' });
}

export async function historyDigest(value) {
    const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function sameHistorySegment(a, b) {
    return Boolean(a && b && a.position === b.position && a.prior === b.prior && a.last === b.last
        && a.count === b.count && a.total === b.total && a.digest === b.digest && a.terminal === b.terminal);
}

function checkSegment(segment, previous) {
    const position = (previous?.position ?? -1) + 1;
    const prior = previous?.last ?? '';
    if (!segment || previous?.terminal || segment.position !== position || segment.prior !== prior
        || typeof segment.last !== 'string' || !Number.isInteger(segment.count) || segment.count < 0
        || segment.count > MAX_SEGMENT_DOCUMENTS || segment.total !== (previous?.total ?? 0) + segment.count
        || typeof segment.terminal !== 'boolean' || (!segment.terminal && segment.count !== MAX_SEGMENT_DOCUMENTS)
        || (segment.count ? compareIds(segment.last, prior) <= 0 : segment.last !== prior)
        || !/^[a-f0-9]{64}$/.test(segment.digest)) throw invalid();
}

async function readRange({ sdk, ref, prior, through, bounded, visible, guard, onPage }) {
    let cursor = prior;
    let pages = 0;
    const rows = [];
    let end = false;
    async function page(limit, lookahead = false) {
        guard();
        const page = requireVerifiedHistorySnapshot(await sdk.getDocsFromServer(sdk.query(ref, sdk.orderBy(sdk.documentId()),
            ...(cursor ? [sdk.startAfter(cursor)] : []), ...(through ? [sdk.endAt(through)] : []), sdk.limit(limit))));
        if (page.docs.length !== page.size || page.size > limit) throw invalid();
        for (const row of page.docs) {
            if (compareIds(row.id, cursor) <= 0 || (through && compareIds(row.id, through) > 0)) throw invalid();
            cursor = row.id;
            if (!lookahead) rows.push(row);
        }
        pages++;
        await onPage({ collection: ref.path, returned: page.size, lookahead });
        guard();
        return page;
    }
    while (!bounded || pages < PAGES_PER_SEGMENT) {
        const scanned = await page(PAGE_SIZE);
        if (scanned.size < PAGE_SIZE || (through && cursor === through)) {
            end = true;
            break;
        }
    }
    if (!end) end = (await page(1, true)).empty;
    return { rows, evidenceRows: rows.filter(visible), end };
}

async function segmentProof(sdk, ref, previous, range, evidence) {
    const prior = previous?.last ?? '';
    const count = range.evidenceRows.length;
    const last = range.evidenceRows.at(-1)?.id ?? prior;
    return {
        position: (previous?.position ?? -1) + 1, prior, last, count, total: (previous?.total ?? 0) + count,
        terminal: range.end,
        digest: await historyDigest([ref.path, previous?.digest ?? '', prior, last, range.end,
            range.evidenceRows.map(row => [row.id, encodeFirestore(evidence(row), sdk)])]),
    };
}

/** New queries resume at the last committed ID. A resumed run replays sealed ranges to rebuild
 * the in-memory ledger and binds each replay to its immutable recorded digest. */
export async function captureExamHistorySegments({ db, sdk, ref, source, guard, verifyLease, onPage, onCheckpoint,
    evidence = row => row.data(), visible = () => true }) {
    const headRef = sdk.doc(source, 'progress', 'head');
    const segmentRef = position => sdk.doc(source, 'segments', String(position));
    const headSnap = requireVerifiedHistorySnapshot(await sdk.getDocFromServer(headRef));
    const starting = headSnap.data();
    if (starting && (!Number.isSafeInteger(starting.position) || starting.position < 0)) throw invalid();
    const stats = { pointReads: 1, writes: 0, transactions: 0, newSegments: 0, replayedSegments: 0 };
    const recentRows = [];
    let head = starting;
    while (!head?.terminal) {
        const range = await readRange({ sdk, ref, prior: head?.last ?? '', bounded: true, visible, guard, onPage });
        const next = await segmentProof(sdk, ref, head, range, evidence);
        checkSegment(next, head);
        const prior = head;
        await sdk.runTransaction(db, async tx => {
            guard();
            stats.transactions++;
            await verifyLease(tx);
            const current = requireVerifiedHistorySnapshot(await tx.get(headRef)).data();
            const record = requireVerifiedHistorySnapshot(await tx.get(segmentRef(next.position)));
            stats.pointReads += 3;
            if ((prior ? !sameHistorySegment(current, prior) : current) || record.exists()) throw invalid();
            tx.set(segmentRef(next.position), next);
            tx.set(headRef, next);
        });
        stats.writes += 2;
        stats.newSegments++;
        recentRows.push(...range.rows);
        head = next;
        await onCheckpoint({ source: ref.path, ...next, replay: false });
    }

    const earlierRows = [];
    let previous;
    if (starting) {
        for (let pos = 0; pos <= starting.position; pos++) {
            guard();
            const entry = requireVerifiedHistorySnapshot(await sdk.getDocFromServer(segmentRef(pos))).data();
            stats.pointReads++;
            checkSegment(entry, previous);
            const range = await readRange({ sdk, ref, prior: entry.prior, through: entry.terminal ? '' : entry.last,
                bounded: false, visible, guard, onPage });
            // A sealed nonterminal range ends at its own cursor. The next segment proves the continuation.
            const replayed = await segmentProof(sdk, ref, previous, { ...range, end: entry.terminal }, evidence);
            if (!sameHistorySegment(entry, replayed) || (pos === starting.position && !sameHistorySegment(entry, starting))) throw invalid();
            earlierRows.push(...range.rows);
            previous = entry;
            stats.replayedSegments++;
            await onCheckpoint({ source: ref.path, ...entry, replay: true });
        }
    }
    return { rows: earlierRows.concat(recentRows), head, headRef, stats };
}
