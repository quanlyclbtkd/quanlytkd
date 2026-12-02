import assert from 'node:assert/strict';

const widths = [320, 390, 430];
const routes = ['static', 'fallback'];

export function requireBrowserEvidence(data, historical = false) {
    assert(data && Array.isArray(data.viewports), 'REQUIRED_ACCESSIBILITY_EXECUTION_MISSING');
    assert.equal(data.status, historical ? 'RED_REPRODUCED' : 'PASS', 'ACCESSIBILITY_FIXTURE_STATUS');
    assert.equal(data.viewports.length, 6, 'REQUIRED_ACCESSIBILITY_EXECUTION_INCOMPLETE');
    for (const width of widths) {
        for (const route of routes) {
            const found = data.viewports.filter(row => row.width === width && row.route === route);
            assert.equal(found.length, 1, 'REQUIRED_ACCESSIBILITY_EXECUTION_INCOMPLETE');
            const row = found[0];
            assert.equal(row.playwrightAccessibleNameAsserted, true, 'ACTUAL_ACCESSIBLE_NAME_ASSERTION_MISSING');
            const observed = row.axTreeNode?.name?.value ?? '';
            assert.equal(row.actualAccessibleName, observed, 'ACCESSIBILITY_ENGINE_NAME_MISMATCH');
            assert.equal(row.association.count, historical ? 0 : 1, 'NATIVE_LABEL_ASSOCIATION');
            assert.equal(row.fallbackExecuted, route === 'fallback', 'ACTUAL_FALLBACK_EXECUTION_MISSING');
            assert(row.ariaSnapshot?.startsWith('- combobox'), 'ACTUAL_ACCESSIBILITY_TREE_MISSING');
            assert(row.layout?.overlaps.length === 0 && row.layout.controls.length === 3 &&
                row.layout.controls.every(item => item.count === 1 && item.visible) && row.tabFocus, 'MOBILE_FILTER_LAYOUT');
            if (historical) assert.equal(observed, '', 'HISTORICAL_RED_NOT_REPRODUCED');
            else assert(/Bộ lọc nợ/i.test(observed) && row.labelActivationFocus, 'FILTER_ACCESSIBLE_NAME_AND_FOCUS');
        }
    }
    assert.deepEqual(data.noOpCases.map(item => [item.path, item.status]), [
        ['no-debt-container', 'PASS'], ['no-table-wrapper', 'PASS'],
    ], 'REQUIRED_FALLBACK_EXIT_EXECUTION_MISSING');
    return data.viewports;
}
