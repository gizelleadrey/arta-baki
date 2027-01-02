from playwright.sync_api import sync_playwright
from pathlib import Path
import re,json
root=Path(__file__).resolve().parent.parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(root/'index.html').read_text();html=re.sub(r'<script[^>]*>.*?</script>','',html,flags=re.S);html=html.replace('<link rel="stylesheet" href="./app.css">','<style>'+ (root/'app.css').read_text()+'</style>')
 # Isolated DOM fixture, no site navigation or external Google API calls.
 page.set_content(html,wait_until='domcontentloaded',timeout=5000)
 page.evaluate("""()=>{function store(){let m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};Object.defineProperty(window,'localStorage',{value:store()});Object.defineProperty(window,'sessionStorage',{value:store()});localStorage.setItem('artabaki_sub','test-account');localStorage.setItem('arta_baki_test-account_profile',JSON.stringify({name:'Test',email:'test@example.invalid'}));localStorage.setItem('artabaki_drive_scope','1');Object.defineProperty(navigator,'onLine',{value:true});window.google={accounts:{oauth2:{initTokenClient(o){return {requestAccessToken(opts){setTimeout(()=>o.callback({access_token:'fake',expires_in:3600,scope:opts.scope}),150)}}},hasGrantedAllScopes(){return true}}}};window.fetch=async url=>({ok:true,json:async()=>String(url).includes('userinfo')?{sub:'test-account'}:{files:[]}});const append=document.head.appendChild.bind(document.head);document.head.appendChild=function(n){if(n.tagName==='SCRIPT'&&n.src.includes('accounts.google.com')){n.onload();return n;}return append(n)}; }""")
 for f in ['bootstrap-theme.js','bootstrap-lock.js','config.js','wallet-engine.js','safety.js','account-state.js','transaction-engine.js','data-model.js','ledger-extra.js','app.js','auth.js','categories.js','money.js']:
  try: page.evaluate((root/f).read_text())
  except Exception as e: print('script failure',f,str(e)[:1000]);raise
 print('boot errors',errors)
 page.evaluate("document.querySelector('[data-view=atur]').click()")
 assert page.locator('#gd-badge').inner_text()=='Belum terhubung'
 page.locator('#auth-out').click();page.get_by_role('alertdialog',name='Keluar dari akun?').wait_for(timeout=3000)
 assert 'belum dapat dipastikan' in page.locator('.ask-box p').inner_text();page.get_by_role('button',name='Batal',exact=True).click();assert page.evaluate("localStorage.getItem('artabaki_sub')")=='test-account';print('logout cancel OK')
 page.wait_for_timeout(100)
 page.evaluate("document.getElementById('btn-export-json').addEventListener('click',e=>{window.backupRequested=true;e.stopImmediatePropagation()},true);document.getElementById('auth-out').click()")
 page.get_by_role('button',name='Cadangkan JSON dulu').wait_for(timeout=3000)
 page.evaluate("document.querySelector('.ask-backup').click()")
 assert page.evaluate("window.backupRequested && localStorage.getItem('artabaki_sub')==='test-account'");print('backup action dispatches export and stays logged in OK')
 page.wait_for_timeout(100)
 page.evaluate("document.getElementById('gd-badge').click()");assert 'Memeriksa' in page.locator('#gd-badge').inner_text();page.wait_for_timeout(300);print('mock status',page.locator('#gd-badge').inner_text());assert 'Terhubung' in page.locator('#gd-badge').inner_text()
 page.evaluate("window.fetch=async()=>({ok:false,status:403});document.getElementById('gd-save').click()")
 assert 'Menyimpan' in page.locator('#gd-badge').inner_text() or 'Perlu perhatian' in page.locator('#gd-badge').inner_text()
 page.wait_for_timeout(100);assert page.locator('#gd-badge').inner_text()=='Perlu perhatian';print('mock save failure status OK')
 page.evaluate("document.querySelector('[data-view=transaksi]').click()")
 ok=page.evaluate("""()=>{const d=ArtaBaki.exportData();d.transactions=Array.from({length:145},(_,i)=>({id:'tx-'+i,desc:'Test '+i,date:'2027-01-02',type:'Pengeluaran',category:'Makan & Minum',method:'Tunai / Cash',walletId:'wallet-cash',note:'',amount:100,status:'Lunas',cek:true}));return ArtaBaki.importData(d)}""");assert ok
 print('tx cards',page.locator('#tx-list-mobile .tx-card').count(),page.locator('#tx-page-label').inner_text());assert page.locator('#tx-list-mobile .tx-card').count()==60
 page.evaluate("document.getElementById('tx-next').click()");assert '2 / 3' in page.locator('#tx-page-label').inner_text();print('pagination OK')
 print('final errors',errors);assert not errors
 b.close()
