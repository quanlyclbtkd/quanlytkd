"""Isolated actual Chromium canvas/decoder, no Firebase or provider. Data URL imports only in harness."""
import pathlib, json, base64, sys, re, subprocess, cv2, numpy as np
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1];out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def uri(p):return 'data:text/javascript;base64,'+base64.b64encode(p.read_bytes()).decode()
helper=(root/'js/modules/qrBankingHelpers.js').read_text();helper=helper.replace('import { Formatters } from "../utils/formatters.js?v=qr-v11r6-a9r16a-r2-sequential-closure-20261025";','const Formatters={};')
helper=re.sub(r'\.\./vendor/qrcode-arase-2009\.esm\.js\?v=[^\'\"]+',lambda _:uri(root/'js/vendor/qrcode-arase-2009.esm.js'),helper).replace('../vendor/jsqr-1.4.0.esm.js',uri(root/'js/vendor/jsqr-1.4.0.esm.js'))
assert 'import { Formatters }' not in helper
helper_uri='data:text/javascript;base64,'+base64.b64encode(helper.encode()).decode();rows=[];external=[]
base={'bankBin':'970422','accountNo':'001234567890','amount':500000,'memo':'TEST VDV Hoc Phi Thang 10 2026'}
valid=[('fixture',base),('one-month',{**base,'amount':250000,'memo':'HP TEST T12 2026'}),('two-month-cross-year',{**base,'amount':500000,'memo':'HP TEST 202612 DEN 202701'}),('three-month',{**base,'amount':750000,'memo':'HP TEST 202610 DEN 202612'}),('six-month',{**base,'amount':1500000,'memo':'HP TEST 202607 DEN 202612'}),('nine-month',{**base,'amount':2250000,'memo':'HP TEST 202604 DEN 202612'}),('twelve-month',{**base,'amount':3000000,'memo':'HP TEST 202601 DEN 202612'}),('mixed',{**base,'amount':1250000,'memo':'HP TEST T12 2026 LE PHI THI'}),('family',{**base,'amount':500000,'memo':'HP GD TEST A B T12 2026'}),('40char',{**base,'memo':'A'*40}),('max-account',{**base,'accountNo':'00'+'1'*30,'amount':9999999999999}),('alternate-bank',{**base,'bankBin':'970436','accountNo':'AB00123456789','amount':1})]
invalid=[('unknown-bank',{**base,'bankBin':'999999'}),('numeric-account',{**base,'accountNo':1234}),('zero-amount',{**base,'amount':0}),('fractional-amount',{**base,'amount':1.5}),('unsafe-amount',{**base,'amount':10000000000000}),('long-memo',{**base,'memo':'A'*41}),('non-ascii',{**base,'memo':'Học phí'}),('empty-memo',{**base,'memo':''}),('bad-account',{**base,'accountNo':'12/34'})]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':390,'height':844});page.route('**/*',lambda r:r.abort());page.on('request',lambda r:external.append(r.url) if r.url.startswith(('http:','https:')) else None)
 page.evaluate('async u=>{window.h=(await import(u)).QRBankingHelpers}',helper_uri)
 for name,intent in valid+invalid:
  expected='OK' if (name,intent) in valid else 'QR_LOCAL_INTENT_INVALID'
  res=page.evaluate('''async intent=>{try{const data=await h.createLocalReceiptQrImage(Object.freeze(intent),document);const img=document.createElement('img');img.src=data;await img.decode();const codes=await h.decodeReceiptQrImage(img);return {code:'OK',data,codes};}catch(e){return {code:e.code||'UNEXPECTED'};}}''',intent)
  row={'name':name,'expected':expected,'actual':res['code'],'pass':res['code']==expected}
  if res['code']=='OK':
   data=base64.b64decode(res['data'].split(',')[1]);image=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR);raw,_,_=cv2.QRCodeDetector().detectAndDecode(image);codes=res['codes'];row['decoderCount']=len(codes);row['opencvDecoded']=bool(raw)
   if codes:
    result=subprocess.run([sys.executable,str(root/'tools/qr-v7/verify-emv.py')],input=codes[0]['rawValue'],capture_output=True,text=True)
    row['independentEmv']=result.returncode==0 and json.loads(result.stdout)=={**intent,'crc':'PASS'}
    row['pass'] &= row['independentEmv'] and len(codes)==1 and (not raw or raw==codes[0]['rawValue'])
    if name=='fixture':
     row['fixturePayloadExact']=codes[0]['rawValue']==json.loads((root/'tools/qr-v7/fixtures/manifest.json').read_text())['valid.png']['payload'];row['pass'] &= row['fixturePayloadExact']
     (out/'synthetic-qr.png').write_bytes(data)
   else:row['pass']=False
  rows.append(row);print(name,row['pass'],row['actual'],flush=True)
 browser.close()
result={'layer':'actual Chromium canvas and production jsQR; isolated module import; independent Python TLV/CRC + OpenCV where decoded','cases':rows,'pass':sum(x['pass'] for x in rows),'fail':sum(not x['pass'] for x in rows),'externalRequests':len(external)}
(out/'results.json').write_text(json.dumps(result,indent=2));print(result['pass'],result['fail']);raise SystemExit(bool(result['fail'] or external))
