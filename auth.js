/* Arta Baki: login Google, data per akun, sinkronisasi Google Drive */
(() => {
  const C = window.ARTA_BAKI_CONFIG || {}, app = window.ArtaBaki;
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const TABS = ['Transaksi', 'Piutang', 'Belanja', 'Data'];
  const get = (k, s = localStorage) => { try { return s.getItem(k); } catch (e) { return null; } };
  const sub = get('artabaki_sub');
  const key = n => `arta_baki_${sub}_${n}`;
  const configured = C.GOOGLE_CLIENT_ID && !C.GOOGLE_CLIENT_ID.startsWith('ISI_');
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let client, pending, saved = JSON.parse(get('artabaki_token', sessionStorage) || 'null');

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    if (!configured) return;
    client = google.accounts.oauth2.initTokenClient({
      client_id: C.GOOGLE_CLIENT_ID, scope: C.GOOGLE_SCOPES,
      callback: r => {
        if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file')) return pending.reject(new Error(r.error || 'scope'));
        saved = { t: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 };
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
      .find(f => (f.appProperties || {}).app === C.SPREADSHEET_APP_TAG || (f.appProperties || {}).artabaki === '1' || f.name === C.SPREADSHEET_NAME);
    if (found) return { id: found.id, isNew: false };
    const f = await api(SHEETS, 'POST', { properties: { title: C.SPREADSHEET_NAME }, sheets: TABS.map(title => ({ properties: { title } })) });
    await api(`https://www.googleapis.com/drive/v3/files/${f.spreadsheetId}`, 'PATCH', { appProperties: { app: C.SPREADSHEET_APP_TAG } });
    return { id: f.spreadsheetId, isNew: true };
  }

  async function signIn(force) {
    await token(force);
    const p = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    const file = await findOrCreate();
    const k = n => `arta_baki_${p.sub}_${n}`;
    // Data lama di HP ini diwariskan ke akun pertama yang masuk
    const old = get('artabaki_data_v1');
    if (old && !get(k('data'))) { localStorage.setItem(k('data'), old); localStorage.removeItem('artabaki_data_v1'); }
    localStorage.setItem(k('profile'), JSON.stringify({ name: p.name, email: p.email, picture: p.picture }));
    localStorage.setItem(k('file'), file.id);
    if (!get(k('nick')) && p.given_name) localStorage.setItem(k('nick'), p.given_name);
    if (!file.isNew && !get(k('data'))) sessionStorage.setItem('artabaki_offer', '1');
    localStorage.setItem('artabaki_sub', p.sub);
    location.reload();
  }

  function loginScreen() {
    const box = document.createElement('main');
    box.id = 'login-screen';
    box.innerHTML = `<div class="login-box stack-md"><div style="font-size:44px">👛</div><h1 style="margin:0">${esc(C.APP_NAME || 'Arta Baki')}</h1>
      <p>Catat keuangan harian dengan tenang, langsung tersimpan di Google Drive pribadimu.</p>
      <ul><li>Data tersimpan di Drive pribadimu</li><li>Terpisah untuk tiap akun</li><li>Bisa dibuka lagi di perangkat lain</li></ul>
      <button type="button" class="btn btn-primary" id="login-btn" style="min-height:52px">Lanjutkan dengan Google</button>
      <p class="text-muted" id="login-msg" role="alert">${configured ? '' : 'Konfigurasi belum lengkap: isi GOOGLE_CLIENT_ID di config.js.'}</p>
      <p class="text-muted">Arta Baki hanya membuat dan mengakses spreadsheet miliknya sendiri di Google Drive-mu. File lain tetap aman dan tidak bisa kami baca. <a href="./privacy.html">Kebijakan privasi</a></p></div>`;
    document.body.appendChild(box);
    const btn = box.querySelector('#login-btn');
    btn.disabled = !configured;
    btn.onclick = () => {
      const run = signIn(false);
      btn.disabled = true;
      btn.textContent = 'Menghubungkan…';
      run.catch(e => {
        box.querySelector('#login-msg').textContent = friendly(e);
        btn.disabled = false;
        btn.textContent = 'Lanjutkan dengan Google';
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
    <p class="text-muted" style="margin:0 0 6px">Data tersimpan aman di spreadsheet pribadimu di Google Drive.</p>
    <p id="gd-status" style="margin:0 0 6px"></p>
    <p style="margin:0 0 12px"><a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(fileId || '')}" target="_blank" rel="noopener">Buka Spreadsheet di Drive</a></p>
    <div class="row-wrap"><button type="button" class="btn btn-primary" id="gd-save">Simpan ke Drive</button><button type="button" class="btn btn-outline" id="gd-load">Ambil dari Drive</button></div>`;
  nick.closest('.card').after(card);
  const status = m => { document.getElementById('gd-status').textContent = m; };
  const when = () => get(key('stamp')) ? 'Terhubung · Sinkron terakhir: ' + new Date(get(key('stamp'))).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Terhubung · Belum pernah disimpan';
  status(when());

  const summary = d => `${d.transactions.length} transaksi, ${d.debts.length} piutang, ${d.onlineOrders.length} pesanan`;
  const readStamp = async id => ((await api(`${SHEETS}/${id}/values/Data!B1`)).values || [['']])[0][0];

  async function save() {
    const data = app.exportData(), id = (await findOrCreate()).id;
    const remote = await readStamp(id);
    const warn = remote && remote !== get(key('stamp')) ? '\nPerhatian: isi Drive berubah sejak terakhir disinkronkan dari HP ini.' : '';
    if (!(await app.confirm('Simpan ke Drive?', `Isi spreadsheet akan diganti dengan ${summary(data)} dari HP ini.${warn}`, 'Simpan'))) return status(when());
    const stamp = new Date().toISOString();
    const chunks = JSON.stringify(data).match(/[\s\S]{1,40000}/g);
    await api(`${SHEETS}/${id}/values:batchClear`, 'POST', { ranges: TABS });
    await api(`${SHEETS}/${id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data: [
      { range: 'Transaksi!A1', values: [['Tanggal', 'Tipe', 'Kategori', 'Deskripsi', 'Metode', 'Nominal', 'Status'], ...data.transactions.map(t => [t.date, t.type, t.category, t.desc, t.method, t.amount, t.status])] },
      { range: 'Piutang!A1', values: [['Nama', 'Keperluan', 'Tanggal', 'Pinjam', 'Dibayar'], ...data.debts.map(d => [d.name, d.desc, d.date, d.amount, d.paid])] },
      { range: 'Belanja!A1', values: [['Platform', 'Tanggal', 'Barang', 'Total', 'Status'], ...data.onlineOrders.map(o => [o.platform, o.date, o.item, o.total, o.status])] },
      { range: 'Data!A1', values: chunks.map((c, i) => i ? [c] : [c, stamp]) }
    ] });
    localStorage.setItem(key('stamp'), stamp);
    status(when());
    app.toast('Tersimpan ke Drive');
  }

  async function load() {
    const id = (await findOrCreate()).id;
    const r = await api(`${SHEETS}/${id}/values/Data!A:A`);
    if (!r.values) return status('Belum ada data di Drive.');
    const data = JSON.parse(r.values.map(v => v[0]).join(''));
    const stamp = await readStamp(id);
    if (!(await app.confirm('Ambil dari Drive?', `Data di HP ini akan diganti dengan ${summary(data)} dari Drive.`, 'Ambil'))) return status(when());
    app.importData(data);
    localStorage.setItem(key('stamp'), stamp);
    localStorage.setItem(key('onboard'), '1');
    status(when());
    app.toast('Data diambil dari Drive');
  }

  [['gd-save', save], ['gd-load', load]].forEach(([btnId, job]) => {
    const btn = document.getElementById(btnId);
    btn.addEventListener('click', () => {
      const run = token(false);
      btn.disabled = true;
      status('Memproses…');
      run.then(job).catch(e => status(friendly(e))).finally(() => { btn.disabled = false; });
    });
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
