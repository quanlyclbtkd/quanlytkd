import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const output = path.resolve(process.env.R13A16_OUTPUT || 'evidence/R13A16');
fs.mkdirSync(output, { recursive: true });
const firebase = path.join(path.dirname(require.resolve('firebase-tools/package.json')), 'lib/bin/firebase.js');
const scenarios = 'npm run check:tuition-delete-classified-r13a16 && npm run check:inventory-stock-no-batchget-r13a16';
const args = [firebase, 'emulators:exec', '--only', 'firestore,auth', '--project', 'demo-a9r18-r121e',
  '--config', 'firebase.r121e.json', '--non-interactive', scenarios];
const result = spawnSync(process.execPath, args, {
  env: { ...process.env, CI: 'true', FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true',
    R13A16_OUTPUT: output, R13A16_BROWSER_OUTPUT: path.join(output, 'browser.json') },
  stdio: 'inherit',
});
for (const file of ['firestore-debug.log','firebase-debug.log']) {
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(output, file));
}
process.exitCode = result.status ?? 1;
