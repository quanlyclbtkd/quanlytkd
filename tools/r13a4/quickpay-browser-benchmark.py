"""Offline Chromium benchmark: actual modal, finance adapter, command and batch plan.
SDK/receipt exporter simulated (fixed 70ms/read, 25ms/commit); not Firebase or device certification.
Usage: python tools/r13a4/quickpay-browser-benchmark.py --baseline <R13A3 SOURCE> --browser <chromium>
"""
import argparse,json,re,statistics,math
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
P=Path(__file__).resolve().parents[2]
a=argparse.ArgumentParser();a.add_argument('--baseline',type=Path,required=True);a.add_argument('--browser',default=None);a=a.parse_args()
setup=(P/'tools/r13a4/check-tuition-quickpay-server-evidence.mjs').read_text(); setup=setup[setup.index("const month='2027-01'"):setup.index('const defaultProvider=')]
# Use identical SDK shim for both runtime trees. Time only controlled calls.
setup=setup.replace('return {metadata:trusted,exists:',"await delay(70); events.push({kind:'profile',end:performance.now()}); return {metadata:trusted,exists:")
setup=setup.replace("try{return await provider(kind,q)}finally{active--}","try{await delay(70);return await provider(kind,q)}finally{active--;events.push({kind,end:performance.now()})}")
setup=setup.replace('commit:async()=>{batches.push(ops)}','commit:async()=>{await delay(25);batches.push(ops);ack=performance.now()}')
setup += '''\nlet events=[],ack=0,dispatch=0,t0=0,messages=[];window.showToast=m=>messages.push({m,t:performance.now()});window.exportReceipt=()=>{dispatch=performance.now();return new Promise(()=>{})};
window.TuitionCommandBoundary=B; initFinance();
window.startFixture=(i,n)=>{ctx.sessionEpoch++;ctx.authGeneration++;calls=[];batches=[];events=[];messages=[];ack=dispatch=0;peak=0;serverProfile={...base};window.__store.profiles={[name]:{...base,paidMonths:[]}};window.allProfiles=window.__store.profiles;provider=async(kind,q)=>kind==='profile'?snap([docRow(name,serverProfile)]):snap();const months=Array.from({length:n},(_,j)=>'2027-'+String(j+1).padStart(2,'0'));document.getElementById('fixtureDebt').onclick=()=>window.openQuickPayModal(name,months.join(','),'CS1');};
window.markStart=()=>{t0=performance.now()};window.result=()=>({calls:calls.map(c=>c.kind),batches:batches.length,claims:batches[0]?.filter(o=>o.path.includes('/tuitionClaims/')).length,peak,ack,dispatch,success:messages.some(x=>x.m.startsWith('✅')&&x.t>=ack),profileMs:events[0]?.end-t0,receiptMs:events.at(-1)?.end-events[0]?.end,evidenceMs:events.at(-1)?.end-t0,ackMs:ack-t0,dispatchMs:dispatch-ack,metrics:B.getQuickPayLatencyMetrics?.().at(-1)});'''
results={}
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=a.browser,headless=True,args=['--no-sandbox'])
 for label,root in [('before',a.baseline.resolve()),('after',P)]:
  page=browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  html=(root/'index.html').read_text(); html=re.sub(r'<script\b[^>]*>[\s\S]*?</script\s*>','',html,flags=re.I);html=re.sub(r'<link\b[^>]*>','',html,flags=re.I)
  # Use real modal markup, remove unrelated application shell from fixture.
  from bs4 import BeautifulSoup
  modal=BeautifulSoup(html,'html.parser').find(id='quickPayModal'); html='<html><body><button id="fixtureDebt">Thu</button>'+str(modal)+'</body></html>'
  def route(r):
   u=urlparse(r.request.url)
   if u.hostname!='127.0.0.1':return r.abort()
   if u.path=='/':return r.fulfill(body=html,content_type='text/html')
   f=(root/unquote(u.path).lstrip('/')).resolve()
   if f.is_relative_to(root) and f.is_file() and f.suffix=='.js':return r.fulfill(body=f.read_text(),content_type='application/javascript')
   return r.abort()
  page.route('**/*',route);page.goto('http://127.0.0.1/')
  f=(root/'js/modules/finance.js').read_text(); ver=re.search(r'finance\.service\.js(\?v=[^"\']+)',f)[1]
  page.evaluate('''async ({setup,ver})=>{ const {FinanceService:F}=await import('/js/services/finance.service.js'+ver);const {TuitionCommandBoundary:B}=await import('/js/core/tuitionCommandBoundary.js'); await import('/js/core/tuitionDebtCanonical.js'); const {initFinance}=await import('/js/modules/finance.js'); new Function('F','B','initFinance',setup)(F,B,initFinance); }''',{'setup':setup,'ver':ver})
  rows=[]
  for i,n in enumerate([1,3,6,12,1,3,6,12,1,3]):
   page.evaluate('([i,n])=>window.startFixture(i,n)',[i,n]);page.locator('#fixtureDebt').click();button=page.locator('#qpm_options button').nth(n-1);button.evaluate("b=>b.addEventListener('click',window.markStart,{capture:true,once:true})");button.click();page.wait_for_function('window.result().dispatch>0',timeout=5000);r=page.evaluate('window.result()');assert r['batches']==1 and r['claims']==n and r['success'] and r['dispatchMs']>=0 and len(r['calls'])==(3 if label=='before' else 2),r;rows.append(r);print(label,i+1,n,r['calls'],round(r['ackMs'],2),flush=True)
  assert not errors,errors;page.close();results[label]=rows
 browser.close()
def p95(x):return sorted(x)[math.ceil(len(x)*.95)-1]
summary={k:{m:{'p50':round(statistics.median([r[m] for r in v]),2),'p95':round(p95([r[m] for r in v]),2)} for m in ['profileMs','receiptMs','evidenceMs','ackMs','dispatchMs']} for k,v in results.items()}
print(json.dumps({'scope':'Chromium actual QuickPay modal/adapter + actual service/atomic plan; simulated SDK and receipt dispatch; no Firebase','summary':summary,'samples':results},indent=2));assert summary['after']['evidenceMs']['p50']<=.75*summary['before']['evidenceMs']['p50'],summary
