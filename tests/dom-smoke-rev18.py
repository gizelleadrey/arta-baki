from playwright.sync_api import sync_playwright
from pathlib import Path
import re,json
root=Path(__file__).resolve().parent.parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_default_timeout(3500)
 html=(root/'index.html').read_text();html=re.sub(r'<script[^>]*>.*?</script>','',html,flags=re.S);html=html.replace('<link rel="stylesheet" href="./app.css">','<style>'+ (root/'app.css').read_text()+'</style>')
 # Isolated DOM fixture, no site navigation or external Google API calls.
 page.set_content(html,wait_until='domcontentloaded',timeout=5000)
 page.evaluate("""()=>{function store(){let m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};Object.defineProperty(window,'localStorage',{value:store()});Object.defineProperty(window,'sessionStorage',{value:store()});localStorage.setItem('artabaki_sub','test-account');localStorage.setItem('arta_baki_test-account_onboard','1');localStorage.setItem('arta_baki_test-account_profile',JSON.stringify({name:'Test',email:'test@example.invalid'}));localStorage.setItem('artabaki_drive_scope','1');Object.defineProperty(navigator,'onLine',{value:true});window.google={accounts:{oauth2:{initTokenClient(o){return {requestAccessToken(opts){setTimeout(()=>o.callback({access_token:'fake',expires_in:3600,scope:opts.scope}),150)}}},hasGrantedAllScopes(){return true}}}};window.fetch=async url=>({ok:true,json:async()=>String(url).includes('userinfo')?{sub:'test-account'}:{files:[]}});const append=document.head.appendChild.bind(document.head);document.head.appendChild=function(n){if(n.tagName==='SCRIPT'&&n.src.includes('accounts.google.com')){n.onload();return n;}return append(n)}; }""")
 for f in ['bootstrap-theme.js','bootstrap-lock.js','config.js','wallet-engine.js','safety.js','account-state.js','transaction-engine.js','data-model.js','ledger-extra.js','app.js','auth.js','categories.js','money.js']:
  try: page.evaluate((root/f).read_text())
  except Exception as e: print('script failure',f,str(e)[:1000]);raise

 assert not errors, errors
 page.evaluate("document.querySelector('[data-view=transaksi]').click()")
 page.locator('#btn-add-tx').click()
 assert page.evaluate("document.activeElement.id")=='btn-modal-close'
 page.locator('#form-tx button[type=submit]').click()
 assert page.locator('#tx-form-error').is_visible()
 assert page.evaluate("document.activeElement.id")=='tx-desc'
 page.locator('#tx-desc').fill('Uji transaksi')
 page.locator('#tx-amount').fill('15000')
 page.locator('#btn-modal-close').click()
 page.get_by_role('alertdialog',name='Buang perubahan?').wait_for()
 page.get_by_role('alertdialog').get_by_role('button',name='Batal',exact=True).click()
 assert page.locator('#tx-desc').input_value()=='Uji transaksi'
 assert page.locator('#form-tx').is_visible()
 print('validation and draft cancellation OK')
 page.locator('#tx-method + .cselect-trigger').click()
 assert page.locator('#cpicker-backdrop').is_visible()
 page.keyboard.press('End')
 assert page.evaluate("document.activeElement.classList.contains('cpicker-opt')")
 page.keyboard.press('Escape')
 assert page.evaluate("document.activeElement.classList.contains('cselect-trigger')")
 print('picker keyboard and focus restore OK')
 page.locator('#form-tx [data-type=Pemasukan]').click()
 assert page.locator('label[for=tx-method]').inner_text()=='Metode penerimaan'
 assert page.locator('label[for=tx-wallet]').inner_text()=='Dompet tujuan'
 page.locator('#form-tx [data-type=Pengeluaran]').click()
 page.locator('#form-tx button[type=submit]').click()
 assert not page.locator('#modal-backdrop').is_visible()
 assert page.evaluate("ArtaBaki.exportData().transactions.length")==1
 assert page.evaluate("ArtaBaki.exportData().transactions[0].amount")==15000
 print('transaction saved with unchanged financial engine OK')
 page.locator('#btn-add-tx').click();page.keyboard.press('Escape')
 assert not page.locator('#modal-backdrop').is_visible()
 assert page.evaluate("document.activeElement.id")=='btn-add-tx'
 print('clean form dismiss and focus return OK')
 page.locator('#btn-add-tx').click();page.locator('#tx-desc').fill('Buang saja');page.keyboard.press('Escape')
 page.get_by_role('button',name='Buang perubahan',exact=True).click()
 assert not page.locator('#modal-backdrop').is_visible()
 assert page.evaluate("ArtaBaki.exportData().transactions.length")==1
 print('explicit discard OK')
 # Simulated failure: ensure form retained, committed transactions unchanged.
 page.locator('#btn-add-tx').click();page.locator('#tx-desc').fill('Gagal simpan');page.locator('#tx-amount').fill('2000')
 page.evaluate("()=>{window.oldSet=localStorage.setItem;localStorage.setItem=()=>{throw Error('quota test')}}")
 page.locator('#form-tx button[type=submit]').click()
 assert page.locator('#tx-form-error').is_visible() and page.locator('#tx-desc').input_value()=='Gagal simpan'
 assert page.evaluate("ArtaBaki.exportData().transactions.length")==1
 page.evaluate("()=>{localStorage.setItem=window.oldSet}")
 page.locator('#form-tx button[type=submit]').click()
 assert page.evaluate("ArtaBaki.exportData().transactions.length")==2
 print('storage failure preserves form; retry saves once OK')
 # Responsive review, all six sections in two themes, four viewport widths.
 issues=[]
 for width in (320,390,768,1280):
  page.set_viewport_size({'width':width,'height':844})
  for theme in ('light','dark'):
   page.evaluate("theme=>document.documentElement.dataset.theme=theme",theme)
   for view in ('beranda','transaksi','anggaran','piutang','belanja','atur'):
    page.evaluate("v=>document.querySelector('[data-view='+v+']').click()",view)
    page.wait_for_timeout(30)
    dim=page.evaluate("()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth})")
    if dim['s']>dim['w']+1: issues.append((width,theme,view,dim))
   page.evaluate("document.querySelector('[data-view=transaksi]').click()")
   page.locator('#btn-add-tx').click()
   dim=page.evaluate("()=>({w:document.querySelector('.modal-body').clientWidth,s:document.querySelector('.modal-body').scrollWidth})")
   if dim['s']>dim['w']+1: issues.append((width,theme,'form',dim))
   page.keyboard.press('Escape')
 print('viewport overflow issues',issues)
 assert not issues, issues
 assert not errors,errors
 print('48 view + 8 form layout checks OK; no uncaught JS errors')
 b.close()
