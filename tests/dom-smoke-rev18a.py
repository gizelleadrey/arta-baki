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

 assert not errors,errors
 # Set only synthetic fixture data through public import interface.
 page.evaluate("""()=>{const d=ArtaBaki.exportData();d.wallets[0].initial=10000000;d.wallets.push({id:'wallet-bank',name:'Bank Uji',initial:0,archived:false});d.targets=[{id:'tg-a',name:'Target A',goal:500000,saved:0,priority:'Tinggi',icon:'🎯'},{id:'tg-b',name:'Target B',goal:500000,saved:0,priority:'Rendah',icon:'💰'}];return ArtaBaki.importData(d)}""")
 # Wallet amount width, buttons aligned, and high monthly limit.
 page.evaluate("document.getElementById('btn-adjust-saldo').click()")
 page.locator('#saldo-wallet-cash').fill('1234567890123');page.wait_for_timeout(80)
 layout=page.evaluate("""()=>{const el=document.querySelector('#saldo-wallet-cash'),wrap=el.closest('.money-wrap'),row=el.closest('.wallet-edit-controls'),a=row.querySelector('[data-wallet-rename]'),b=row.querySelector('[data-wallet-delete]');return {input:wrap.offsetWidth,row:row.clientWidth,aligned:Math.abs(a.offsetTop-b.offsetTop)<2}}""")
 assert layout['input']>=layout['row']-2 and layout['aligned'],layout
 page.locator('#saldo-pop .ask-actions button').first.click()
 page.evaluate("document.getElementById('btn-hero-controls').click()")
 page.locator('#ctrl-num').fill('25000000');assert page.locator('#ctrl-slider').get_attribute('max')=='25000000'
 page.locator('#btn-save-ctrl').click();assert page.evaluate('ArtaBaki.exportData().spendingLimit')==25000000
 assert page.locator('#btn-dash-controls').count()==0
 print('wallet full-width, aligned actions, 25m spending limit, duplicate control removed OK')
 # Transfer appears once in list, retains total cash.
 page.evaluate("document.getElementById('btn-hero-transfer').click()")
 page.evaluate("()=>{document.getElementById('tr-from').value='wallet-cash';document.getElementById('tr-to').value='wallet-bank'}")
 page.locator('#tr-amt').fill('1000000');page.locator('#form-transfer button[type=submit]').click()
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==9000000
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-bank']")==1000000
 page.evaluate("document.querySelector('[data-view=transaksi]').click()")
 page.locator('[data-tx-quick=Transfer]').click();assert 'Bank Uji' in page.locator('#tx-list-mobile').inner_text();assert page.locator('#tx-list-mobile .tx-card').count()==1
 print('transfer both balances and transaction projection OK')
 # Add method from picker, then credit purchase.
 page.locator('[data-tx-quick=all]').click();page.locator('#btn-add-tx').click();page.locator('#tx-desc').fill('Pembelian kredit uji');page.locator('#tx-amount').fill('300000')
 page.locator('#tx-method + .cselect-trigger').click();page.locator('.picker-add').click();page.get_by_role('alertdialog').locator('input').fill('PayLater Uji');page.get_by_role('alertdialog').get_by_role('button',name='Tambah',exact=True).click()
 assert page.locator('#tx-method').input_value()=='PayLater Uji';assert page.locator('#tx-wallet').input_value()=='no-cash'
 page.locator('#form-tx button[type=submit]').click();assert page.evaluate('ArtaBaki.exportData().debts.length')==1
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==9000000
 page.evaluate("document.querySelector('[data-view=piutang]').click();document.querySelector('[data-debt-kind=utang]').click()")
 page.locator('#debt-list-mobile [data-action=pay-debt]').click();page.evaluate("document.getElementById('pay-credit-wallet').value='wallet-cash'");page.locator('#pay-credit-amount').fill('100000');page.locator('#pay-credit-form button[type=submit],#pay-credit-form button.btn-primary').click()
 assert page.evaluate('ArtaBaki.exportData().debts[0].paid')==100000
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==8900000
 print('inline method, credit purchase and repayment OK')
 # Split target with no automatic nominal, funded by actual wallet transfer.
 page.evaluate("document.querySelector('[data-view=anggaran]').click();document.getElementById('subtab-targets').click();document.getElementById('btn-targets-split').click()")
 assert page.locator('#sp-total').input_value()=='';assert page.locator('#sp-funding').is_visible()
 page.evaluate("()=>{document.getElementById('sp-source').value='wallet-cash';document.getElementById('sp-destination').value='wallet-bank'}")
 page.locator('#sp-total').fill('200000');page.locator('#btn-sp-apply').click()
 assert page.evaluate('ArtaBaki.exportData().targets.map(t=>t.saved)')==[100000,100000]
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==8700000
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-bank']")==1200000
 page.evaluate("document.getElementById('btn-add-target-card').click()")
 assert page.locator('#tg-color').count()==0;assert page.locator('#tg-icon option').count()==3
 page.locator('#form-target details summary').click();page.locator('#tg-icon + .cselect-trigger').click();page.locator('.picker-add').click();page.get_by_role('alertdialog').locator('input').fill('🚗');page.get_by_role('alertdialog').get_by_role('button',name='Tambah',exact=True).click()
 assert page.locator('#tg-icon').input_value()=='🚗';assert page.evaluate('ArtaBaki.exportData().targetIcons')==['🚗']
 page.locator('#btn-modal-close').click()
 print('funded split, zero initial amount, priority colors and custom icon OK')
 # Add wallet inline; cancel an allocation, and credit purchases from online orders.
 page.evaluate("document.querySelector('[data-view=transaksi]').click();document.getElementById('btn-add-tx').click()")
 page.locator('#tx-wallet + .cselect-trigger').click();page.locator('.picker-add').click();page.get_by_role('alertdialog').locator('input').fill('Dompet Uji Baru');page.get_by_role('alertdialog').get_by_role('button',name='Tambah',exact=True).click()
 assert page.evaluate("ArtaBaki.exportData().wallets.some(w=>w.name==='Dompet Uji Baru')")
 page.locator('#btn-modal-close').click();page.get_by_role('button',name='Buang perubahan',exact=True).click()
 page.evaluate("document.querySelector('[data-tx-quick=Transfer]').click()")
 page.locator('#tx-list-mobile .tx-card').filter(has_text='Bagi target:').locator('[data-action=cancel-transfer]').click()
 page.get_by_role('alertdialog').get_by_role('button',name='Batalkan transfer',exact=True).click()
 assert page.evaluate('ArtaBaki.exportData().targets.map(t=>t.saved)')==[0,0]
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==8900000
 page.evaluate("document.querySelector('[data-view=belanja]').click();document.getElementById('btn-add-order').click()")
 page.locator('#o-item').fill('Pesanan kredit uji');page.locator('#o-total').fill('150000')
 page.evaluate("()=>{const m=document.getElementById('o-method');m.value='PayLater Uji';m.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('o-scheme').value='Non-COD';document.getElementById('o-link').checked=false;}")
 assert page.locator('#o-wallet').input_value()=='no-cash'
 page.locator('#form-order button[type=submit]').click()
 assert page.evaluate('ArtaBaki.exportData().debts.length')==2
 assert page.evaluate("ArtaBaki.exportData().transactions.some(t=>t.desc.includes('Pesanan kredit uji')&&t.credit)")
 assert page.evaluate("ArtaBaki.walletBalances()['wallet-cash']")==8900000
 print('inline wallet, allocation reversal, credit order forced linkage OK')
 # About screen and layout.
 page.evaluate("document.getElementById('btn-about').click()")
 assert page.locator('.about-modern .about-hero').is_visible()
 for width in (320,390,768,1280):
  page.set_viewport_size({'width':width,'height':844})
  for theme in ('light','dark'):
   page.evaluate("t=>document.documentElement.dataset.theme=t",theme)
   dim=page.evaluate("()=>({w:document.querySelector('.modal-body').clientWidth,s:document.querySelector('.modal-body').scrollWidth})")
   assert dim['s']<=dim['w']+1,(width,theme,dim)
 assert not errors,errors
 print('about layout 8 checks OK; no uncaught JS errors')
 b.close()
