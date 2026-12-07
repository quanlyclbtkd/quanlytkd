import json, pathlib, zipfile, base64, sys
from playwright.sync_api import sync_playwright
import cv2,numpy as np
root=pathlib.Path(__file__).resolve().parents[1]; out=pathlib.Path(sys.argv[2]).resolve();out.mkdir(parents=True,exist_ok=True)
base=zipfile.ZipFile(sys.argv[1]).read('production-source/js/modules/qrBankingHelpers.js')
svg=(root/'tools/qr-v8/fixtures/provider-synthetic.svg').read_text(); d='<?xml version="1.0" encoding="UTF-8"?>'; wrap=lambda b:'<svg xmlns="http://www.w3.org/2000/svg" width="490" height="490" viewBox="0 0 490 490">'+b+'</svg>'
valid={'plain':svg,'xml':d+'\n'+svg,'bom':'\ufeff'+d+svg,'no-encoding':"<?xml version='1.0'?>"+svg,'standalone':"<?xml version='1.0' encoding='utf-8' standalone='yes'?>"+svg}
invalid={'repeat':d+d+svg,'late':' '+d+svg,'v11':'<?xml version="1.1"?>'+svg,'encoding':'<?xml version="1.0" encoding="UTF-16"?>'+svg,'malformed-declaration':'<?xml version="1.0\'?>'+svg,'stylesheet':d+'<?xml-stylesheet href="https://other.invalid/a"?>'+svg,'double-bom':'\ufeff\ufeff'+d+svg,'px-probe':svg.replace('width="490"','width="490px"',1),'xlink-probe':svg.replace(' href=',' xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href=',1),'script':d+wrap('<script>globalThis.injected=1</script>'),'event':d+wrap('<rect onload="globalThis.injected=1"/>'),'foreign':d+wrap('<foreignObject/>'),'external':d+wrap('<image href="https://other.invalid/a"/>'),'css':d+wrap('<rect fill="url(https://other.invalid/a)"/>'),'style':d+wrap('<style>@import "https://other.invalid/a";</style>'),'dtd':d+'<!DOCTYPE svg>'+svg,'entity':d+'<!DOCTYPE svg [<!ENTITY x "abc">]>'+wrap('&x;'),'bad-ns':d+svg.replace('http://www.w3.org/2000/svg','http://wrong.invalid',1),'non-square':d+svg.replace('0 0 490 490','0 0 490 100',1),'oversize':d+svg.replace('0 0 490 490','0 0 9000 9000',1),'embedded':d+wrap('<image href="data:image/png;base64,AAAA"/>'),'malformed':d+'<svg><broken>'}
rows=[]; external=[]; payloads=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=b.new_page(viewport={'width':390,'height':844});page.on('request',lambda r:external.append(r.url) if not r.url.startswith(('http://127.0.0.1:','data:')) else None);page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(('http://127.0.0.1:','data:')) else route.abort());# No navigation: isolate the exact helper functions on the default blank document.
 for variant, source in [('base',base.decode()),('candidate',(root/'public/js/modules/qrBankingHelpers.js').read_text())]:
  body=source[source.index('function qrImageError('):source.index('// One local decoder')]
  page.evaluate('(args)=>{window[args.variant]=new Function(args.body+"\\nreturn {prepareReceiptQrImage,validateReceiptQrResponseUrl};")();}',{'variant':variant,'body':body})
 def check(name,text,expected,variant='candidate',mime='image/svg+xml',raw=None):
  result=page.evaluate('''async ({text,variant,mime,raw})=>{try{const img=await window[variant].prepareReceiptQrImage(raw?Uint8Array.from(raw):new TextEncoder().encode(text),mime,document);return {code:'ACCEPTED',img};}catch(e){return {code:e.code,detail:e.svgReason};}}''',dict(text=text,variant=variant,mime=mime,raw=raw)); actual=result['code']; row=dict(name=name,variant=variant,expected=expected,actual=actual,detail=result.get('detail'));row['pass']=actual==expected
  if actual=='ACCEPTED':
   data=base64.b64decode(result['img'].split(',')[1]); im=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR);payload,points,_=cv2.QRCodeDetector().detectAndDecode(im);row['independentDecode']=bool(payload);payloads.append(payload);row['pass'] &= bool(payload)
   if variant=='candidate' and name=='xml': (out/'rasterized-fixture.png').write_bytes(data)
  rows.append(row)
 check('plain',svg,'ACCEPTED','base');check('xml',d+svg,'QR_SVG_UNSAFE','base')
 for n,t in valid.items():check(n,t,'ACCEPTED')
 for n,t in invalid.items():check(n,t,'QR_SVG_UNSAFE')
 check('invalid-utf8','','QR_SVG_UNSAFE',raw=[255,254,0]);check('wrong-mime',svg,'QR_MIME',mime='text/html')
 # Round-trip candidate rasterized PNG through the PNG branch (not a provider PNG).
 check('png-rasterized-roundtrip','', 'ACCEPTED',mime='image/png',raw=list((out/'rasterized-fixture.png').read_bytes()))
 injected=page.evaluate('typeof globalThis.injected'); b.close()
same=bool(payloads) and len(set(payloads))==1; expected_emv=False
if same:
 import subprocess
 v=subprocess.run(['python',str(root/'tools/qr-v7/verify-emv.py')],input=payloads[0],text=True,capture_output=True)
 if v.returncode==0: expected_emv=json.loads(v.stdout)=={'bankBin':'970422','accountNo':'001234567890','amount':500000,'memo':'TEST VDV Hoc Phi Thang 10 2026','crc':'PASS'}
result={'layer':'Chromium 390px isolated helper on blank page (not app UI); independent OpenCV decode; synthetic fixture','rows':rows,'pass':sum(x['pass'] for x in rows),'fail':sum(not x['pass'] for x in rows),'samePayload':same,'expectedEmv':expected_emv,'externalRequestCount':len(external),'injected':injected,'status':'PASS' if all(x['pass'] for x in rows) and same and expected_emv and not external and injected=='undefined' else 'FAIL'}
(out/'results.json').write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2));raise SystemExit(result['status']!='PASS')
