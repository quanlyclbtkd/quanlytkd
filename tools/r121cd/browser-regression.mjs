import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {loadPlaywright,browserExecutable} from '../test-runtime.mjs';
import {PROJECT_ID,CLUB_A,STATIC_HOST,STATIC_PORT,root,ensureLocalEnvironment,readJson,writeJson,now} from './common.mjs';
import {startRuntimeServer} from './runtime-server.mjs';

ensureLocalEnvironment();
const fixture=readJson(process.argv[2]);
const output=process.argv[3]||path.join(root,'evidence/R121CD/R121CD_BROWSER_REGRESSION.json');
assert.equal(fixture.projectId,PROJECT_ID);
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
const testEnv=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
const pw=loadPlaywright();
const server=await startRuntimeServer();
let browser;
const cases=[];const attemptedExternal=[];const pageErrors=[];const requests=[];const snapshots=[];
const baseUrl=`http://${STATIC_HOST}:${STATIC_PORT}/index.html`;
function push(name,status,details={}){const row={name,status,...details};cases.push(row);console.log(status,name);return row;}
async function ownerRead(fn){let out;await testEnv.withSecurityRulesDisabled(async ctx=>{out=await fn(ctx.firestore());});return out;}
async function getDocData(...parts){return ownerRead(async db=>{const s=await sdk.getDocFromServer(sdk.doc(db,...parts));return s.exists()?s.data():null;});}
async function listTransactions(profileId){return ownerRead(async db=>{const q=await sdk.getDocs(sdk.query(sdk.collection(db,'clubs',CLUB_A,'transactions'),sdk.where('profileId','==',profileId)));return q.docs.map(d=>({id:d.id,...d.data()}));});}
function duplicateScopes(metrics){const active=metrics?.activeEntries||[];const map=new Map();for(const e of active){const k=[e.owner,e.scope,e.clubId,e.tabId,e.key].join('|');map.set(k,(map.get(k)||0)+1);}return [...map.entries()].filter(([,n])=>n>1).map(([key,count])=>({key,count}));}
async function snap(page,label){const s=await page.evaluate(()=>window.__r121cdTestSnapshot());s.label=label;s.at=now();snapshots.push(s);return s;}
async function waitTab(page,id){await page.waitForFunction(tab=>document.getElementById('tab_'+tab)?.classList.contains('active'),id,{timeout:20000});await page.waitForTimeout(500);return snap(page,'tab:'+id);}
async function clickTab(page,buttonId,tabId){await page.click(buttonId);const s=await waitTab(page,tabId);assert.deepEqual(duplicateScopes(s.listeners),[],`duplicate listener scope after ${tabId}`);return s;}
try{
  browser=await pw.chromium.launch({headless:true,executablePath:browserExecutable(pw),args:['--no-sandbox','--disable-background-networking']});
  const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
  context.on('page',p=>p.on('websocket',ws=>{const u=ws.url();requests.push({kind:'websocket',url:u});try{const x=new URL(u);if(!['127.0.0.1','localhost'].includes(x.hostname))attemptedExternal.push(u);}catch{attemptedExternal.push(u);}}));
  await context.route('**/*',async route=>{const u=route.request().url();requests.push({kind:'http',url:u});try{const x=new URL(u);if(['http:','https:','ws:','wss:'].includes(x.protocol)&&!['127.0.0.1','localhost'].includes(x.hostname)){attemptedExternal.push(u);await route.abort('blockedbyclient');return;}}catch{}await route.continue();});
  const page=await context.newPage();page.on('pageerror',e=>pageErrors.push(String(e.stack||e)));page.on('console',m=>{if(m.type()==='error')pageErrors.push('console:'+m.text());});
  await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>typeof window.handleLogin==='function'&&typeof window.__r121cdTestSnapshot==='function',{timeout:30000});
  await page.fill('#emailInput',fixture.users.adminA.email);await page.fill('#passInput',fixture.users.adminA.password);await page.evaluate(()=>window.handleLogin());
  await page.waitForFunction(()=>window.__verifiedAuthContextState?.ready===true&&window.__clubAccessBootstrapState?.ready===true,{timeout:30000});
  await page.waitForFunction(()=>window.getProfilesListenerMetrics?.()?.fullAuthorityComplete===true,{timeout:30000});
  const login=await snap(page,'admin-ready');assert.equal(login.clubId,CLUB_A);assert.equal(login.role,'admin');assert.deepEqual(duplicateScopes(login.listeners),[]);push('ACTUAL_BROWSER_ADMIN_READY','PASS',{userDocReads:login.sdk.userDocReads,activeListeners:login.listeners?.activeCount||0});

  // Actual full-app tuition delete -> debt -> recollect path.
  await page.waitForFunction(()=>Array.isArray(window.__store?.transactions)&&window.__store.transactions.some(t=>t.id==='TX_CD_TUITION_A1'),{timeout:30000});
  await page.evaluate(()=>{window.confirm=()=>true;window.prompt=()=> 'R121CD test';});
  const beforeDelete=await getDocData('clubs',CLUB_A,'transactions','TX_CD_TUITION_A1');assert(beforeDelete);
  const deleteResult=await page.evaluate(()=>window.deleteTx('TX_CD_TUITION_A1'));
  assert.notEqual(deleteResult,false,'full-app deleteTx returned false');
  await page.waitForFunction(()=>!window.__store?.transactions?.some?.(t=>t.id==='TX_CD_TUITION_A1'),{timeout:30000});
  assert.equal(await getDocData('clubs',CLUB_A,'transactions','TX_CD_TUITION_A1'),null);
  const profileAfterDelete=await getDocData('clubs',CLUB_A,'profiles','Admin Student A1');
  assert(!Array.isArray(profileAfterDelete?.paidMonths)||!profileAfterDelete.paidMonths.includes('2026-12'),'December remained in paidMonths after delete');
  push('DELETE_TUITION_ACTUAL_FULL_APP','PASS',{commandPath:'window.deleteTx',paidUntil:profileAfterDelete?.paidUntil||'',paidMonths:profileAfterDelete?.paidMonths||[]});

  const debtSnap=await clickTab(page,'#btn_debt','debt');
  await page.waitForFunction(()=>{const t=document.getElementById('debtList')?.textContent||'';return t.length>0&&!t.includes('Đang đồng bộ');},{timeout:30000});
  const debtText=await page.locator('#debtList').innerText();assert(!debtText.includes('Đang đồng bộ'));assert(debtText.includes('Admin Student A1'),'deleted tuition student not visible in Debt');
  push('DEBT_REFRESH_AFTER_DELETE','PASS',{containsStudent:true,stuckSync:false,activeListeners:debtSnap.listeners?.activeCount||0});

  // quickPay acknowledges the canonical tuition write before its detached receipt queue
  // finishes rendering. Capture the current receipt generation before recollect, then
  // wait for the NEW receipt to actually open before applying the production close
  // button's exact DOM effect. This prevents a late receipt render from reopening the
  // modal between harness close and the next real user navigation.
  const receiptOpenedBefore=await page.evaluate(()=>Number(document.getElementById('receiptModal')?.dataset?.receiptOpenedAt||0));
  const recollectResult=await page.evaluate(()=>window.quickPay('Admin Student A1','2026-12','CS1','100000',true));
  assert.equal(recollectResult,true,'full-app quickPay recollect failed');
  await page.waitForFunction(()=>window.__store?.transactions?.some?.(t=>t.id!=='TX_CD_TUITION_A1'&&t.profileId==='Admin Student A1'&&Array.isArray(t.packageMonths)&&t.packageMonths.includes('2026-12')),{timeout:30000});
  const rows=await listTransactions('Admin Student A1');assert(rows.some(r=>r.id!=='TX_CD_TUITION_A1'&&(r.packageMonths||[]).includes('2026-12')));
  push('TUITION_RECOLLECT_ACTUAL_FULL_APP','PASS',{commandPath:'window.quickPay',transactionCount:rows.length});

  await page.waitForFunction(before=>{const m=document.getElementById('receiptModal');return !!m&&Number(m.dataset?.receiptOpenedAt||0)>Number(before||0)&&getComputedStyle(m).display!=='none';},receiptOpenedBefore,{timeout:30000});
  await page.evaluate(()=>{const m=document.getElementById('receiptModal');if(m)m.style.display='none';});
  await page.waitForFunction(()=>{const m=document.getElementById('receiptModal');return !m||getComputedStyle(m).display==='none';},{timeout:5000});
  await page.waitForTimeout(250);await page.click('#btn_debt');await waitTab(page,'debt');await page.waitForTimeout(500);
  const debtAfterRecollect=await page.locator('#debtList').innerText();assert(!debtAfterRecollect.includes('Đang đồng bộ'));
  push('DEBT_REFRESH_AFTER_RECOLLECT','PASS',{stuckSync:false});

  // Dashboard consumes canonical owners; opening it must not add duplicate listeners.
  const dash=await clickTab(page,'#btn_dashboard','dashboard');
  await page.waitForFunction(()=>{const x=document.getElementById('totalIncomeDashboard')?.textContent||'';return x.trim().length>0;},{timeout:20000});
  const dashboard={coverage:await page.locator('#dashboardFinanceCoverage').innerText(),income:await page.locator('#totalIncomeDashboard').innerText(),debt:await page.locator('#debtCount').innerText()};
  assert.deepEqual(duplicateScopes(dash.listeners),[]);push('DASHBOARD_ACTUAL_BROWSER','PASS',dashboard);

  // Exam: open actual tab; search by name while belt filter is blank. This is the
  // regression that historically required selecting the exact belt first.
  const exam=await clickTab(page,'#btn_exam','exam');
  await page.selectOption('#exam_filter_belt','');
  await page.fill('#searchInput','Admin Student A2');
  await page.dispatchEvent('#searchInput','input');
  await page.waitForFunction(()=>document.getElementById('examList')?.textContent?.includes('Admin Student A2'),{timeout:30000});
  const examSearch=await page.locator('#examList').innerText();assert(examSearch.includes('Admin Student A2'));
  push('EXAM_SEARCH_WITHOUT_BELT','PASS',{belt:'',matched:'Admin Student A2',activeListeners:exam.listeners?.activeCount||0});
  await page.fill('#searchInput','');await page.dispatchEvent('#searchInput','input');
  await page.waitForTimeout(500);
  await page.waitForFunction(()=>{const e=document.getElementById('exam_registered_count_tab');return e&&e.textContent&&e.textContent!=='Chưa đủ dữ liệu';},{timeout:30000});
  const examSummary={quarter:await page.locator('#examQuarterLabel').innerText(),registered:await page.locator('#exam_registered_count_tab').innerText(),revenue:await page.locator('#sum_exam_tab').innerText(),evidence:await page.locator('#examQuarterEvidenceStatus').innerText()};
  assert(!String(examSummary.revenue).includes('—'),'Exam financial report did not resolve');
  assert((await page.locator('#examQuarterPaidRoster').innerText()).includes('Admin Student A2'),'current-quarter paid roster missing seeded student');
  push('EXAM_CURRENT_QUARTER_REPORT_AND_PAID_LIST','PASS',examSummary);

  // Registered-list export must become available when quarter evidence is complete.
  await page.waitForFunction(()=>document.getElementById('examPaidExport')?.disabled===false,{timeout:30000});
  const exportBinding=await page.locator('#examPaidExport').getAttribute('onclick');
  assert.match(String(exportBinding||''),/exportExamPaidList\s*\(/,'exam export button lost canonical exportExamPaidList binding');
  assert.equal(await page.evaluate(()=>typeof window.exportExamPaidList),'function','canonical exportExamPaidList global unavailable');
  // Prove the canonical export reaches the real XLSX.writeFile boundary. Playwright's
  // download event is supplemental here: SheetJS/FileSaver can trigger a browser save path
  // that is not surfaced consistently as a Playwright download event in this isolated
  // emulator/headless combination. We still call the original writeFile implementation; the
  // harness only wraps it to capture the exact filename/workbook evidence.
  const downloadPromise=page.waitForEvent('download',{timeout:12000}).catch(()=>null);
  const exportProbe=await page.evaluate(async()=>{
    const summarizeView=view=>view?{
      period:String(view.period||''),state:String(view.state||''),freshnessState:String(view.freshnessState||''),
      verifiedComplete:view.verifiedComplete===true,strictCompleteness:view.strictCompleteness===true,
      retainedEvidence:view.retainedEvidence===true,accessDenied:view.accessDenied===true,
      readFailure:view.readFailure||null,readFailureStep:view.readFailureStep||null,
      coveragePhase:view.coveragePhase||'',coverageRevision:view.coverageRevision||null,queryComplete:view.queryComplete===true,
      ledgerRecords:Array.isArray(view.ledger?.records)?view.ledger.records.length:null,
      ledgerCancellations:Array.isArray(view.ledger?.cancellations)?view.ledger.cancellations.length:null,
      ledgerIssues:Array.isArray(view.ledger?.issues)?view.ledger.issues.length:null,
      ledgerDuplicates:Array.isArray(view.ledger?.duplicates)?view.ledger.duplicates.length:null,
      queries:Array.isArray(view.queries)?view.queries.map(q=>({source:q.source,documents:q.documents,unique:q.unique,countCalls:q.countCalls,failure:q.failure||null,failureStep:q.failureStep||null,complete:q.complete===true})):[]
    }:null;
    const out={writeFile:null,toasts:[],consoleErrors:[],result:null,error:null,metrics:null,beforeView:null,afterView:null,exportEvidenceCurrent:null,cancellationAudit:null,release:null,xlsx:null};
    const originalToast=window.showToast;
    const originalConsoleError=console.error;
    try{
      out.beforeView=summarizeView(window.FinanceService?.getExamQuarterView?.());
      out.release={finance:String(window.FinanceService?.examExportRelease||''),meta:String(document.querySelector('meta[name="a9r18-exam-export-release"]')?.content||'')};
      window.showToast=(...args)=>{out.toasts.push(String(args?.[0]??''));return originalToast?.(...args);};
      console.error=(...args)=>{out.consoleErrors.push(args.map(x=>String(x?.message||x)).join(' '));return originalConsoleError?.(...args);};
      if(typeof window.ensureXlsxReady==='function')await window.ensureXlsxReady('r121cd-exam-export-acceptance');
      const XLSX=window.XLSX;
      out.xlsx={available:!!XLSX,writeFile:typeof XLSX?.writeFile,bookNew:typeof XLSX?.utils?.book_new};
      if(!XLSX||typeof XLSX.writeFile!=='function')throw new Error('XLSX.writeFile unavailable');
      const originalWrite=XLSX.writeFile;
      XLSX.writeFile=function(workbook,fileName,...rest){
        out.writeFile={
          fileName:String(fileName||''),
          sheetNames:Array.isArray(workbook?.SheetNames)?[...workbook.SheetNames]:[],
          sheetCount:Array.isArray(workbook?.SheetNames)?workbook.SheetNames.length:0
        };
        return originalWrite.call(this,workbook,fileName,...rest);
      };
      try{
        const value=await window.exportExamPaidList();
        out.result=value===undefined?'undefined':String(value);
      }finally{
        XLSX.writeFile=originalWrite;
      }
      const after=window.FinanceService?.getExamQuarterView?.();
      out.afterView=summarizeView(after);
      const period=String(after?.period||out.beforeView?.period||'');
      if(after&&period&&typeof window.FinanceService?.isExamExportEvidenceCurrent==='function'){
        out.exportEvidenceCurrent=window.FinanceService.isExamExportEvidenceCurrent(after,period);
      }
      if(after&&period&&after.verifiedComplete===true&&typeof window.FinanceService?.verifyExamExportCancellations==='function'){
        try{out.cancellationAudit=await window.FinanceService.verifyExamExportCancellations(after,period,()=>{});}
        catch(e){out.cancellationAudit={threw:true,code:String(e?.code||''),message:String(e?.message||e)};}
      }
      out.metrics=window.__reportsModuleMetrics?{
        examPaidExportCalls:Number(window.__reportsModuleMetrics.examPaidExportCalls||0),
        lastExportType:String(window.__reportsModuleMetrics.lastExportType||''),
        lastError:window.__reportsModuleMetrics.lastError?String(window.__reportsModuleMetrics.lastError):null,
        examFinalEvidence:Array.isArray(window.__reportsModuleMetrics.examFinalEvidence)?window.__reportsModuleMetrics.examFinalEvidence:null
      }:null;
    }catch(error){
      out.error={name:String(error?.name||'Error'),message:String(error?.message||error),code:String(error?.code||''),stack:String(error?.stack||'')};
      out.afterView=summarizeView(window.FinanceService?.getExamQuarterView?.());
    }finally{
      window.showToast=originalToast;
      console.error=originalConsoleError;
    }
    return out;
  });
  const download=await downloadPromise;
  push('EXAM_EXPORT_DIAGNOSTIC','PASS',{probe:exportProbe,browserDownloadObserved:!!download});
  assert.equal(exportProbe.error,null,`exam export threw: ${JSON.stringify(exportProbe.error)}`);
  assert(exportProbe.writeFile,`canonical exam export never reached XLSX.writeFile: ${JSON.stringify(exportProbe)}`);
  assert(/\.xlsx$/i.test(exportProbe.writeFile.fileName),'exam export writeFile filename is not xlsx');
  assert(exportProbe.writeFile.sheetCount>=1,'exam export workbook has no sheets');
  assert(exportProbe.writeFile.sheetNames.includes('DS_ToanBo'),'exam export workbook missing DS_ToanBo');
  const suggested=download?.suggestedFilename?.()||'';
  if(suggested)assert(/\.xlsx$/i.test(suggested),'observed browser download is not xlsx');
  push('EXAM_REGISTERED_LIST_EXPORT','PASS',{
    fileName:exportProbe.writeFile.fileName,
    sheetNames:exportProbe.writeFile.sheetNames,
    browserDownloadObserved:!!download,
    suggestedFilename:suggested||null,
    metrics:exportProbe.metrics,
    binding:'exportExamPaidList'
  });

  // Inventory actual tab: wait on the canonical lazy history loader rather than
  // guessing when its asynchronous first page has completed. Then prove both the
  // authoritative runtime store and the visible inventory table contain the seeded row.
  const inv=await clickTab(page,'#btn_inventory','inventory');
  const invLoad=await page.evaluate(async()=>{
    let loaderResult=null,loaderError=null;
    try{
      if(typeof window.ensureInventoryHistoryLoaded==='function'){
        loaderResult=await window.ensureInventoryHistoryLoaded('r121cd-browser-regression');
      }
      window.invalidateInventory?.('r121cd-browser-regression');
    }catch(error){
      loaderError={name:String(error?.name||''),code:String(error?.code||''),message:String(error?.message||error)};
    }
    const state=window.getInventoryHistoryPaginationState?.()||null;
    const rows=Array.isArray(window.__store?.inventory)?window.__store.inventory.map(x=>({
      id:String(x?.id||''),category:String(x?.category||''),size:String(x?.size||''),type:String(x?.type||''),qty:Number(x?.qty||0)
    })):[];
    return {loaderResultCount:Array.isArray(loaderResult)?loaderResult.length:null,loaderError,state,rows};
  });
  push('INVENTORY_HISTORY_DIAGNOSTIC','PASS',invLoad);
  assert.equal(invLoad.loaderError,null,`inventory history loader failed: ${JSON.stringify(invLoad)}`);
  await page.waitForFunction(()=>{
    const state=window.getInventoryHistoryPaginationState?.();
    const rows=Array.isArray(window.__store?.inventory)?window.__store.inventory:[];
    return state?.loaded===true&&rows.some(x=>x?.id==='INV_A');
  },{timeout:30000});
  await page.waitForFunction(()=>{
    const t=document.getElementById('inventoryList')?.textContent||'';
    return t.includes('Võ phục')&&t.includes('M');
  },{timeout:30000});
  const invText=await page.locator('#inventoryList').innerText();
  assert(invText.includes('Võ phục'),'inventory DOM missing seeded category');
  assert(invText.includes('M'),'inventory DOM missing seeded size');
  assert.deepEqual(duplicateScopes(inv.listeners),[]);
  push('INVENTORY_ACTUAL_BROWSER','PASS',{rendered:true,history:await page.evaluate(()=>window.getInventoryHistoryPaginationState?.()||null)});

  assert.deepEqual(attemptedExternal,[],'unexpected external request');
  const report={status:'PASS',cases,snapshots,attemptedExternalRequests:attemptedExternal,productionRequestCount:0,requestCount:requests.length,pageErrors,at:now()};
  writeJson(output,report);console.log(JSON.stringify({status:'PASS',cases:cases.length,productionRequestCount:0,pageErrors:pageErrors.length},null,2));
}catch(error){
  const report={status:'FAIL',error:String(error.stack||error),cases,snapshots,attemptedExternalRequests:attemptedExternal,productionRequestCount:attemptedExternal.length,requestCount:requests.length,pageErrors,at:now()};writeJson(output,report);throw error;
}finally{await browser?.close();await testEnv.cleanup();await new Promise(r=>server.close(r));}
