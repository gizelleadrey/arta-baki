/* Arta Baki: login Google, data per akun, sinkronisasi Google Drive */
(() => {
  const C = window.ARTA_BAKI_CONFIG || {}, app = window.ArtaBaki;
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const TABS = ['Ringkasan', 'Transaksi', 'Utang & Piutang', 'Belanja', 'Data'];
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const get = (k, s = localStorage) => { try { return s.getItem(k); } catch (e) { return null; } };
  const sub = get('artabaki_sub');
  const key = n => `arta_baki_${sub}_${n}`;
  const configured = C.GOOGLE_CLIENT_ID && !C.GOOGLE_CLIENT_ID.startsWith('ISI_');
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let client, pending, saved = null;
  try { saved = JSON.parse(get('artabaki_token', sessionStorage) || 'null'); } catch (e) { saved = null; }
  let driveGranted = !!(saved && saved.driveGranted && saved.t && Date.now() < saved.exp);

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    if (!configured) return;
    client = google.accounts.oauth2.initTokenClient({
      client_id: C.GOOGLE_CLIENT_ID,
      scope: C.GOOGLE_SCOPES || `openid email profile ${DRIVE_SCOPE}`,
      callback: r => {
        if (r.error) {
          if (pending) pending.reject(new Error(r.error));
          return;
        }
        driveGranted = !!(google.accounts.oauth2.hasGrantedAllScopes &&
          google.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE));
        saved = { t: r.access_token, exp: Date.now() + (Math.max(60, Number(r.expires_in) - 60)) * 1000, driveGranted };
        sessionStorage.setItem('artabaki_token', JSON.stringify(saved));
        if (pending) pending.resolve(driveGranted);
      },
      error_callback: e => { if (pending) pending.reject(new Error(e.type)); }
    });
  };
  script.onerror = () => { script.remove(); };
  document.head.appendChild(script);

  const friendly = e => ({
    popup_failed_to_open: 'Popup diblokir browser. Izinkan popup lalu coba lagi.',
    popup_closed: 'Login dibatalkan.',
    access_denied: 'Akses Google ditolak. Kamu bisa mencoba lagi.',
    scope: 'Izin Google Drive belum diberikan. Data tetap tersimpan di HP ini sampai izin diaktifkan.'
  }[e.message] || (navigator.onLine ? 'Gagal: ' + e.message : 'Koneksi terputus. Cek internetmu.'));

  // Dipanggil langsung dari ketukan agar popup OAuth tidak diblokir browser.
  function token(force) {
    if (!force && saved && saved.t && Date.now() < saved.exp) return Promise.resolve(!!saved.driveGranted);
    if (!client) return Promise.reject(new Error('Google belum termuat, coba lagi sebentar'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      client.requestAccessToken(force ? { prompt: 'consent' } : {});
    });
  }

  async function api(url, method = 'GET', body) {
    if (!saved || !saved.t) throw new Error('Sesi Google belum tersedia.');
    const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + saved.t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) {
      if (res.status === 401) { saved = null; driveGranted = false; sessionStorage.removeItem('artabaki_token'); throw new Error('Sesi Google habis. Ketuk sekali lagi untuk menyambungkan ulang'); }
      if (res.status === 403) throw new Error('Izin Google Drive belum aktif atau tidak mencukupi.');
      throw new Error('Google menolak (' + res.status + ')');
    }
    return res.json();
  }

  async function findOrCreate() {
    const q = encodeURIComponent(`trashed=false and mimeType='application/vnd.google-apps.spreadsheet'`);
    const found = (await api(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id,name,appProperties)`)).files
      .find(f => (f.appProperties || {}).app === C.SPREADSHEET_APP_TAG || (f.appProperties || {}).artabaki === '1' || f.name === C.SPREADSHEET_NAME);
    if (found) return { id: found.id, isNew: false };
    const f = await api(SHEETS, 'POST', { properties: { title: C.SPREADSHEET_NAME || 'Arta Baki - Data Keuangan' }, sheets: TABS.map(title => ({ properties: { title } })) });
    await api(`https://www.googleapis.com/drive/v3/files/${f.spreadsheetId}`, 'PATCH', { appProperties: { app: C.SPREADSHEET_APP_TAG || 'arta-baki' } });
    return { id: f.spreadsheetId, isNew: true };
  }

  async function formatSpreadsheet(id) {
    const meta = await api(`${SHEETS}/${id}?fields=sheets.properties`);
    const sheets = meta.sheets || [];
    const byTitle = title => sheets.find(x => x.properties.title === title);
    const requests = [];
    const summary = byTitle('Ringkasan');
    if (!summary) requests.push({ addSheet: { properties: { title: 'Ringkasan', gridProperties: { hideGridlines: true, rowCount: 24, columnCount: 8 } } } });
    const oldDebt = byTitle('Piutang');
    const newDebt = byTitle('Utang & Piutang');
    if (oldDebt && !newDebt) requests.push({ updateSheetProperties: { properties: { sheetId: oldDebt.properties.sheetId, title: 'Utang & Piutang' }, fields: 'title' } });
    if (!newDebt && !oldDebt) requests.push({ addSheet: { properties: { title: 'Utang & Piutang', gridProperties: { frozenRowCount: 1 } } } });
    if (requests.length) await api(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests });
    const latest = await api(`${SHEETS}/${id}?fields=sheets.properties,sheets.bandedRanges,sheets.conditionalFormats`);
    const sheetMeta = Object.fromEntries((latest.sheets || []).map(x => [x.properties.title, x]));
    const map = Object.fromEntries((latest.sheets || []).map(x => [x.properties.title, x.properties.sheetId]));
    const burgundy = { red: 0.4196, green: 0.1137, blue: 0.2078 };
    const ivory = { red: 0.9804, green: 0.9647, blue: 0.949 };
    const champagne = { red: 0.9098, green: 0.8471, blue: 0.7647 };
    const req = [];
    ['Ringkasan','Transaksi','Utang & Piutang','Belanja','Data'].forEach((title, index) => {
      if (map[title] != null) req.push({ updateSheetProperties: { properties: { sheetId: map[title], index }, fields: 'index' } });
    });
    const headers = {
      'Transaksi': ['Tanggal','Tipe','Kategori','Deskripsi','Metode','Nominal','Status'],
      'Utang & Piutang': ['ID','Jenis','Nama Pihak','Tanggal','Jatuh Tempo','Nominal','Terbayar','Sisa','Status','Dompet','Catatan'],
      'Belanja': ['Platform','Tanggal','Barang','Total','Status']
    };
    Object.entries(headers).forEach(([title, values]) => {
      const sid = map[title]; if (sid == null) return;
      req.push({ updateSheetProperties: { properties: { sheetId: sid, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } });
      req.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: {
        backgroundColor: burgundy, horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE',
        textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 10 }
      } }, fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)' } });
      req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 38 }, fields: 'pixelSize' } });
      req.push({ setBasicFilter: { filter: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1000, startColumnIndex: 0, endColumnIndex: values.length } } } });
      if (!(sheetMeta[title].bandedRanges || []).length) req.push({ addBanding: { bandedRange: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1000, startColumnIndex: 0, endColumnIndex: values.length }, rowProperties: {
        headerColor: burgundy, firstBandColor: { red: 1, green: 1, blue: 1 }, secondBandColor: ivory
      } } } });
      values.forEach((_, i) => req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: [125,110,170,220,150,130,130,130,120,150,220][i] || 140 }, fields: 'pixelSize' } }));
      const moneyCols = title === 'Transaksi' ? [5] : title === 'Utang & Piutang' ? [5,6,7] : [3];
      moneyCols.forEach(col => req.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp"#,##0' }, horizontalAlignment: 'RIGHT' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } }));
      const dateCols = title === 'Transaksi' ? [0] : title === 'Utang & Piutang' ? [3,4] : [1];
      dateCols.forEach(col => req.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd mmm yyyy' } } }, fields: 'userEnteredFormat.numberFormat' } }));
    });
    const sid = map['Ringkasan'];
    if (sid != null) {
      req.push({ updateSheetProperties: { properties: { sheetId: sid, gridProperties: { hideGridlines: true } }, fields: 'gridProperties.hideGridlines' } });
      req.push({ mergeCells: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } }, { mergeCells: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } });
      req.push({ updateCells: { range: { sheetId: sid, startRowIndex: 0, startColumnIndex: 0 }, rows: [
        { values: [{ userEnteredValue: { stringValue: 'ARTA BAKI — Ringkasan Keuangan' }, userEnteredFormat: { backgroundColor: burgundy, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 16 }, verticalAlignment: 'MIDDLE' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Catat artamu, jaga bakimu.' }, userEnteredFormat: { backgroundColor: burgundy, textFormat: { foregroundColor: champagne, italic: true, fontSize: 10 } } }] },
        { values: [{ userEnteredValue: { stringValue: 'Total Saldo Awal' } }, { userEnteredValue: { formulaValue: "=SUM(Data!E:E)" } }] },
        { values: [{ userEnteredValue: { stringValue: 'Total Pemasukan' } }, { userEnteredValue: { formulaValue: '=SUMIFS(Transaksi!F:F,Transaksi!B:B,"Pemasukan",Transaksi!G:G,"Lunas")' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Total Pengeluaran' } }, { userEnteredValue: { formulaValue: '=SUMIFS(Transaksi!F:F,Transaksi!B:B,"Pengeluaran",Transaksi!G:G,"Lunas")' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Saldo Saat Ini' } }, { userEnteredValue: { formulaValue: '=B3+B4-B5' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Total Piutang Aktif' } }, { userEnteredValue: { formulaValue: '=SUMIFS(\'Utang & Piutang\'!H:H,\'Utang & Piutang\'!B:B,"piutang")' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Total Utang Aktif' } }, { userEnteredValue: { formulaValue: '=SUMIFS(\'Utang & Piutang\'!H:H,\'Utang & Piutang\'!B:B,"utang")' } }] },
        { values: [{ userEnteredValue: { stringValue: 'Pesanan Aktif' } }, { userEnteredValue: { formulaValue: '=COUNTIF(Belanja!E:E,"Belum diterima")+COUNTIF(Belanja!E:E,"COD")' } }] }
      ], fields: 'userEnteredValue,userEnteredFormat' } });
      req.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 2, endRowIndex: 9, startColumnIndex: 0, endColumnIndex: 2 }, cell: { userEnteredFormat: { backgroundColor: ivory, textFormat: { foregroundColor: burgundy, bold: true }, padding: { top: 8, bottom: 8, left: 10, right: 10 } } }, fields: 'userEnteredFormat' } });
      req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 2 }, properties: { pixelSize: 220 }, fields: 'pixelSize' } });
      req.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 2, endRowIndex: 8, startColumnIndex: 1, endColumnIndex: 2 }, cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp"#,##0' }, horizontalAlignment: 'RIGHT', textFormat: { bold: true } } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment,textFormat)' } });
      req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 42 }, fields: 'pixelSize' } });
      req.push({ updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 26 }, fields: 'pixelSize' } });
    }
    if (map['Data'] != null) req.push({ repeatCell: { range: { sheetId: map['Data'], startRowIndex: 0, endRowIndex: 1, startColumnIndex: 3, endColumnIndex: 8 }, cell: { userEnteredFormat: { backgroundColor: burgundy, textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true }, verticalAlignment: 'MIDDLE' } }, fields: 'userEnteredFormat' } });
    const sage = { red: 0.902, green: 0.941, blue: 0.918 }, sageText = { red: 0.176, green: 0.416, blue: 0.31 };
    const amber = { red: 0.984, green: 0.953, blue: 0.878 }, amberText = { red: 0.573, green: 0.384, blue: 0.102 };
    const rose = { red: 0.961, green: 0.914, blue: 0.925 };
    if (map['Utang & Piutang'] != null && !(sheetMeta['Utang & Piutang'].conditionalFormats || []).length) {
      req.push({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: map['Utang & Piutang'], startRowIndex: 1, startColumnIndex: 8, endColumnIndex: 9 }], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'Lunas' }] }, format: { backgroundColor: sage, textFormat: { foregroundColor: sageText } } } } } });
      req.push({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: map['Utang & Piutang'], startRowIndex: 1, startColumnIndex: 8, endColumnIndex: 9 }], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'Aktif' }] }, format: { backgroundColor: amber, textFormat: { foregroundColor: amberText } } } } } });
      req.push({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: map['Utang & Piutang'], startRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 }], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'utang' }] }, format: { backgroundColor: rose, textFormat: { foregroundColor: burgundy } } } } } });
    }
    if (req.length) await api(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests: req });
  }

  async function signIn() {
    const granted = await token(false);
    const p = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    let file = { id: '', isNew: true };
    if (granted) { file = await findOrCreate(); await formatSpreadsheet(file.id); }
    const k = n => `arta_baki_${p.sub}_${n}`;
    // Data lama di HP ini diwariskan ke akun pertama yang masuk.
    const old = get('artabaki_data_v1');
    if (old && !get(k('data'))) { localStorage.setItem(k('data'), old); localStorage.removeItem('artabaki_data_v1'); }
    localStorage.setItem(k('profile'), JSON.stringify({ name: p.name, email: p.email, picture: p.picture }));
    if (file.id) localStorage.setItem(k('file'), file.id);
    else localStorage.removeItem(k('file'));
    if (!get(k('nick')) && p.given_name) localStorage.setItem(k('nick'), p.given_name);
    if (granted && !file.isNew && !get(k('data'))) sessionStorage.setItem('artabaki_offer', '1');
    localStorage.setItem('artabaki_sub', p.sub);
    location.reload();
  }

  function loginScreen() {
    const box = document.createElement('main');
    box.id = 'login-screen';
    box.innerHTML = `<div class="login-box stack-md">
      <img class="login-logo" src="./icons/icon-192.png" alt="Logo Arta Baki" width="76" height="76">
      <h1 style="margin:0">${esc(C.APP_NAME || 'Arta Baki')}</h1>
      <p class="login-subtitle">Catat artamu, jaga bakimu.</p>
      <button type="button" class="btn btn-primary" id="login-btn" style="min-height:52px;width:100%">Lanjutkan dengan Google</button>
      <p class="text-muted" id="login-msg" role="alert">${configured ? '' : 'Konfigurasi belum lengkap: isi GOOGLE_CLIENT_ID di config.js.'}</p>
      <div class="login-warning" id="login-drive-warning" hidden>
        Izin Google Drive belum dicentang, sehingga sinkronisasi spreadsheet belum aktif. Data tetap tersimpan sementara di HP ini.
        <button type="button" class="btn btn-outline login-secondary" id="login-drive-btn">Berikan Izin Drive</button>
      </div>
      <p class="login-note">Hanya mengakses spreadsheet buatan Arta Baki. File Drive lain tetap aman.<br>
      <a href="./privasi.html">Kebijakan Privasi</a> · <a href="./syarat.html">Persyaratan Layanan</a></p>
    </div>`;
    document.body.appendChild(box);
    const btn = box.querySelector('#login-btn');
    const msg = box.querySelector('#login-msg');
    const warning = box.querySelector('#login-drive-warning');
    const driveBtn = box.querySelector('#login-drive-btn');
    btn.disabled = !configured;
    btn.onclick = () => {
      btn.disabled = true;
      btn.textContent = 'Menghubungkan…';
      signIn().catch(e => {
        msg.textContent = friendly(e);
        btn.disabled = false;
        btn.textContent = 'Lanjutkan dengan Google';
      });
    };
    driveBtn.onclick = () => {
      driveBtn.disabled = true;
      driveBtn.textContent = 'Meminta izin…';
      token(true).then(granted => {
        if (!granted) throw new Error('scope');
        warning.hidden = true;
        msg.textContent = 'Izin Drive aktif. Silakan lanjutkan dengan Google.';
        btn.focus();
      }).catch(e => {
        warning.hidden = false;
        msg.textContent = friendly(e);
      }).finally(() => {
        driveBtn.disabled = false;
        driveBtn.textContent = 'Berikan Izin Drive';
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
  nick.closest('.card').insertAdjacentHTML('beforeend', `<div class="row-wrap" style="margin-top:12px"><button type="button" class="btn btn-outline" id="auth-switch">Ganti Akun</button><button type="button" class="btn btn-danger-outline" id="auth-out">Keluar</button></div>`);
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `<h3 style="margin:0 0 8px">Sinkronisasi Google Drive</h3>
    <p class="text-muted" style="margin:0 0 6px">Data disimpan di spreadsheet pribadi pada Google Drive-mu saat izin diberikan.</p>
    <p id="gd-status" style="margin:0 0 6px"></p>
    <p style="margin:0 0 12px"><a id="gd-open-link" href="${fileId ? 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(fileId) : '#'}" target="_blank" rel="noopener" ${fileId ? '' : 'hidden'}>Buka Spreadsheet di Drive</a></p>
    <div class="row-wrap"><button type="button" class="btn btn-primary" id="gd-save">Simpan ke Drive</button><button type="button" class="btn btn-outline" id="gd-load">Ambil dari Drive</button><button type="button" class="btn btn-outline btn-sm" id="gd-format">Rapikan Format Sheet</button></div>
    <button type="button" class="btn btn-outline" id="gd-permission" style="margin-top:10px">Berikan Izin Drive</button>`;
  nick.closest('.card').after(card);
  const status = m => { document.getElementById('gd-status').textContent = m; };
  const when = () => driveGranted
    ? (get(key('stamp')) ? 'Terhubung · Sinkron terakhir: ' + new Date(get(key('stamp'))).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Terhubung · Belum pernah disimpan')
    : 'Belum diberi izin Drive · Data tetap tersimpan di perangkat ini';
  const refreshDriveUI = () => {
    driveGranted = !!(saved && saved.driveGranted && Date.now() < saved.exp);
    status(when());
    const link = document.getElementById('gd-open-link');
    const id = get(key('file'));
    link.hidden = !driveGranted || !id;
    if (id) link.href = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}`;
    document.getElementById('gd-permission').hidden = driveGranted;
  };
  refreshDriveUI();

  const summary = d => `${d.transactions.length} transaksi, ${d.debts.length} catatan utang/piutang, ${d.onlineOrders.length} pesanan`;
  const readStamp = async id => ((await api(`${SHEETS}/${id}/values/Data!B1`)).values || [['']])[0][0];
  async function ensureDrive() {
    const granted = await token(!driveGranted);
    if (!granted) throw new Error('scope');
    driveGranted = true;
    if (!get(key('file'))) {
      const file = await findOrCreate();
      localStorage.setItem(key('file'), file.id);
    }
    refreshDriveUI();
    return get(key('file'));
  }
  async function save() {
    const id = await ensureDrive();
    await formatSpreadsheet(id);
    const data = app.exportData();
    const remote = await readStamp(id);
    const warn = remote && remote !== get(key('stamp')) ? '\nPerhatian: isi Drive berubah sejak terakhir disinkronkan dari HP ini.' : '';
    if (!(await app.confirm('Simpan ke Drive?', `Isi spreadsheet akan diganti dengan ${summary(data)} dari HP ini.${warn}`, 'Simpan'))) return status(when());
    const stamp = new Date().toISOString();
    const chunks = JSON.stringify(data).match(/[\s\S]{1,40000}/g);
    await api(`${SHEETS}/${id}/values:batchClear`, 'POST', { ranges: ['Transaksi', "'Utang & Piutang'", 'Belanja', 'Data'] });
    await api(`${SHEETS}/${id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data: [
      { range: 'Transaksi!A1', values: [['Tanggal', 'Tipe', 'Kategori', 'Deskripsi', 'Metode', 'Nominal', 'Status'], ...data.transactions.map(t => [t.date, t.type, t.category, t.desc, t.method, t.amount, t.status])] },
      { range: "'Utang & Piutang'!A1", values: [['ID','Jenis','Nama Pihak','Tanggal','Jatuh Tempo','Nominal','Terbayar','Sisa','Status','Dompet','Catatan'], ...data.debts.map(d => [d.id, d.type || 'piutang', d.name, d.date, d.dueDate || '', d.amount, d.paid, d.lunas ? 0 : Math.max(0,d.amount-d.paid), d.lunas ? 'Lunas' : 'Aktif', d.wallet || '', d.desc])] },
      { range: 'Belanja!A1', values: [['Platform', 'Tanggal', 'Barang', 'Total', 'Status'], ...data.onlineOrders.map(o => [o.platform, o.date, o.item, o.total, o.status])] },
      { range: 'Data!A1', values: chunks.map((c, i) => i ? [c] : [c, stamp]) },
      { range: 'Data!D1', values: [
        ['Saldo Awal Dompet','Saldo','Kategori Pengeluaran','Kategori Pemasukan','Metode Bayar'],
        ...Array.from({ length: Math.max(data.wallets.length, data.categoriesExpense.length, data.categoriesIncome.length, data.paymentMethods.length) }, (_, i) => [
          data.wallets[i]?.name || '', data.wallets[i]?.initial ?? '',
          data.categoriesExpense[i] || '', data.categoriesIncome[i] || '', data.paymentMethods[i] || ''
        ])
      ] }
    ] });
    localStorage.setItem(key('stamp'), stamp);
    refreshDriveUI();
    status(when());
    app.toast('Tersimpan ke Drive');
  }
  async function load() {
    const id = await ensureDrive();
    const r = await api(`${SHEETS}/${id}/values/Data!A:A`);
    let data;
    if (r.values && r.values.length) {
      try { data = JSON.parse(r.values.map(v => v[0]).join('')); } catch (e) { data = null; }
    }
    // Compatibility fallback for legacy spreadsheets that only contain the old Piutang table.
    if (!data) {
      const legacy = await api(`${SHEETS}/${id}/values/'Utang & Piutang'!A:E`);
      const rows = (legacy.values || []).slice(1);
      data = app.exportData();
      data.debts = rows.filter(row => row[0]).map((row, i) => ({
        id: 'legacy-piutang-' + (i + 1), type: 'piutang', name: String(row[0] || ''),
        desc: String(row[1] || ''), date: String(row[2] || ''), dueDate: '',
        amount: Number(row[3]) || 0, paid: Number(row[4]) || 0,
        lunas: (Number(row[3]) || 0) > 0 && (Number(row[4]) || 0) >= (Number(row[3]) || 0),
        wallet: '', autoRecord: false
      }));
      if (!data.debts.length) return status('Belum ada data yang bisa dibaca dari Drive.');
    }
    const stamp = await readStamp(id);
    if (!(await app.confirm('Ambil dari Drive?', `Data di HP ini akan diganti dengan ${summary(data)} dari Drive.`, 'Ambil'))) return status(when());
    app.importData(data);
    localStorage.setItem(key('stamp'), stamp);
    localStorage.setItem(key('onboard'), '1');
    status(when());
    app.toast('Data diambil dari Drive');
  }

  [['gd-save', save], ['gd-load', load], ['gd-format', async () => { const id = await ensureDrive(); await formatSpreadsheet(id); app.toast('Format Spreadsheet dirapikan'); }]].forEach(([btnId, job]) => {
    const btn = document.getElementById(btnId);
    btn.addEventListener('click', () => {
      btn.disabled = true;
      status('Memproses…');
      Promise.resolve().then(job).catch(e => status(friendly(e))).finally(() => { btn.disabled = false; refreshDriveUI(); });
    });
  });
  document.getElementById('gd-permission').onclick = () => {
    const btn = document.getElementById('gd-permission');
    btn.disabled = true;
    btn.textContent = 'Meminta izin…';
    token(true).then(async granted => {
      if (!granted) throw new Error('scope');
      const file = await findOrCreate();
      await formatSpreadsheet(file.id);
      localStorage.setItem(key('file'), file.id);
      refreshDriveUI();
      app.toast('Izin Google Drive berhasil diberikan');
    }).catch(e => status(friendly(e))).finally(() => {
      btn.disabled = false;
      btn.textContent = 'Berikan Izin Drive';
      refreshDriveUI();
    });
  };

  const leave = () => {
    saved = null;
    driveGranted = false;
    sessionStorage.removeItem('artabaki_token');
    localStorage.removeItem('artabaki_sub');
    location.reload();
  };
  document.getElementById('auth-out').onclick = leave;
  document.getElementById('auth-switch').onclick = () => signIn().catch(e => app.toast(friendly(e)));

  if (get('artabaki_offer', sessionStorage) && driveGranted) {
    sessionStorage.removeItem('artabaki_offer');
    document.getElementById('gd-load').click();
  }
})();
