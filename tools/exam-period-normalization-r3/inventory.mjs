import { createHash } from 'node:crypto';
import { buildInventoryBody, encodeFirestore, transactionInventoryFields } from '../../js/core/examHistoryInventory.js';

export { captureProfile, encodeFirestore } from '../../js/core/examHistoryInventory.js';

export const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function fingerprint(data, sdk) {
    return hash(encodeFirestore(data, sdk));
}

export function captureTransaction(snap, sdk, strictHistory = false) {
    const data = snap.data();
    return {
        docId: snap.id, fields: transactionInventoryFields(snap, strictHistory),
        fullDigest: fingerprint(data, sdk),
        invariantDigest: fingerprint(Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'examPeriod')), sdk),
    };
}

export function buildInventory(scope, profiles, transactions) {
    const body = buildInventoryBody(scope, profiles, transactions);
    return { ...body, digest: hash(body) };
}
