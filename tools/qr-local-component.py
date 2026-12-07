"""Actual receipt template, receipt owner and report callers on a blank Chromium document.
Mock auth/config and synthetic profiles. No full SPA bootstrap, provider or Firebase."""
from pathlib import Path
import base64,json,sys,re,subprocess,cv2,numpy as np
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
source=(root/'app.js').read_text();student=(root/'js/modules/students.js').read_text()
def cut(s,a,b):return s[s.index(a):s.index(b,s.index(a))]
def uri(p):return 'data:text/javascript;base64,'+base64.b64encode(p.read_bytes()).decode()
helper=(root/'js/modules/qrBankingHelpers.js').read_text();helper=re.sub(r'import \{ Formatters \} from [^;]+;', 'const Formatters={};',helper,count=1)
helper=re.sub(r'\.\./vendor/qrcode-arase-2009\.esm\.js\?v=[^\'\"]+',lambda _:uri(root/'js/vendor/qrcode-arase-2009.esm.js'),helper).replace('../vendor/jsqr-1.4.0.esm.js',uri(root/'js/vendor/jsqr-1.4.0.esm.js'))
huri='data:text/javascript;base64,'+base64.b64encode(helper.encode()).decode()
rh=re.sub(r'import \{ Formatters \} from [^;]+;', 'const Formatters={};',(root/'js/modules/receiptHelpers.js').read_text(),count=1);ruri='data:text/javascript;base64,'+base64.b64encode(rh.encode()).decode()
config={'branchCount':1,'branchName1':'TEST CS1','paymentAccounts':{'bank1':{'bankId':'MB','accountNo':'001234567890','accountName':'TEST ONLY','enabled':True}},'branchPaymentAccountMap':{'CS1':'bank1'}}
prelude='''let currentClubId='club-a',clubConfig=CONFIG,allProfiles={'TEST VDV':{branch:'CS1',tuitionFee:500000,paidUntil:'2026-09'}},logoCanvasData=null;
window.__verifiedAuthContextState={uid:'qa-admin',clubId:'club-a',generation:1,role:'admin',coachBranch:'',ready:true};window.__store={clubId:'club-a',profiles:allProfiles,clubConfig};window.userRole='admin';window.__notices=[];window.__writes=[];
window.showToast=(...a)=>{window.__notices.push(a[0]);document.getElementById('toastMessage').innerText=a[0]};window.alert=window.showToast;window.getDebtProfileCoverageStatus=()=>({clubId:'club-a',ready:true});window.getBranchNameDisplay=x=>x;window.formatMonthCompact=x=>String(x).split(',').map(m=>m.split('-').reverse().join('/')).join(', ');window.formatTuitionMonthList=xs=>window.formatMonthCompact(xs.join(','));
const getLocalToday=()=> '2026-10-20',formatDate=x=>x,formatMonth=x=>x?x.split('-').reverse().join('/'):'',docTienVND=x=>String(x),normalizeYYYYMM=x=>x;
function removeVietnameseTonesForQR(s){return String(s||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D');}
const deny=()=>{window.__writes.push('write');throw Error('Unexpected financial write')};const setDoc=deny,updateDoc=deny,addDoc=deny,deleteDoc=deny,writeBatch=deny,runTransaction=deny;window._fb_init={setDoc,updateDoc,addDoc,deleteDoc,writeBatch,runTransaction};window.TuitionCommandBoundary={collectTuition:deny};
'''.replace('CONFIG',json.dumps(config))
code=prelude+cut(source,'function normalizeBranchKeyForPayment','function maskAccountNumber')+'\n'+cut(source,'const _waitReceiptPreviewReady = async','// Phase 4K-2B:')+'\n'+cut(student,'window.generateMultiMonthPaymentRequest =','// Phase 4K-6S:')+'\n'+cut(source,'window.processMultiItem = async (action) => {','// ─── Setup currency inputs for multi-item modal')+'''\nwindow.__settingsSnapshotReady=true;_acceptReceiptSettingsSnapshot({exists:()=>true,data:()=>clubConfig,metadata:{fromCache:false,hasPendingWrites:false}},currentClubId,_receiptPrincipalFingerprint());const owner=window.exportReceipt;window.exportReceipt=(...args)=>{window.__pendingReceipt=owner(...args);return window.__pendingReceipt;};'''
soup=BeautifulSoup((root/'index.html').read_text(),'html.parser');html='<html><head><style>'+''.join((root/p).read_text() for p in ['style.css','css/tailwind-static.css','css/ui-mobile-shell.css'])+'</style></head><body>'+''.join(str(soup.find(id=i)) for i in ['receiptTemplate','receiptModal','multiItemModal','toastMessage'])+'''<button id="syntheticDebtButton" onclick="generateMultiMonthPaymentRequest('TEST VDV','2026-10','CS1',500000)">QR</button></body></html>'''
# remove any external CSS references in fixture and empty image src
html=re.sub(r'@import[^;]*;','',html);html=html.replace('src=""','')
rows=[];network=[];errors=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);
 for entry in ['debt','multiitem','multiitem-mixed','tamper-amount','stale-config']:
  page=browser.new_page(viewport={'width':390,'height':900},accept_downloads=True);page.route('**/*',lambda r:r.abort());page.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None);page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate('async u=>{(await import(u)).initQRBankingHelpers()}',huri);page.evaluate('async u=>{(await import(u)).initReceiptHelpers()}',ruri);page.add_script_tag(content=(root/'tools/qr-v7/vendor/html2canvas.min.js').read_text());page.add_script_tag(content=code)
  if entry=='tamper-amount':page.evaluate("""()=>{const h=window.QRBankingHelpers;window.QRBankingHelpers={...h,createLocalReceiptQrImage:(intent,doc)=>h.createLocalReceiptQrImage({...intent,amount:intent.amount+1},doc)};}""")
  if entry=='stale-config':page.evaluate("""()=>{const h=window.QRBankingHelpers;window.QRBankingHelpers={...h,createLocalReceiptQrImage:async(intent,doc)=>{const data=await h.createLocalReceiptQrImage(intent,doc);clubConfig.paymentAccounts.bank1.accountNo='999999999';return data;}};}""")
  if entry in ['debt','tamper-amount','stale-config']:page.locator('#syntheticDebtButton').click()
  else:
   page.evaluate('''mixed=>{document.getElementById('multiItemModal').style.display='flex';for(const[k,v]of Object.entries({mi_name:'TEST VDV',mi_tuition_month:'2026-10',mi_tuition_pkg:'1',mi_tuition_actual:'500000',mi_exam_actual:mixed?'250000':'0',mi_exam_title:'Le phi thi Q4 2026',mi_other_actual:'0',mi_inv_qty:'1'}))document.getElementById(k).value=v;document.getElementById('mi_tuition_enabled').checked=true;for(const id of ['mi_exam_toggle','mi_other_toggle','mi_inv_toggle'])document.getElementById(id).checked=id==='mi_exam_toggle'&&mixed;}''',entry=='multiitem-mixed');page.locator('#multiItemModal button').filter(has_text='TẠO PHIẾU BÁO').click()
  try:page.wait_for_function('Boolean(window.__pendingReceipt)',timeout=3000)
  except Exception:pass
  res=page.evaluate('''async()=>{const r=await window.__pendingReceipt;return {ok:r?.ok,reason:r?.reason,stage:r?.stage,diag:r?.diagnostics,writes:window.__writes.length,notices:window.__notices,qr:document.getElementById('qrCodeImg').src,preview:document.getElementById('receiptPreviewImg').src,modal:document.getElementById('receiptModal').style.display};}''')
  row={'entry':entry,'ok':res.get('ok',False),'reason':res.get('reason'),'stage':res.get('stage'),'writes':res['writes'],'modal':res['modal']};row['pass']=bool(row['ok']) and not row['writes'] and row['modal']=='flex'
  if entry in ['tamper-amount','stale-config']:
   expected='QR_EMV_MISMATCH' if entry=='tamper-amount' else 'CONFIG_STALE';row['expectedReason']=expected;row['downloadDisabled']=page.evaluate("document.getElementById('btnDownloadReceipt').onclick===null");row['pass']=not row['ok'] and row['reason']==expected and row['writes']==0 and row['modal']=='none' and row['downloadDisabled']
  elif row['pass']:
   for key in ['qr','preview']:
    data=base64.b64decode(res[key].split(',')[1]);(out/(entry+'-'+key+'.png')).write_bytes(data);im=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR);raw,_,_=cv2.QRCodeDetector().detectAndDecode(im)
    oracle=subprocess.run([sys.executable,str(root/'tools/qr-v7/verify-emv.py')],input=raw,capture_output=True,text=True);row[key+'Decoded']=bool(raw) and oracle.returncode==0
    if row[key+'Decoded']:
     val=json.loads(oracle.stdout);row[key+'TupleMatches']=val['bankBin']=='970422' and val['accountNo']=='001234567890' and val['amount']==(750000 if entry=='multiitem-mixed' else 500000) and val['memo']=='TEST VDV Hoc Phi Thang 10 2026' and val['crc']=='PASS'
    row['pass'] &= row[key+'Decoded'] and row.get(key+'TupleMatches',False)
   try:
    with page.expect_download(timeout=3000) as download:page.locator('#btnDownloadReceipt').click()
    download.value.save_as(out/(entry+'-download.png'));row['downloadMatches']= (out/(entry+'-download.png')).read_bytes()==(out/(entry+'-preview.png')).read_bytes();row['pass'] &= row['downloadMatches']
   except Exception as exc:row['downloadError']=str(exc)[:200];row['pass']=False
  else:row['notices']=res['notices'];row['pageErrors']=errors[:]
  rows.append(row);print(row,flush=True);page.close()
 browser.close()
result={'layer':'Component Chromium 390 px on blank document, actual template, receipt owner, extracted student caller and processMultiItem report; synthetic debt button and verified settings fixture; no full app','cases':rows,'networkRequests':len(network),'pageErrors':errors,'pass':sum(x['pass'] for x in rows),'fail':sum(not x['pass'] for x in rows)}
(out/'results.json').write_text(json.dumps(result,indent=2,ensure_ascii=False));raise SystemExit(bool(result['fail'] or network or errors))
