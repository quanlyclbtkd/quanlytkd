import {spawnSync} from 'node:child_process';
const commands=[
 ['R11 delete/rules static contract',['tools/r151-r11/finance-delete-rules-r11.mjs']],
 ['Tuition delete reversal behavior',['tools/r151-reversal/tuition-delete-reversal.mjs']],
 ['Exam cancel/reopen behavior',['tools/r151-reversal/exam-cancel-reopen.mjs']],
 ['Exam cancellation batch behavior',['tools/r151-r8/cancellation-batch.mjs']]
];
let fail=0;
for(const [name,args] of commands){ const r=spawnSync(process.execPath,args,{encoding:'utf8'}); process.stdout.write(r.stdout||''); process.stderr.write(r.stderr||''); if(r.status===0) console.log('✅',name); else {console.error('❌',name,'exit',r.status);fail++;}}
if(fail) process.exit(1);
