import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-a9r18-inventory-r11');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
const env = { ...process.env };
// emulators:exec inserts demo configuration. The pinned checker uses explicit loopback settings.
delete env.FIREBASE_CONFIG;
const result = spawnSync(process.execPath, ['tools/check-inventory-stock-emulator-r1-1.mjs'], { env, stdio: 'inherit' });
process.exitCode = result.status ?? 1;
