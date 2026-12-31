/* Arta Baki: cadangan ke Google Sheets milik pengguna (scope drive.file) */
(() => {
  // Ganti dengan Client ID milikmu (boleh publik; JANGAN masukkan client secret)
  const CLIENT_ID = '888117974673-slmffjti4abjb81gm8nqja9999c2gkon.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.profile';
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const TABS = ['Transaksi', 'Piutang', 'Belanja', 'Data'];
  const app = window.ArtaBaki;
  let client, token = '', expires = 0, pending = null;

  const nick = document.getElementById('nick-input');
  if (!app || !nick) return;
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `<h3 style="margin:0 0 8px">Cadangan Google Drive</h3>
    <p class="text-muted" style="margin:0 0 12px">Data disimpan ke spreadsheet di Drive-mu sendiri. Simpan menimpa isi spreadsheet; Ambil menimpa data di HP ini.</p>
    <div class="row-wrap"><button type="button" class="btn btn-primary" id="gd-save">Simpan ke Drive</button><button type="button" class="btn btn-outline" id="gd-load">Ambil dari Drive</button></div>
    <p class="text-muted" id="gd-status" style="margin:10px 0 0"></p>`;
  nick.closest('.card').after(card);
  const status = m => { document.getElementById('gd-status').textContent = m; };

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: r => {
        if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file')) return pending.reject(new Error('Izin Drive tidak diberikan'));
        token = r.access_token;
        expires = Date.now() + (r.expires_in - 60) * 1000;
        pending.resolve();
      },
      error_callback: () => pending.reject(new Error('Login dibatalkan'))
    });
  };
  document.head.appendChild(script);

  // Harus dipanggil langsung dari ketukan tombol agar popup tidak diblokir
  function signIn() {
    if (CLIENT_ID.startsWith('GANTI')) return Promise.reject(new Error('Client ID belum diisi di drive.js'));
    if (token && Date.now() < expires) return Promise.resolve();
    if (!client) return Promise.reject(new Error('Google belum termuat, cek internet'));
    return new Promise((resolve, reject) => { pending = { resolve, reject }; client.requestAccessToken(); });
  }

  async function api(url, method = 'GET', body) {
    const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) {
      if (res.status === 401) token = '';
      throw new Error('Google menolak (' + res.status + ')');
    }
    return res.json();
  }

  async function findFile() {
    const q = encodeURIComponent("appProperties has { key='artabaki' and value='1' } and trashed=false");
    const r = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id)`);
    return r.files[0] && r.files[0].id;
  }

  async function createFile() {
    const f = await api(SHEETS, 'POST', { properties: { title: 'Arta Baki' }, sheets: TABS.map(title => ({ properties: { title } })) });
    await api(`https://www.googleapis.com/drive/v3/files/${f.spreadsheetId}`, 'PATCH', { appProperties: { artabaki: '1' } });
    return f.spreadsheetId;
  }

  const readStamp = async id => ((await api(`${SHEETS}/${id}/values/Data!B1`)).values || [['']])[0][0];

  async function save() {
    const data = app.exportData();
    const id = (await findFile()) || (await createFile());
    const remote = await readStamp(id);
    if (remote && remote !== localStorage.getItem('artabaki_stamp') &&
      !(await app.confirm('Timpa cadangan?', 'Cadangan di Drive berbeda dari yang terakhir dipakai HP ini. Lanjutkan akan menimpanya.', 'Timpa'))) return status('Dibatalkan');
    const stamp = new Date().toISOString();
    const chunks = JSON.stringify(data).match(/[\s\S]{1,40000}/g);
    const rows = (head, list) => [head, ...list];
    await api(`${SHEETS}/${id}/values:batchClear`, 'POST', { ranges: TABS });
    await api(`${SHEETS}/${id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data: [
      { range: 'Transaksi!A1', values: rows(['Tanggal', 'Tipe', 'Kategori', 'Deskripsi', 'Metode', 'Nominal', 'Status'], data.transactions.map(t => [t.date, t.type, t.category, t.desc, t.method, t.amount, t.status])) },
      { range: 'Piutang!A1', values: rows(['Nama', 'Keperluan', 'Tanggal', 'Pinjam', 'Dibayar'], data.debts.map(d => [d.name, d.desc, d.date, d.amount, d.paid])) },
      { range: 'Belanja!A1', values: rows(['Platform', 'Tanggal', 'Barang', 'Total', 'Status'], data.onlineOrders.map(o => [o.platform, o.date, o.item, o.total, o.status])) },
      // Kolom A dipakai untuk memulihkan data; jangan diubah manual
      { range: 'Data!A1', values: chunks.map((c, i) => i ? [c] : [c, stamp]) }
    ] });
    localStorage.setItem('artabaki_stamp', stamp);
    status('Tersimpan ' + new Date().toLocaleString('id-ID'));
  }

  async function load() {
    const id = await findFile();
    if (!id) return status('Belum ada cadangan di akun ini.');
    const r = await api(`${SHEETS}/${id}/values/Data!A:A`);
    if (!r.values) return status('Cadangan kosong.');
    const data = JSON.parse(r.values.map(v => v[0]).join(''));
    const stamp = await readStamp(id);
    if (!(await app.confirm('Ambil cadangan?', 'Data di HP ini akan diganti dengan cadangan dari Drive.', 'Ambil'))) return status('Dibatalkan');
    app.importData(data);
    localStorage.setItem('artabaki_stamp', stamp);
    status('Data dipulihkan.');
  }

  async function greetName() {
    if (nick.value) return;
    const p = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    if (p.given_name && !nick.value) { nick.value = p.given_name; nick.dispatchEvent(new Event('change')); }
  }

  [['gd-save', save], ['gd-load', load]].forEach(([btnId, job]) => {
    const btn = document.getElementById(btnId);
    btn.addEventListener('click', () => {
      const login = signIn();
      btn.disabled = true;
      status('Memproses…');
      login.then(greetName).then(job)
        .catch(e => { status('Gagal: ' + e.message); app.toast('Gagal terhubung ke Drive'); })
        .finally(() => { btn.disabled = false; });
    });
  });
})();
