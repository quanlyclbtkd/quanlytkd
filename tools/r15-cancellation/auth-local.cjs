const assert = require('node:assert/strict');
const {createApp} = require('firebase-tools/lib/emulator/auth/server');
const project = process.argv[2];
assert.match(project || '', /^demo-[a-z0-9-]+$/u);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
createApp(project, 2).then(app => {
    const server=app.listen(9099,'127.0.0.1',()=>console.log('AUTH DEMO LOOPBACK READY'));
    process.on('SIGTERM',()=>server.close());
}).catch(error=>{console.error(error.message);process.exitCode=1;});
