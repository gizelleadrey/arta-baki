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
  let client, pending, saved = JSON.parse(get('artabaki_token', sessionStorage) || 'null');
  let driveGranted = get('artabaki_drive_scope') === '1';

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    if (!configured) return;
    client = google.accounts.oauth2.initTokenClient({
      client_id: C.GOOGLE_CLIENT_ID, scope: C.GOOGLE_SCOPES,
      callback: r => {
        if (!pending) return;
        if (r.error) return pending.reject(new Error(r.error));
        driveGranted = google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file');
        localStorage.setItem('artabaki_drive_scope', driveGranted ? '1' : '0');
        saved = { t: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000, drive: driveGranted };
        sessionStorage.setItem('artabaki_token', JSON.stringify(saved));
        pending.resolve();
      },
      error_callback: e => pending.reject(new Error(e.type))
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
  function token(force) {
    if (!force && saved && Date.now() < saved.exp) return Promise.resolve();
    if (!client) return Promise.reject(new Error('Google belum termuat, coba lagi sebentar'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      client.requestAccessToken(force ? { prompt: 'select_account' } : {});
    });
  }

  async function api(url, method = 'GET', body) {
    const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + saved.t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) {
      if (res.status === 401) { saved = null; throw new Error('Sesi Google habis. Ketuk sekali lagi untuk menyambungkan ulang'); }
      throw new Error('Google menolak (' + res.status + ')');
    }
    return res.json();
  }

  async function findOrCreate() {
    const q = encodeURIComponent(`trashed=false and mimeType='application/vnd.google-apps.spreadsheet'`);
    const found = (await api(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id,name,appProperties)`)).files
      .find(f => (f.appProperties || {}).app !== 'arta-baki-snapshot' && ((f.appProperties || {}).app === C.SPREADSHEET_APP_TAG || (f.appProperties || {}).artabaki === '1' || f.name === C.SPREADSHEET_NAME));
    if (found) return { id: found.id, isNew: false };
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
    await token(force);
    driveGranted = !!(saved && saved.drive);
    const p = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    const file = driveGranted ? await findOrCreate() : { id: '', isNew: false };
    const k = n => `arta_baki_${p.sub}_${n}`;
    // Rev15A: data lama tanpa identitas tidak boleh otomatis diberikan ke akun baru.
    // Tetap simpan key lama agar pemilik dapat memulihkan sendiri melalui backup JSON.
    localStorage.setItem(k('profile'), JSON.stringify({ name: p.name, email: p.email, picture: p.picture }));
    if (file.id) localStorage.setItem(k('file'), file.id);
    else localStorage.removeItem(k('file'));
    if (!get(k('nick')) && p.given_name) localStorage.setItem(k('nick'), p.given_name);
    if (!file.isNew && !get(k('data'))) sessionStorage.setItem('artabaki_offer', '1');
    localStorage.setItem('artabaki_sub', p.sub);
    location.reload();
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
    <span class="gd-badge" id="gd-badge"></span>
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
  const status = m => {
    const stamp = get(key('stamp')), badge = document.getElementById('gd-badge');
    badge.textContent = driveGranted ? '✓ Terhubung' : 'Belum terhubung';
    badge.classList.toggle('off', !driveGranted);
    document.getElementById('gd-last').textContent = stamp ? new Date(stamp).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + new Date(stamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : 'Belum pernah';
    const p = document.getElementById('gd-status');
    p.textContent = String(m).startsWith('Terhubung') ? '' : m;
    p.hidden = !p.textContent;
  };
  const when = () => !driveGranted ? 'Belum diberi izin Drive · Data tetap tersimpan di perangkat ini.' : get(key('stamp')) ? 'Terhubung · Sinkron terakhir: ' + new Date(get(key('stamp'))).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Terhubung · Belum pernah disimpan';
  status(when());
  if (!driveGranted) { const warning=document.createElement('div'); warning.className='error-banner show'; warning.style.margin='12px 0'; warning.textContent='Izin Google Drive belum dicentang, sehingga sinkronisasi spreadsheet belum aktif. Data tetap tersimpan sementara di HP ini.'; document.querySelector('.app-main')?.prepend(warning); }
  const openLink=document.getElementById('gd-open-link'); if(fileId) openLink.href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(fileId)}`;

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
    const exp=data.transactions.filter(t=>t.type==='Pengeluaran'&&t.status==='Lunas'&&t.walletId!==null).reduce((a,t)=>a+t.amount,0);
    const initial=data.wallets.reduce((a,w)=>a+w.initial,0);
    const balance=Object.values(window.ArtaWallet.balances(data)).reduce((a,v)=>a+v,0);
    return {
      'Transaksi':[['Tanggal','Tipe','Kategori','Deskripsi','Metode','Nominal','Status'],...data.transactions.map(t=>[t.date,t.type,t.category,t.desc,t.method,t.amount,t.status])],
      'Utang & Piutang':[['ID','Jenis','Nama Pihak','Tanggal','Jatuh Tempo','Nominal','Terbayar','Sisa','Status','Dompet','Catatan'],...data.debts.map(d=>[d.id,d.jenis,d.name,d.date,d.dueDate||'',d.amount,d.paid,Math.max(0,d.amount-d.paid),d.lunas?'Lunas':'Aktif',d.wallet||'',d.desc])],
      'Belanja':[['Platform','Tanggal','Barang','Total','Status'],...data.onlineOrders.map(o=>[o.platform,o.date,o.item,o.total,o.status])],
      'Data':rows,
      'Ringkasan':[['ARTA BAKI — Ringkasan Keuangan'],['Terakhir disimpan',stamp],['Indikator','Nominal','Keterangan'],['Total Saldo Awal',initial,'Rupiah'],['Total Pemasukan (kas lunas)',inc,'Rupiah'],['Total Pengeluaran (kas lunas)',exp,'Rupiah'],['Saldo Saat Ini',balance,'Rupiah'],['Total Piutang Aktif',data.debts.filter(d=>d.jenis==='piutang'&&!d.lunas).reduce((a,d)=>a+Math.max(0,d.amount-d.paid),0),'Rupiah'],['Total Utang Aktif',data.debts.filter(d=>d.jenis==='utang'&&!d.lunas).reduce((a,d)=>a+Math.max(0,d.amount-d.paid),0),'Rupiah'],['Pesanan Aktif',data.onlineOrders.filter(o=>o.status!=='Diterima').length,'Pesanan']]
    };
  }
  function rememberRemote(stamp,hash) {
    try {localStorage.setItem(key('stamp'),stamp);localStorage.setItem(key('remote_hash'),hash);return true;} catch(e){return false;}
  }
  async function verifyAccount(){
    if(!driveGranted)throw new Error('Izin Drive belum aktif. Ketuk Berikan Izin Drive.');
    const account=await api('https://www.googleapis.com/oauth2/v3/userinfo');
    if(account.sub!==sub||get('artabaki_sub')!==sub)throw new Error('Akun Google berbeda. Gunakan Ganti Akun.');
  }
  async function save() {
    await verifyAccount();
    const data=app.exportData(), local=app.localFingerprint(), id=(await findOrCreate()).id;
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
    const marked=rememberRemote(stamp,await fingerprint(confirmed.raw));
    let formatted=true;try{await formatSpreadsheet(id,data);}catch(e){formatted=false;}
    status(when());app.toast(!marked?'Data tersimpan di Drive; status lokal gagal diperbarui.':!formatted?'Data tersimpan; format spreadsheet belum dirapikan.':'Tersimpan ke Drive dan snapshot JSON dibuat.');
  }
  async function load() {
    await verifyAccount();
    const id=(await findOrCreate()).id, local=app.localFingerprint();
    const remote=await readRemote(id);if(!remote.raw)return status('Belum ada data di Drive.');
    const data=JSON.parse(remote.raw);S.validate(data);
    if(!(await app.confirm('Ambil dari Drive?',`Data di HP ini akan diganti dengan ${summary(data)} dari Drive. Cadangan lokal sebelum pemulihan disimpan terlebih dahulu.`, 'Ambil')))return status(when());
    await verifyAccount();
    const latest=await readRemote(id);
    if(latest.raw!==remote.raw||latest.stamp!==remote.stamp||app.localFingerprint()!==local)throw new Error('Data berubah saat konfirmasi. Ulangi pemulihan.');
    localStorage.setItem(key('backup_before_drive_restore'),local);
    if(!app.importData(data))throw new Error('Data gagal disimpan secara lokal');
    const marked=rememberRemote(remote.stamp,await fingerprint(remote.raw));
    try{localStorage.setItem(key('onboard'),'1');}catch(e){}
    status(when());app.toast(marked?'Data diambil dari Drive':'Data dipulihkan; status sinkron lokal belum tersimpan.');
  }
  let busy=false;
  [['gd-save',save],['gd-load',load]].forEach(([btnId,job])=>{
    document.getElementById(btnId).addEventListener('click',()=>{
      if(busy)return;busy=true;const run=token(false);
      for(const id of ['gd-save','gd-load','gd-format','gd-grant'])document.getElementById(id).disabled=true;
      status('Memproses…');run.then(job).catch(e=>status(friendly(e))).finally(()=>{busy=false;for(const id of ['gd-save','gd-load','gd-format','gd-grant'])document.getElementById(id).disabled=false;});
    });
  });

  document.getElementById('gd-format').addEventListener('click', async()=>{ try { await token(false); await verifyAccount(); const id=(await findOrCreate()).id; await formatSpreadsheet(id,app.exportData()); app.toast('Format Spreadsheet dirapikan'); } catch(e) { status(e.message); } });

  document.getElementById('gd-grant').addEventListener('click', () => {
    if (!client) return app.toast('Google belum siap, coba lagi sebentar');
    pending = { resolve: async () => { try { driveGranted = !!saved.drive; if (!driveGranted) throw new Error('Izin Drive belum dicentang'); const file = await findOrCreate(); localStorage.setItem(key('file'), file.id); document.getElementById('gd-open-link').href = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(file.id)}`; document.querySelector('.error-banner.show')?.remove(); status(when()); app.toast('Izin Google Drive aktif'); } catch(e) { status(e.message); } }, reject: e => status(friendly(e)) };
    client.requestAccessToken({ prompt: 'consent', scope: C.GOOGLE_SCOPES });
  });

  const leave = () => {
    saved = null;
    sessionStorage.removeItem('artabaki_token');
    localStorage.removeItem('artabaki_sub');
    location.reload();
  };
  document.getElementById('auth-out').onclick = leave;
  document.getElementById('auth-switch').onclick = () => signIn(true).catch(e => app.toast(friendly(e)));

  // Perangkat baru: tawarkan data yang sudah ada di Drive
  if (get('artabaki_offer', sessionStorage)) {
    sessionStorage.removeItem('artabaki_offer');
    document.getElementById('gd-load').click();
  }
})();
