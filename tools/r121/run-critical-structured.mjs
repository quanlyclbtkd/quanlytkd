import fs from 'node:fs';
import path from 'node:path';
import {runStructured} from './structured-test-result.mjs';
const cwd=process.cwd();
const logDir=path.resolve('evidence/R121/STRUCTURED_TESTS');
fs.mkdirSync(logDir,{recursive:true});
const tests=[
 ['syntax','tools/check-syntax.mjs'],
 ['root_public_parity','tools/check-root-public-parity.mjs'],
 ['auth_context_single_writer','tools/check-auth-context-single-writer.mjs'],
 ['club_bootstrap_single_read','tools/check-club-bootstrap-single-read-authority.mjs'],
 ['club_listener_bootstrap','tools/check-club-listener-bootstrap-readiness.mjs'],
 ['startup_read_budget','tools/check-startup-read-budget-freeze.mjs'],
 ['mobile_startup_performance','tools/check-mobile-startup-performance.mjs'],
 ['listener_ownership','tools/check-listener-ownership-boundary.mjs'],
 ['parallel_read_authority','tools/check-parallel-read-authority.mjs'],
 ['parallel_read_authority_r12_negative','tools/r12/check-parallel-read-authority-r12.mjs'],
 ['scale_readiness_write_safety','tools/check-scale-readiness-write-safety.mjs'],
 ['debt_actions_sync','tools/check-debt-actions-sync.mjs'],
 ['debt_authoritative_tuition','tools/check-debt-authoritative-tuition-coverage.mjs'],
 ['debt_profile_boundary','tools/check-debt-profile-read-boundary.mjs'],
 ['debt_loadmore_filter','tools/check-debt-loadmore-filter.mjs'],
 ['debt_search_filter','tools/check-debt-search-filter.mjs'],
 ['production_security_trust','tools/check-production-security-trust-boundary.mjs'],
 ['finance_delete_rules_r11','tools/r151-r11/finance-delete-rules-r11.mjs'],
 ['delete_raw_cas_v4','tools/r151-r10/delete-raw-cas-v4.mjs'],
 ['tuition_delete_reversal','tools/r151-reversal/tuition-delete-reversal.mjs'],
 ['tuition_delete_matrix_r12','tools/r12/tuition-delete-matrix-r12.mjs'],
 ['exam_cancel_reopen','tools/r151-reversal/exam-cancel-reopen.mjs'],
 ['cancellation_batch','tools/r151-r8/cancellation-batch.mjs'],
 ['rules_delete_reversal_contract','tools/r151-reversal/rules-delete-reversal-contract.mjs'],
 ['exam_direct_ui','tools/r151-recovery/exam-direct-ui.mjs',cwd,path.join(logDir,'exam-direct-ui-output')],
 ['financial_current_contract_r12','tools/r12/check-financial-current-contract-r12.mjs'],
 ['attendance_history_r1','tools/check-attendance-history-r1.mjs'],
 ['coach_attendance_only_read_boundary','tools/check-coach-attendance-only-read-boundary.mjs'],
 ['dashboard_single_read','tools/check-dashboard-single-read-authority.mjs'],
 ['dashboard_cache_freshness','tools/check-dashboard-cache-freshness-guard.mjs'],
 ['inventory_history_debt','tools/check-inventory-history-pagination-active-debt.mjs'],
 ['inventory_consumer_hydration','tools/check-inventory-consumer-hydration-hotfix.mjs'],
 ['inventory_dynamic_size','tools/check-inventory-dynamic-size-catalog.mjs'],
 ['inventory_ledger_reconciliation','tools/check-inventory-ledger-reconciliation.mjs'],
 ['multiitem_inventory_hydration','tools/check-multiitem-inventory-hydration.mjs'],
 ['multiitem_skipped_months','tools/check-multiitem-skipped-months.mjs'],
 ['structured_aggregator_validation','tools/r121/check-structured-test-result.mjs'],
 ['r12_test_contract_verification','tools/r121/check-r12-test-contracts.mjs'],
];
const records=[];
for(const [id,script,...extra] of tests){
  const rec=runStructured({testId:id,command:process.execPath,args:[script,...extra],cwd,logDir,timeoutMs:120000});
  records.push(rec); console.log(`${rec.RESULT_STATUS} ${id}`);
}
const summary={generatedAt:new Date().toISOString(),method:'exit-code/explicit-process-state only; no PASS/FAIL keyword counting',total:records.length,pass:records.filter(r=>r.RESULT_STATUS==='PASS').length,fail:records.filter(r=>r.RESULT_STATUS==='FAIL').length,blocked:records.filter(r=>r.RESULT_STATUS==='BLOCKED').length,records};
fs.writeFileSync('evidence/R121/R121_STRUCTURED_CRITICAL_RESULTS.json',JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({total:summary.total,pass:summary.pass,fail:summary.fail,blocked:summary.blocked},null,2));
if(summary.fail||summary.blocked) process.exit(1);
