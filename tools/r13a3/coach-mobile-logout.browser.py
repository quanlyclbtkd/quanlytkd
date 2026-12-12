"""Offline Chromium fixture: real index.html and local styles, no app scripts or Firebase.
Run: python tools/r13a3/coach-mobile-logout.browser.py [--browser /path/to/chromium]
Requires Python playwright and a Chromium installation. Does not certify real Auth.
"""
import argparse, re, json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
args=argparse.ArgumentParser();args.add_argument('--browser',default=None);args=args.parse_args()
html=(ROOT/'index.html').read_text(encoding='utf-8')
# Preserve actual DOM and local style order. Never execute application or remote scripts.
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script\s*>','',html,flags=re.I)
html=re.sub(r'<link\b[^>]*>',lambda m: ('<style>'+ (ROOT/m.group(1).split('?')[0]).read_text(encoding='utf-8')+'</style>') if (m:=re.search(r'href="\./([^\"]+)"',m.group(0))) and (ROOT/m.group(1).split('?')[0]).is_file() and '.css' in m.group(1) else '',html,flags=re.I)
# All network routes are blocked; fixture does not connect to a tenant.
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=args.browser,headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':390,'height':844});page.route('**/*',lambda route:route.abort())
 errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' and 'ERR_FAILED' not in msg.text else None)
 page.set_content(html,wait_until='domcontentloaded');page.evaluate("() => { window.logoutCalls=0; window.handleLogout=()=>{window.logoutCalls++}; }")
 def state(role='coach',blocked=False,login=False):
  page.evaluate('''({role,blocked,login})=>{let d=id=>document.getElementById(id);d('clubAccessBlockBanner')?.remove();d('mainApp').style.display=login?'none':'block';d('loginOverlay').style.display=login?'flex':'none';d('superAdminView').style.display=role==='superadmin'?'block':'none';document.querySelectorAll('.tab-btn').forEach(b=>b.style.display=role==='coach'&&b.id!=='btn_attendance'?'none':'');document.querySelectorAll('.tab-content').forEach(e=>{e.classList.toggle('active',e.id==='tab_attendance');e.style.display=''});d('coach_att_info').style.display=role==='coach'?'flex':'none';if(blocked){const b=document.createElement('div');b.id='clubAccessBlockBanner';const a=document.createElement('button');a.textContent='Đăng xuất';a.onclick=()=>window.handleLogout();b.append(a);d('mainApp').prepend(b);document.querySelectorAll('.tab-content').forEach(e=>e.style.display='none')}}''',{'role':role,'blocked':blocked,'login':login})
 def visible(id):return page.locator('#'+id).is_visible()
 def check(name,ok):
  assert ok,name;print('PASS',name,flush=True)
 for width in [320,390,430,767]:
  page.set_viewport_size({'width':width,'height':844});state()
  check(f'Coach {width}: attendance only + logout',visible('mobileNavAttendance') and visible('coachMobileLogoutAction') and not any(visible(i) for i in ['mobileNavTuition','mobileNavDebt','mobileNavStudents','mobileNavMore','mobileMoreModuleSection']))
  r=page.locator('#coachMobileLogoutAction').bounding_box();check(f'Coach {width}: touch >=44px, in viewport',r['height']>=44 and r['width']>=44 and r['x']>=0 and r['x']+r['width']<=width+1)
 page.set_viewport_size({'width':390,'height':844});state();page.get_by_role('button',name='Đăng xuất tài khoản HLV').click();check('click calls canonical stub once',page.evaluate('window.logoutCalls')==1)
 for label in ['Đang xác minh cơ sở...','Quyền cơ sở chưa được xác minh','HLV đang điểm danh — CS2']:
  page.locator('#coach_att_info').evaluate('(e,t)=>e.textContent=t',label);check('branch mutation: '+label,visible('coachMobileLogoutAction'))
 page.locator('#coachMobileLogoutAction').click();page.locator('#coachMobileLogoutAction').click();check('repeat taps use same canonical stub',page.evaluate('window.logoutCalls')==3)
 for role in ['admin','viewer','superadmin']:
  state(role);check(role+' mobile hidden',not visible('coachMobileLogoutAction'))
 state(login=True);check('login hidden',not visible('coachMobileLogoutAction'))
 state(blocked=True);check('access block only banner logout',not visible('coachMobileLogoutAction') and page.locator('#clubAccessBlockBanner button').is_visible() and not visible('mobileNavMore'))
 state();page.set_viewport_size({'width':768,'height':844});check('desktop no duplicate',not visible('coachMobileLogoutAction') and page.locator('.desktop-action-btns button[onclick*="handleLogout"]').first.is_visible());page.locator('.desktop-action-btns button[onclick*="handleLogout"]').first.click();check('desktop canonical stub',page.evaluate('window.logoutCalls')==4)
 page.set_viewport_size({'width':390,'height':844});state();check('console fixture clean',not errors);browser.close()
