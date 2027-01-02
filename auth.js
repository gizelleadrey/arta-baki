/* Arta Baki: login Google, data per akun, sinkronisasi Google Drive */
(() => {
  const C = window.ARTA_BAKI_CONFIG || {}, app = window.ArtaBaki;
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const TABS = ['Ringkasan', 'Transaksi', 'Utang & Piutang', 'Belanja', 'Data'];
  const get = (k, s = localStorage) => { try { return s.getItem(k); } catch (e) { return null; } };
  const sub = get('artabaki_sub');
  const key = n => `arta_baki_${sub}_${n}`;
  const configured = C.GOOGLE_CLIENT_ID && !C.GOOGLE_CLIENT_ID.startsWith('ISI_');
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let client, pending, saved;
  try { saved = JSON.parse(get('artabaki_token', sessionStorage) || 'null'); } catch(e) { saved = null; }
  const A = window.ArtaAccount;
  let verified = false;
  const scopeKey = key('drive_scope');
  function clearSession() { saved=null; verified=false; try { sessionStorage.removeItem('artabaki_token'); } catch(e) {} }
  function rememberScope(value) { try { localStorage.setItem(scopeKey,value?'1':'0'); } catch(e) {} }
  function persistToken() { try { sessionStorage.setItem('artabaki_token', JSON.stringify(saved)); } catch(e) {} }
  function settle(error) { const p=pending; pending=null; if(p) error?p.reject(error):p.resolve(); }


  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    if (!configured) return;
    client = google.accounts.oauth2.initTokenClient({
      client_id: C.GOOGLE_CLIENT_ID, scope: C.GOOGLE_SCOPES,
      callback: r => {
        if (!pending) return;
        if (r.error) return settle(new Error(r.error));
        const granted = google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file');
        saved = { t: r.access_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000, drive: granted, sub: null };
        verified=false; settle();
      },
      error_callback: e => settle(new Error(e.type))
    });
  };
  script.onerror = () => { script.remove(); };
  document.head.appendChild(script);

  const friendly = e => ({
    popup_failed_to_open: 'Popup diblokir browser. Izinkan popup lalu coba lagi.',
    popup_closed: 'Login dibatalkan.',
    access_denied: 'Akses ditolak. Selama mode Testing, akunmu harus terdaftar sebagai Test User.',
    scope: 'Centang izin Google Drive agar data bisa disimpan.'
  }[e.message] || (navigator.onLine ? 'Gagal: ' + e.message : 'Koneksi terputus. Cek internetmu.'));

  // Dipanggil langsung dari ketukan agar popup tidak diblokir
  function token(mode = 'drive') {
    if (mode === 'drive' && A.hasDrive(saved, sub)) return Promise.resolve();
    if (!client) return Promise.reject(new Error('Google belum termuat, coba lagi sebentar'));
    if (pending) return Promise.reject(new Error('Proses Google masih berlangsung'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      const login = mode === 'login' || mode === 'switch';
      const options = login ? {scope:'openid email profile', include_granted_scopes:false, prompt:'select_account'} : {scope:C.GOOGLE_SCOPES, prompt:mode==='grant' || get(scopeKey)!=='1'?'consent':'', login_hint:profile.email || undefined};
      try { client.requestAccessToken(options); } catch(e) { settle(e); }
    });
  }

  async function api(url, method = 'GET', body) {
    const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + saved.t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) {
      if (res.status === 401) { clearSession(); throw new Error('Sesi Google habis. Sambungkan ulang Drive.'); }
      if (res.status === 403) { verified=false; throw new Error('Akses Google ditolak. Periksa izin atau kuota Drive.'); }
      throw new Error('Google menolak (' + res.status + ')');
    }
    return res.json();
  }

  async function findExistingFile() {
    const q=encodeURIComponent("trashed=false and mimeType='application/vnd.google-apps.spreadsheet'");
    const files=[];let pageToken='';
    do {
      const page=await api(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime&pageSize=100&fields=nextPageToken,files(id,name,appProperties)${pageToken?'&pageToken='+encodeURIComponent(pageToken):''}`);
      files.push(...(page.files||[])); pageToken=page.nextPageToken||'';
    } while(pageToken);
    const matches=files.filter(f=>(f.appProperties||{}).app!=='arta-baki-snapshot'&&((f.appProperties||{}).app===C.SPREADSHEET_APP_TAG||(f.appProperties||{}).artabaki==='1'||f.name===C.SPREADSHEET_NAME));
    return matches.find(f=>f.id===get(key('file')))||matches[0];
  }
  async function findOrCreate(create=true) {
    const found = await findExistingFile();
    if (found) return { id: found.id, isNew: false };
    if (!create) return { id: '', isNew: false };
    const f = await api(SHEETS, 'POST', { properties: { title: C.SPREADSHEET_NAME }, sheets: TABS.map((title, index) => ({ properties: { title, index, gridProperties: { hideGridlines: title === 'Ringkasan' } } })) });
    await api(`https://www.googleapis.com/drive/v3/files/${f.spreadsheetId}`, 'PATCH', { appProperties: { app: C.SPREADSHEET_APP_TAG } });
    return { id: f.spreadsheetId, isNew: true };
  }

  async function ensureSheetLayout(id) {
    const meta = await api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title),sheets.bandedRanges`);
    const sheets = meta.sheets || [];
    const requests = [];
    const byTitle = new Map(sheets.map(x => [x.properties.title, x.properties.sheetId]));
    if (byTitle.has('Piutang') && !byTitle.has('Utang & Piutang')) requests.push({ updateSheetProperties: { properties: { sheetId: byTitle.get('Piutang'), title: 'Utang & Piutang' }, fields: 'title' } });
    const desired = ['Ringkasan','Transaksi','Utang & Piutang','Belanja','Data'];
    desired.forEach((title, index) => { if (!byTitle.has(title) && !(title === 'Utang & Piutang' && byTitle.has('Piutang'))) requests.push({ addSheet: { properties: { title, index, gridProperties: { hideGridlines: title === 'Ringkasan' } } } }); });
    if (byTitle.has('Ringkasan')) requests.push({ updateSheetProperties: { properties: { sheetId: byTitle.get('Ringkasan'), index: 0, gridProperties: { hideGridlines: true } }, fields: 'index,gridProperties.hideGridlines' } });
    if (requests.length) await api(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests });
    const fresh = await api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
    return Object.fromEntries((fresh.sheets || []).map(x => [x.properties.title, x.properties.sheetId]));
  }

  async function formatSpreadsheet(id, data) {
    const ids = await ensureSheetLayout(id);
    const req = [];
    const meta = await api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title),sheets.bandedRanges,sheets.conditionalFormats`);
    const alreadyBanded = new Set((meta.sheets || []).filter(x => (x.bandedRanges || []).length).map(x => x.properties.title));
    const alreadyConditional = new Set((meta.sheets || []).filter(x => (x.conditionalFormats || []).length).map(x => x.properties.title));
    const burgundy = {red:0.42,green:0.11,blue:0.21}, ivory = {red:0.98,green:0.96,blue:0.94}, champagne = {red:0.91,green:0.85,blue:0.76}, white = {red:1,green:1,blue:1}, border = {red:0.90,green:0.87,blue:0.84};
    const header = (sheetId, cols, rows=1) => {
      req.push({ repeatCell: { range: { sheetId, startRowIndex:0,endRowIndex:rows,startColumnIndex:0,endColumnIndex:cols }, cell: { userEnteredFormat: { backgroundColor:burgundy, textFormat:{foregroundColor:white,bold:true,fontSize:10}, verticalAlignment:'MIDDLE',horizontalAlignment:'CENTER' } }, fields:'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment)' } });
      req.push({ updateDimensionProperties:{range:{sheetId,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:38},fields:'pixelSize'} });
    };
    ['Transaksi','Utang & Piutang','Belanja'].forEach(name=>{ if(ids[name]!=null) { const cols=name==='Transaksi'?7:name==='Belanja'?5:11; const sid=ids[name]; header(sid,cols); req.push({ updateSheetProperties:{properties:{sheetId:sid,gridProperties:{frozenRowCount:1}},fields:'gridProperties.frozenRowCount'} }); req.push({ updateDimensionProperties:{range:{sheetId:sid,dimension:'COLUMNS',startIndex:0,endIndex:cols},properties:{pixelSize:155},fields:'pixelSize'} }); req.push({ setBasicFilter:{filter:{range:{sheetId:sid,startRowIndex:0,startColumnIndex:0,endColumnIndex:cols}}} }); if(!alreadyBanded.has(name)) req.push({ addBanding:{bandedRange:{range:{sheetId:sid,startRowIndex:0,startColumnIndex:0,endColumnIndex:cols},rowProperties:{headerColor:burgundy,firstBandColor:white,secondBandColor:ivory}}} }); req.push({ updateBorders:{range:{sheetId:sid,startRowIndex:0,endRowIndex:500,startColumnIndex:0,endColumnIndex:cols},innerHorizontal:{style:'SOLID',color:border},innerVertical:{style:'SOLID',color:border},bottom:{style:'SOLID',color:border},top:{style:'SOLID',color:border},left:{style:'SOLID',color:border},right:{style:'SOLID',color:border}} });
      if(name==='Transaksi'){ req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:0,endColumnIndex:1},cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd mmm yyyy'}}},fields:'userEnteredFormat.numberFormat'}}); req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:5,endColumnIndex:6},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'\"Rp\"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}}); }
      if(name==='Belanja'){ req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:1,endColumnIndex:2},cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd mmm yyyy'}}},fields:'userEnteredFormat.numberFormat'}}); req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:3,endColumnIndex:4},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'\"Rp\"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}}); }
      if(name==='Utang & Piutang'){
        req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:3,endColumnIndex:5},cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd mmm yyyy'}}},fields:'userEnteredFormat.numberFormat'}});
        req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:5,endColumnIndex:8},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'"Rp"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}});
      }
      if(!alreadyConditional.has(name)){ const positive={backgroundColor:{red:0.90,green:0.94,blue:0.92},textFormat:{foregroundColor:{red:0.18,green:0.42,blue:0.31}}}; const warning={backgroundColor:{red:0.98,green:0.95,blue:0.88},textFormat:{foregroundColor:{red:0.57,green:0.38,blue:0.10}}}; const negative={backgroundColor:{red:0.96,green:0.91,blue:0.92},textFormat:{foregroundColor:burgundy}}; const statusCol=name==='Transaksi'?6:name==='Belanja'?4:8; req.push({addConditionalFormatRule:{rule:{ranges:[{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:statusCol,endColumnIndex:statusCol+1}],booleanRule:{condition:{type:'TEXT_CONTAINS',values:[{userEnteredValue:'Lunas'}]},format:positive}},index:0}}); req.push({addConditionalFormatRule:{rule:{ranges:[{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:statusCol,endColumnIndex:statusCol+1}],booleanRule:{condition:{type:'TEXT_CONTAINS',values:[{userEnteredValue:'Aktif'}]},format:warning}},index:1}}); req.push({addConditionalFormatRule:{rule:{ranges:[{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:statusCol,endColumnIndex:statusCol+1}],booleanRule:{condition:{type:'TEXT_CONTAINS',values:[{userEnteredValue:'Lewat Tempo'}]},format:negative}},index:2}}); }
    } });
    if(ids['Ringkasan']!=null) {
      const sid=ids['Ringkasan'];
      req.push({updateSheetProperties:{properties:{sheetId:sid,gridProperties:{hideGridlines:true}},fields:'gridProperties.hideGridlines'}});
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:4},cell:{userEnteredFormat:{backgroundColor:burgundy,textFormat:{foregroundColor:white,bold:true,fontSize:16},verticalAlignment:'MIDDLE'}},fields:'userEnteredFormat'}});
      req.push({updateDimensionProperties:{range:{sheetId:sid,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:52},fields:'pixelSize'}});
      req.push({updateDimensionProperties:{range:{sheetId:sid,dimension:'COLUMNS',startIndex:0,endIndex:4},properties:{pixelSize:190},fields:'pixelSize'}});
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:2,endRowIndex:9,startColumnIndex:0,endColumnIndex:2},cell:{userEnteredFormat:{backgroundColor:ivory,textFormat:{bold:true,foregroundColor:burgundy},padding:{top:10,bottom:10,left:12,right:12}}},fields:'userEnteredFormat'}});
    }
    if(ids['Ringkasan']!=null) {
      const sid=ids['Ringkasan'];
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:3,endRowIndex:9,startColumnIndex:1,endColumnIndex:2},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'\"Rp\"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}});
    }
    if(ids['Data']!=null) {
      const sid=ids['Data'];
      const sectionRows=[0, data.wallets.length+1, data.wallets.length+data.categoriesExpense.length+3, data.wallets.length+data.categoriesExpense.length+data.categoriesIncome.length+5];
      sectionRows.forEach(r=>req.push({repeatCell:{range:{sheetId:sid,startRowIndex:r,endRowIndex:r+1,startColumnIndex:3,endColumnIndex:5},cell:{userEnteredFormat:{backgroundColor:burgundy,textFormat:{foregroundColor:white,bold:true},verticalAlignment:'MIDDLE'}},fields:'userEnteredFormat'}}));
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:4,endColumnIndex:5},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'\"Rp\"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}});
    }
    if(ids['Utang & Piutang']!=null) {
      const sid=ids['Utang & Piutang'];
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:5,endColumnIndex:8},cell:{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'"Rp"#,##0'},horizontalAlignment:'RIGHT'}},fields:'userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment'}});
      req.push({repeatCell:{range:{sheetId:sid,startRowIndex:1,endRowIndex:500,startColumnIndex:3,endColumnIndex:5},cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd mmm yyyy'}}},fields:'userEnteredFormat.numberFormat'}});
    }
    if(req.length) await api(`${SHEETS}/${id}:batchUpdate`,'POST',{requests:req});
    return ids;
  }

  async function signIn(force) {
    const previous=saved, previousVerified=verified;
    try {
      await token(force?'switch':'login');
      const p = await api('https://www.googleapis.com/oauth2/v3/userinfo');
      if (!p.sub) throw new Error('Identitas Google tidak tersedia');
      const k = n => `arta_baki_${p.sub}_${n}`;
      localStorage.setItem(k('profile'), JSON.stringify({ name: p.name, email: p.email, picture: p.picture }));
      if (!get(k('nick')) && p.given_name) localStorage.setItem(k('nick'), p.given_name);
      // Login identitas tidak memberi izin atau membuat spreadsheet Drive.
      saved.sub=p.sub; saved.drive=false; persistToken();
      localStorage.setItem('artabaki_sub', p.sub);
      location.reload();
    } catch(e) { saved=previous; verified=previousVerified; persistToken(); throw e; }
  }

  function loginScreen() {
    const box = document.createElement('main');
    box.id = 'login-screen';
    box.innerHTML = `<svg class="wave top" viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path fill="#dfb8c3" opacity=".7" d="M0 0H330C190 40 90 80 0 175Z"/><path fill="#92224a" d="M0 0H300C190 35 90 80 0 140Z"/><path fill="#63142f" d="M0 0H240C160 35 80 70 0 100Z"/></svg><svg class="wave bottom" viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path fill="#dfb8c3" opacity=".7" d="M0 0H330C190 40 90 80 0 175Z"/><path fill="#92224a" d="M0 0H300C190 35 90 80 0 140Z"/><path fill="#63142f" d="M0 0H240C160 35 80 70 0 100Z"/></svg><div class="login-box">
      <div class="login-brand">
        <img class="login-logo" src="./icons/icon-192.png" alt="Logo Arta Baki" width="116" height="116">
        <h1>Arta Baki</h1>
        <p class="login-tagline">Catat artamu, jaga bakimu.</p>
      </div>
      <button type="button" class="login-google-btn" id="login-btn">
        <svg class="google-logo" viewBox="0 0 48 48" width="21" height="21" aria-hidden="true">
          <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/>
          <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/>
          <path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8z"/>
          <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12z"/>
        </svg>
        <span class="login-btn-label">Masuk dengan Google</span>
      </button>
      <p class="login-status" id="login-msg" role="status" aria-live="polite" ${configured ? 'hidden' : ''}>${configured ? '' : 'Konfigurasi belum lengkap: isi GOOGLE_CLIENT_ID di config.js.'}</p>
      <div class="login-trust"><svg class="shield" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d='M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM8.5 12l2.5 2.5 4.5-5'/></svg><span>Hanya mengakses spreadsheet buatan Arta Baki. File Drive lain tetap aman.</span></div>
      <nav class="login-links"><a href="/privasi.html">Kebijakan Privasi</a><a href="/syarat.html">Syarat &amp; Ketentuan</a></nav>
    </div>`;
    document.body.appendChild(box);
    const btn = box.querySelector('#login-btn');
    btn.disabled = !configured;
    btn.onclick = () => {
      const msg = box.querySelector('#login-msg');
      // Status hanya ditampilkan sebagai respons terhadap percobaan login,
      // tidak pernah dipulihkan dari penyimpanan saat halaman pertama dibuka.
      msg.textContent = '';
      msg.hidden = true;
      const run = signIn(false);
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.innerHTML = '<span class="login-spinner" aria-hidden="true"></span><span class="login-btn-label">Menghubungkan…</span>';
      run.catch(e => {
        msg.textContent = friendly(e);
        msg.hidden = false;
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
        btn.innerHTML = `<svg class="google-logo" viewBox="0 0 48 48" width="21" height="21" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12z"/></svg><span class="login-btn-label">Masuk dengan Google</span>`;
      });
    };
  }
  if (!sub) return loginScreen();

  const nick = document.getElementById('nick-input');
  if (!app || !nick) return;
  const profile = JSON.parse(get(key('profile')) || '{}');
  const fileId = get(key('file'));
  nick.closest('.card').querySelector('h3').insertAdjacentHTML('afterend', `<div style="display:flex; gap:12px; align-items:center; margin-bottom:12px">
    ${profile.picture ? `<img src="${esc(profile.picture)}" alt="" referrerpolicy="no-referrer" width="48" height="48" style="border-radius:50%">` : ''}
    <div style="min-width:0; overflow-wrap:anywhere"><strong>${esc(profile.name)}</strong><div class="text-muted">${esc(profile.email)}</div></div></div>`);
  nick.closest('.card').insertAdjacentHTML('beforeend', `<div class="profile-actions"><button type="button" class="btn btn-outline" id="auth-switch">Ganti Akun</button><button type="button" class="btn btn-danger-outline" id="auth-out">Keluar</button></div>`);
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `<div class="gd-head"><svg class="gd-logo" viewBox="0 0 24 22" aria-hidden="true"><path fill="#1ea362" d="M8 1 0 15l4 6 8-14z"/><path fill="#fbbc04" d="M8 1h8l8 14h-8z"/><path fill="#4285f4" d="M8 15h16l-4 6H4z"/></svg><h2>Sinkronisasi Google Drive</h2></div>
    <button type="button" class="gd-badge off" id="gd-badge" aria-label="Periksa atau sambungkan Google Drive"><span class="gd-indicator" aria-hidden="true"></span><span id="gd-badge-label"></span></button>
    <div class="gd-last"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg><div><small>Sinkronisasi terakhir</small><strong id="gd-last"></strong></div></div>
    <p class="text-muted" id="gd-status" role="status"></p>
    <a class="gd-open" id="gd-open-link" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg><span>Buka Spreadsheet</span><b aria-hidden="true">›</b></a>
    <div class="set-group gd-main"><button type="button" class="btn btn-primary" id="gd-save"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10a4 4 0 0 1-1 8"/><path d="M12 20v-8M9 15l3-3 3 3"/></svg>Simpan ke Drive</button><button type="button" class="btn btn-outline" id="gd-load"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10a4 4 0 0 1-1 8"/><path d="M12 12v8M9 17l3 3 3-3"/></svg>Ambil dari Drive</button></div>
    <div class="set-group"><div class="set-label">Tindakan lainnya</div><div class="set-grid"><button type="button" class="btn btn-outline gd-extra" id="gd-grant"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM8.5 12l2.5 2.5 4.5-5"/></svg>Berikan Izin Drive</button><button type="button" class="btn btn-outline gd-extra" id="gd-format"><svg class="g-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 10v10"/></svg>Rapikan Format Sheet</button></div></div>`;
  nick.closest('.card').after(card);
  // Profil dan sinkronisasi selalu menjadi dua bagian pertama di Pengaturan.
  const settingsStack = document.querySelector('#view-atur .stack-lg');
  if (settingsStack) {
    settingsStack.insertBefore(card, settingsStack.firstElementChild);
    settingsStack.insertBefore(nick.closest('.card'), card);
  }
  let busy=false, leaving=false, phase='', lastError='', notice='';
  const controls=['gd-save','gd-load','gd-format','gd-grant','gd-badge','auth-out','auth-switch'];
  const openLink=document.getElementById('gd-open-link');
  function setFile(id) {
    localStorage.setItem(key('file'),id);
    openLink.href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}`;
    openLink.hidden=false;
  }
  if(fileId) openLink.href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(fileId)}`;
  else openLink.hidden=true;
  const when = () => '';
  function status(message) { if(message!==undefined) notice=message; paint(); }
  function paint() {
    const state=A.driveState({online:navigator.onLine,phase,error:lastError,verified,valid:A.hasDrive(saved,sub),hadPermission:get(scopeKey)==='1',hasFile:!!get(key('file'))});
    const badge=document.getElementById('gd-badge');
    document.getElementById('gd-badge-label').textContent=state.label;
    badge.dataset.state=state.kind;
    badge.classList.toggle('off',state.kind!=='connected');
    badge.setAttribute('aria-busy',String(!!phase));
    badge.title=state.kind==='connected'?'Ketuk untuk memeriksa koneksi':'Ketuk untuk menyambungkan atau memeriksa kembali';
    controls.forEach(id=>{document.getElementById(id).disabled=busy||leaving;});
    const stamp=get(key('stamp')), date=new Date(stamp||'');
    document.getElementById('gd-last').textContent=Number.isFinite(date.getTime())?date.toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'})+' · '+date.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}):'Belum pernah';
    const p=document.getElementById('gd-status');
    p.textContent=phase||state.kind==='offline'||state.kind==='pending'||state.kind==='off'?state.detail:notice||state.detail; p.hidden=!p.textContent;
  }
  window.addEventListener('online',()=>{verified=false;notice='';lastError='';paint();});
  window.addEventListener('offline',()=>{verified=false;notice='';lastError='';paint();});
  window.addEventListener('focus',()=>paint());
  setInterval(()=>{if(!document.hidden&&!busy)paint();},30000);
  paint();

  const summary = d => `${d.transactions.length} transaksi, ${d.debts.length} piutang, ${d.onlineOrders.length} pesanan`;
  const S = window.ArtaSafety;
  async function readRemote(id) {
    const r = await api(`${SHEETS}/${id}/values/Data!A:B?valueRenderOption=UNFORMATTED_VALUE`);
    const rows = r.values || [];
    return { raw: rows.map(v => v[0] || '').join(''), stamp: String(rows[0]?.[1] || '') };
  }
  async function fingerprint(text) {
    const h = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,'0')).join('');
  }
  async function saveSnapshot(data, stamp) {
    const boundary = 'arta_'+crypto.randomUUID();
    const meta = {name:`Arta Baki - Snapshot ${stamp.replace(/:/g,'-')}.json`,mimeType:'application/json',appProperties:{app:'arta-baki-snapshot'}};
    const envelope={format:'arta-baki-global-backup',schemaVersion:2,appVersion:C.APP_VERSION,ownerSub:sub,createdAt:stamp,modules:['transactions','wallets','transfers','categoriesExpense','archivedExpenseCategories','categoriesIncome','paymentMethods','budgets','monthlyBudgets','targets','debts','debtRows','onlineOrders','orderIds','pendingDeletes','lastSyncedAt','lastSyncAction'],state:data,preferences:{}};
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(envelope)}\r\n--${boundary}--`;
    const r=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{Authorization:'Bearer '+saved.t,'Content-Type':'multipart/related; boundary='+boundary},body});
    if(!r.ok||!(await r.json()).id)throw new Error('Snapshot Drive gagal; spreadsheet tidak ditimpa.');
  }
  function tables(data,stamp) {
    const chunks = JSON.stringify(data).match(/[\s\S]{1,40000}/g);
    const refs = [['Saldo Awal Dompet','Nominal'], ...data.wallets.map(w=>[w.name,w.initial]), [''], ['Kategori Pengeluaran'], ...data.categoriesExpense.map(v=>[v]), [''], ['Kategori Pemasukan'], ...data.categoriesIncome.map(v=>[v]), [''], ['Metode Bayar'], ...data.paymentMethods.map(v=>[v])];
    const rows = Array.from({length:Math.max(chunks.length,refs.length)},(_,i)=>[chunks[i]??null,i===0?stamp:null,null,...(refs[i]||[])]);
    const inc=data.transactions.filter(t=>t.type==='Pemasukan'&&t.status==='Lunas'&&t.walletId!==null).reduce((a,t)=>a+t.amount,0);
    const exp=data.transactions.filter(t=>['Pengeluaran','Pelunasan Kredit'].includes(t.type)&&t.status==='Lunas'&&t.walletId!==null).reduce((a,t)=>a+t.amount,0);
    const initial=data.wallets.reduce((a,w)=>a+w.initial,0);
    const balance=Object.values(window.ArtaWallet.balances(data)).reduce((a,v)=>a+v,0);
    return {
      'Transaksi':[['Tanggal','Tipe','Kategori','Deskripsi','Metode','Nominal','Status'],...window.ArtaLedger.rows(data).map(t=>[t.date,t.type,t.category,t.transfer&&t.note?t.desc+' · '+t.note:t.desc,t.method,t.amount,t.status])],
      'Utang & Piutang':[['ID','Jenis','Nama Pihak','Tanggal','Jatuh Tempo','Nominal','Terbayar','Sisa','Status','Dompet','Catatan'],...data.debts.map(d=>[d.id,d.jenis,d.name,d.date,d.dueDate||'',d.amount,d.paid,Math.max(0,d.amount-d.paid),d.lunas?'Lunas':'Aktif',d.wallet||'',d.desc])],
      'Belanja':[['Platform','Tanggal','Barang','Total','Status'],...data.onlineOrders.map(o=>[o.platform,o.date,o.item,o.total,o.status])],
      'Data':rows,
      'Ringkasan':[['ARTA BAKI — Ringkasan Keuangan'],['Terakhir disimpan',stamp],['Indikator','Nominal','Keterangan'],['Total Saldo Awal',initial,'Rupiah'],['Total Pemasukan (kas lunas)',inc,'Rupiah'],['Total Keluar Kas (termasuk pelunasan kredit)',exp,'Rupiah'],['Saldo Saat Ini',balance,'Rupiah'],['Total Piutang Aktif',data.debts.filter(d=>d.jenis==='piutang'&&!d.lunas).reduce((a,d)=>a+Math.max(0,d.amount-d.paid),0),'Rupiah'],['Total Utang Aktif',data.debts.filter(d=>d.jenis==='utang'&&!d.lunas).reduce((a,d)=>a+Math.max(0,d.amount-d.paid),0),'Rupiah'],['Pesanan Aktif',data.onlineOrders.filter(o=>o.status!=='Diterima').length,'Pesanan'],['Pengeluaran (termasuk pembelian kredit, tanpa pelunasan)',data.transactions.filter(t=>t.type==='Pengeluaran'&&t.status==='Lunas').reduce((a,t)=>a+t.amount,0),'Rupiah'],['Pelunasan Kredit',data.transactions.filter(t=>t.type==='Pelunasan Kredit').reduce((a,t)=>a+t.amount,0),'Rupiah']]
    };
  }
  function rememberRemote(stamp,hash,localHash) {
    try {localStorage.setItem(key('stamp'),stamp);localStorage.setItem(key('remote_hash'),hash);localStorage.setItem(key('backup_local_hash'),localHash);return true;} catch(e){return false;}
  }
  async function verifyAccount(){
    if(!saved || !saved.drive || Date.now()>=saved.exp){clearSession();rememberScope(false);throw new Error('Izin Drive belum aktif. Ketuk Berikan Izin Drive.');}
    const account=await api('https://www.googleapis.com/oauth2/v3/userinfo');
    if(account.sub!==sub||get('artabaki_sub')!==sub){clearSession();throw new Error('Akun Google berbeda. Gunakan Ganti Akun.');}
    saved.sub=sub; rememberScope(true); persistToken();
  }
  async function save() {
    await verifyAccount();
    const data=app.exportData(), local=app.localFingerprint(), id=(await findOrCreate()).id; setFile(id); verified=true;
    S.validate(data,{complete:true});
    await ensureSheetLayout(id);
    const remote=await readRemote(id), hash=await fingerprint(remote.raw);
    S.checkVersion(remote.stamp,get(key('stamp')));
    if(remote.raw && ((!remote.stamp && !get(key('remote_hash'))) || (get(key('remote_hash')) && hash!==get(key('remote_hash')))))throw new Error('Isi Drive berubah atau tidak memiliki versi. Ambil data Drive dahulu.');
    if(!(await app.confirm('Simpan ke Drive?',`Cadangan ${summary(data)} akan dibuat sebagai snapshot JSON di Drive, lalu spreadsheet diperbarui.`, 'Simpan')))return status(when());
    if(app.localFingerprint()!==local)throw new Error('Data lokal berubah. Ulangi penyimpanan.');
    const stamp=new Date().toISOString();
    const meta=await api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`);
    const requests=S.sheetRequests(meta.sheets.map(x=>x.properties),tables(data,stamp));
    await saveSnapshot(data,stamp);
    await verifyAccount();
    const latest=await readRemote(id);
    if(latest.stamp!==remote.stamp||latest.raw!==remote.raw||app.localFingerprint()!==local)throw new Error('Data berubah saat proses simpan. Snapshot tersedia di Drive; spreadsheet tidak ditimpa.');
    await api(`${SHEETS}/${id}:batchUpdate`,'POST',{requests});
    const confirmed=await readRemote(id);
    if(confirmed.stamp!==stamp||confirmed.raw!==JSON.stringify(data))throw new Error('Versi Drive tidak dapat dipastikan. Snapshot JSON tersimpan; periksa sebelum mencoba lagi.');
    const marked=rememberRemote(stamp,await fingerprint(confirmed.raw),await fingerprint(local));
    let formatted=true;try{await formatSpreadsheet(id,data);}catch(e){formatted=false;}
    status(!marked?'Cadangan berhasil, status lokal gagal disimpan.':!formatted?'Cadangan berhasil, format belum dirapikan.':'Cadangan dan snapshot berhasil disimpan.');app.toast(!marked?'Data tersimpan di Drive; status lokal gagal diperbarui.':!formatted?'Data tersimpan; format spreadsheet belum dirapikan.':'Tersimpan ke Drive dan snapshot JSON dibuat.');
  }
  async function load() {
    await verifyAccount();
    const id=(await findOrCreate(false)).id, local=app.localFingerprint(); verified=true; if(!id)return status('Belum ada cadangan di Drive.'); setFile(id);
    const remote=await readRemote(id);if(!remote.raw)return status('Belum ada data di Drive.');
    const data=JSON.parse(remote.raw);S.validate(data);
    if(!(await app.confirm('Ambil dari Drive?',`Data di HP ini akan diganti dengan ${summary(data)} dari Drive. Cadangan lokal sebelum pemulihan disimpan terlebih dahulu.`, 'Ambil')))return status(when());
    await verifyAccount();
    const latest=await readRemote(id);
    if(latest.raw!==remote.raw||latest.stamp!==remote.stamp||app.localFingerprint()!==local)throw new Error('Data berubah saat konfirmasi. Ulangi pemulihan.');
    localStorage.setItem(key('backup_before_drive_restore'),local);
    if(!app.importData(data))throw new Error('Data gagal disimpan secara lokal');
    const restoredLocal=app.localFingerprint();
    const marked=rememberRemote(remote.stamp,await fingerprint(remote.raw),await fingerprint(restoredLocal));
    try{localStorage.setItem(key('onboard'),'1');}catch(e){}
    status(marked?'Data berhasil dipulihkan dari Drive.':'Data dipulihkan, status lokal belum tersimpan.');app.toast(marked?'Data diambil dari Drive':'Data dipulihkan; status sinkron lokal belum tersimpan.');
  }
  async function connect() {
    await verifyAccount();
    // Verifikasi akses Drive aktual tanpa membuat file sebelum pengguna menyimpan.
    const match=await findExistingFile();
    if(match) setFile(match.id);
    else { localStorage.removeItem(key('file')); openLink.hidden=true; }
    verified=true;
    status(match?'Akses Google Drive berhasil diverifikasi.':'Izin aktif. Spreadsheet dibuat saat cadangan pertama.');
  }
  function runDrive(label, job, mode='drive') {
    if(busy||leaving)return;
    if(!navigator.onLine){notice='Tidak ada koneksi internet. Data tetap di perangkat.';paint();return;}
    busy=true;phase=label;lastError='';notice='';paint();
    // Popup OAuth dimulai pada ketukan pengguna, bukan dari timer.
    const run=token(mode);
    return run.then(job).catch(e=>{lastError=friendly(e);notice=lastError; if(!A.hasDrive(saved,sub))verified=false; app.toast(lastError);}).finally(()=>{busy=false;phase='';paint();});
  }
  document.getElementById('gd-save').onclick=()=>runDrive('Menyimpan…',save);
  document.getElementById('gd-load').onclick=()=>runDrive('Mengambil…',load);
  document.getElementById('gd-format').onclick=()=>runDrive('Merapikan…',async()=>{await verifyAccount();const id=get(key('file'));if(!id)throw new Error('Belum ada spreadsheet. Simpan ke Drive dahulu.');await formatSpreadsheet(id,app.exportData());verified=true;status('Format spreadsheet berhasil dirapikan.');});
  document.getElementById('gd-grant').onclick=()=>runDrive('Menghubungkan…',connect,'grant');
  document.getElementById('gd-badge').onclick=()=>runDrive('Memeriksa…',connect);
  // Sesi yang masih valid perlu diverifikasi di server; jangan membuka popup otomatis.
  if(A.hasDrive(saved,sub)&&navigator.onLine) runDrive('Memeriksa…',connect);
  async function confirmLeave(switching) {
    if(busy||leaving)return;
    leaving=true;paint();
    try {
      const before=app.localFingerprint();
      const hash=await fingerprint(before).catch(()=>null);
      const backed=A.backupMatches(hash,get(key('backup_local_hash'))||get(key('remote_hash')),get(key('stamp')));
      const text=backed?'Data saat ini cocok dengan cadangan Drive terakhir di perangkat ini.':'Ada data yang belum dapat dipastikan tercadangkan ke Drive. Sebaiknya cadangkan terlebih dahulu.';
      const ok=await app.confirm(switching?'Ganti akun Google?':'Keluar dari akun?',`${text}\n\nData lokal akun ini tetap tersimpan di browser, tetapi bisa hilang jika penyimpanan browser dibersihkan.`,switching?'Ganti akun':'Tetap keluar',{danger:true,backup:()=>document.getElementById('btn-export-json').click()});
      if(!ok)return;
      if(app.localFingerprint()!==before||get('artabaki_sub')!==sub){app.toast('Data atau akun berubah. Periksa kembali sebelum keluar.');return;}
      if(switching){await signIn(true);return;}
      clearSession();localStorage.removeItem('artabaki_drive_scope');localStorage.removeItem('artabaki_sub');location.reload();
    }catch(e){app.toast(friendly(e));}finally{leaving=false;paint();}
  }
  document.getElementById('auth-out').onclick=()=>confirmLeave(false);
  document.getElementById('auth-switch').onclick=()=>confirmLeave(true);
  window.addEventListener('storage',e=>{if(e.key==='artabaki_sub'&&get('artabaki_sub')!==sub){clearSession();location.reload();}});
  try {sessionStorage.removeItem('artabaki_offer');}catch(e){}
})();
