import path from 'node:path';

process.env.GCLOUD_PROJECT = 'demo-a9r18-exam-quarter-r4';
process.argv.splice(2, Infinity, process.cwd(), path.resolve(process.argv[2] || '../G1_QUARTER_BROWSER.json'));
await import('./browser-emulator.mjs');
