import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {measureTree} from './startup-metric.mjs';
import {hasAdjudicatedAuthority} from './exact-lineage.mjs';

const referenceSHA256='afddbd83e94c57e8a9dc8a0f9f4e8e28947d5c18fd1eaec86929380872db0c62';
export function adjudicatedStartupMetric(root) {
    if (!hasAdjudicatedAuthority(root)) return null;
    const bytes=fs.readFileSync(new URL('./historical-startup-reference.json',import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),referenceSHA256,'Historical startup AST authority drift');
    const historical=JSON.parse(bytes);
    assert.equal(historical.legacyRegexCeiling,534);
    const current=measureTree(root);
    return {historical,current:{
        regexMatches:current.legacyRegexCount,
        directWindowAssignments:current.compatibilityMetric.directWindowAssignments,
        duplicateWindowOwners:current.compatibilityMetric.duplicateAcrossAppAndModules.length,
    }};
}
