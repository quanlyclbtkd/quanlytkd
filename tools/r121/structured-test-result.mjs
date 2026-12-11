import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';

export function classifyResult({exitCode=null, signal=null, timedOut=false, spawnError=null, explicitStatus=null}={}) {
  if (explicitStatus && ['NOT_RUN','NOT_APPLICABLE','SUPERSEDED_WITH_EVIDENCE'].includes(explicitStatus)) return explicitStatus;
  if (timedOut || signal === 'SIGTERM' || signal === 'SIGKILL') return 'BLOCKED';
  if (spawnError) return 'BLOCKED';
  if (exitCode === 0) return 'PASS';
  if (Number.isInteger(exitCode)) return 'FAIL';
  return 'BLOCKED';
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function runStructured({testId, command, args=[], cwd=process.cwd(), logDir, timeoutMs=120000, sourceFile='app.js'}={}) {
  fs.mkdirSync(logDir,{recursive:true});
  const logPath=path.join(logDir,`${testId}.log`);
  const start=new Date().toISOString();
  let r;
  try {
    r=spawnSync(command,args,{cwd,encoding:'utf8',timeout:timeoutMs,maxBuffer:64*1024*1024});
  } catch (error) {
    r={status:null,signal:null,stdout:'',stderr:'',error};
  }
  const timedOut=Boolean(r.error && (r.error.code==='ETIMEDOUT' || r.error.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'));
  const status=classifyResult({exitCode:r.status,signal:r.signal,timedOut,spawnError:r.error && !timedOut ? r.error : null});
  fs.writeFileSync(logPath,(r.stdout||'')+(r.stderr||''));
  return {
    TEST_ID:testId,
    COMMAND:[command,...args].join(' '),
    SOURCE_SHA256:fs.existsSync(path.join(cwd,sourceFile))?sha256File(path.join(cwd,sourceFile)):'NOT_AVAILABLE',
    START_TIME:start,
    END_TIME:new Date().toISOString(),
    EXIT_CODE:Number.isInteger(r.status)?r.status:null,
    SIGNAL:r.signal||null,
    ASSERTIONS_TOTAL:'NOT_AVAILABLE',
    ASSERTIONS_PASSED:'NOT_AVAILABLE',
    ASSERTIONS_FAILED:'NOT_AVAILABLE',
    ASSERTIONS_SKIPPED:'NOT_AVAILABLE',
    ASSERTION_DETAILS:'Runner does not expose a machine-readable assertion protocol; no keyword heuristic used.',
    RESULT_STATUS:status,
    LOG_PATH:logPath,
    ERROR:r.error?String(r.error.message||r.error):null,
  };
}
