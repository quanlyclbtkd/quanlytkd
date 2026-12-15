#!/usr/bin/env node
/**
 * R13-A12 behavioral Dashboard historical authority gate.
 * The old regex-only checker produced a false positive while a current-only
 * writer still overwrote the six-month cache. Reuse the actual lifecycle gate.
 */
import { spawnSync } from 'node:child_process';

console.log('\n=== check-dashboard-historical-authority (R13-A12 behavioral) ===\n');
const result = spawnSync(process.execPath, ['tools/r13a12/dashboard-six-month-presentation.mjs', '.'], {
  stdio: 'inherit',
  env: process.env,
});
if (result.error) {
  console.error('FAIL: unable to run R13-A12 behavioral historical authority gate:', result.error.message);
  process.exit(1);
}
process.exit(Number.isInteger(result.status) ? result.status : 1);
