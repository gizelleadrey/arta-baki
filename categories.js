/* Arta Baki: template, saran cepat, dan kelola kategori & metode bayar */
(() => {
  const app = window.ArtaBaki;
  const PIUTANG_OUT = 'Pinjaman Keluar (Piutang)', PIUTANG_IN = 'Pelunasan Piutang';
  const LOCKED = [];
  const list = s => s.split('|');
  const T = {
    'Umum': ['Gaji / Pendapatan Utama|Uang Saku / Kiriman|Bonus / Hadiah|Usaha / Sampingan|Lainnya', 'Makan & Minum|Belanja Harian|Transportasi|Tagihan & Internet|Perawatan & Kesehatan|Pakaian & Aksesori|Hiburan|Sosial & Hadiah|Tabungan|Lainnya'],
    'Mahasiswa / Pelajar': ['Uang Saku / Kiriman|Beasiswa|Kerja Sampingan|Hadiah|Lainnya', 'Makan & Jajan|Kos / Tempat Tinggal|Kuliah & Alat Tulis|Transportasi|Pulsa & Kuota|Kebutuhan Pribadi|Hiburan|Tabungan|Lainnya'],
    'Karyawan / Pekerja': ['Gaji|Bonus / THR|Penghasilan Sampingan|Investasi|Lainnya', 'Makan & Minum|Tagihan & Utilitas|Transportasi|Belanja Bulanan|Kesehatan|Gaya Hidup & Hiburan|Cicilan / Hutang|Sedekah & Sosial|Tabungan & Investasi|Lainnya'],
    'Mulai dari Kosong': ['Lainnya', 'Pengeluaran Lainnya']
  };
  function inferTemplate() {
    const d = app.exportData();
    return Object.keys(T).find(name => {
      const tpl = T[name];
      const income = list(tpl[0]).concat(PIUTANG_IN);
      const expense = list(tpl[1]).concat(PIUTANG_OUT);
      return income.every(v => d.categoriesIncome.includes(v)) && expense.every(v => d.categoriesExpense.includes(v));
    }) || 'Umum';
  }
  const GROUPS = [
    ['categoriesExpense', 'Kategori Pengeluaran', 'Kos / Kontrakan|Listrik & Air|Cicilan|Kesehatan|Hobi|Skincare|Orang Tua|Bayar Utang'],
    ['categoriesIncome', 'Kategori Pemasukan', 'Gaji|Bonus / THR|Hasil Usaha|Beasiswa|Dividen|Pinjaman Masuk (Utang)'],
    ['paymentMethods', 'Metode Bayar', 'QRIS|Kartu Kredit|PayLater|Transfer / VA|GoPay|DANA|ShopeePay|OVO|BCA|Mandiri|BRI|SeaBank']
  ];
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const has = (arr, v) => arr.some(x => x.toLowerCase() === v.toLowerCase());
  const save = change => { const d = app.exportData(); change(d); app.importData(d); render(); };
  let bulk = '', picked = new Set(), activeTemplate = 'Umum';

  function apply(name, replace) {
    const tpl = T[name];
    save(d => [['categoriesIncome', list(tpl[0]).concat(PIUTANG_IN)], ['categoriesExpense', list(tpl[1]).concat(PIUTANG_OUT)]].forEach(([k, items]) => {
      d[k] = replace ? items : d[k].concat(items.filter(v => !has(d[k], v)));
    }));
  }
  window.ArtaKategori = { apply };

  function dialog(title, body, buttons) {
    const box = document.createElement('div');
    box.className = 'ask-overlay';
    box.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true" aria-label="${e(title)}"><h3>${e(title)}</h3>${body}<div class="ask-actions" style="margin-top:14px"><button type="button" class="btn btn-outline">Batal</button></div></div>`;
    const actions = box.querySelector('.ask-actions');
    actions.firstChild.onclick = () => box.remove();
    buttons.forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-primary'; b.textContent = label;
      b.onclick = () => { if (fn(box) !== false) box.remove(); };
      actions.appendChild(b);
    });
    document.body.appendChild(box);
  }

  function rename(key, old) {
    dialog('Ganti nama', `<input type="text" class="input" maxlength="40" aria-label="Nama baru" value="${e(old)}">`, [['Simpan', box => {
      const name = box.querySelector('input').value.trim();
      if (!name || name === old) return;
      if (has(app.exportData()[key].filter(x => x !== old), name)) { app.toast('Nama sudah ada'); return false; }
      save(d => {
        d[key] = d[key].map(x => x === old ? name : x);
        const field = key === 'paymentMethods' ? 'method' : 'category';
        const type = key === 'categoriesIncome' ? 'Pemasukan' : 'Pengeluaran';
        d.transactions.forEach(t => { if (t[field] === old && (field === 'method' || t.type === type)) t[field] = name; });
        if (key === 'paymentMethods') {
          d.wallets.forEach(w => { if (w.name === old) w.name = name; });
          d.transfers.forEach(tr => { if (tr.from === old) tr.from = name; if (tr.to === old) tr.to = name; });
        }
        if (key === 'categoriesIncome') return;
        d.onlineOrders.forEach(o => { if (o[field] === old) o[field] = name; });
        if (key === 'categoriesExpense') [d.budgets, ...Object.values(d.monthlyBudgets)].forEach(b => { if (b[old]) { b[name] = b[old]; delete b[old]; } });
      });
    }]]);
  }

  const oldCard = [...document.querySelectorAll('.card')].find(c => /Kategori (&|dan) Metode Bayar/.test((c.querySelector('h2, h3, .card-title') || {}).textContent || ''));
  if (!app || !oldCard) return;
  activeTemplate = inferTemplate();
  const card = document.createElement('div');
  card.className = 'card';
  oldCard.after(card);
  oldCard.hidden = true;

  function render() {
    const d = app.exportData();
    card.innerHTML = `<h3 style="margin:0 0 12px">Kategori &amp; Metode Bayar</h3>
      <div class="field"><label for="cat-tpl">Template</label><div class="row-wrap"><select id="cat-tpl" class="select" style="flex:1">${Object.keys(T).map(n => `<option ${n === activeTemplate ? 'selected' : ''}>${e(n)}</option>`).join('')}</select><button type="button" class="btn btn-outline" data-act="tpl">Pakai</button></div></div>` +
      GROUPS.map(([key, title, tips]) => `<div data-key="${key}" style="margin-top:18px">
        <div class="row-wrap" style="justify-content:space-between"><strong>${title}</strong><button type="button" class="btn btn-sm btn-outline" data-act="bulk">${bulk === key ? 'Selesai' : 'Hapus'}</button></div>
        <div class="row-wrap" style="margin:8px 0">${d[key].map(v => `<button type="button" class="chip-btn" data-act="item" data-v="${e(v)}" aria-pressed="${bulk === key && picked.has(v)}">${bulk === key ? (picked.has(v) ? '☑ ' : '☐ ') : ''}${e(v)}</button>`).join('')}</div>
        ${bulk === key ? `<button type="button" class="btn btn-danger-outline" data-act="drop">Hapus ${picked.size} item</button>` : `<div class="row-wrap"><input type="text" class="input" style="flex:1; min-width:0" maxlength="40" placeholder="Tambah…" aria-label="Tambah ${title}"><button type="button" class="btn btn-outline" data-act="add">Tambah</button></div>
        <div class="row-wrap" style="margin-top:8px">${list(tips).filter(v => !has(d[key], v)).map(v => `<button type="button" class="btn btn-sm btn-soft" data-act="tip" data-v="${e(v)}">+ ${e(v)}</button>`).join('')}</div>`}
      </div>`).join('') + '<p class="text-muted" style="margin:12px 0 0">Ketuk nama untuk menggantinya. PayLater dan Kartu Kredit tidak memotong saldo dompet; catat pembayaran tagihannya terpisah.</p>';
  }

  card.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v, group = b.closest('[data-key]'), key = group && group.dataset.key;
    const add = name => { if (name && !has(app.exportData()[key], name)) save(d => d[key].push(name)); };
    if (act === 'tpl') {
      const name = card.querySelector('#cat-tpl').value;
      activeTemplate = name;
      dialog('Pakai template ' + name, '<p>Riwayat transaksi lama tetap aman.</p>', [['Tambahkan yang belum ada', () => apply(name, false)], ['Ganti semua', () => apply(name, true)]]);
    } else if (act === 'add') add(group.querySelector('input').value.trim());
    else if (act === 'tip') add(v);
    else if (act === 'bulk') { bulk = bulk === key ? '' : key; picked = new Set(); render(); }
    else if (act === 'item') {
      if (LOCKED.includes(v)) return app.toast('Kategori/metode sistem, dikunci');
      if (bulk !== key) return rename(key, v);
      picked.has(v) ? picked.delete(v) : picked.add(v);
      render();
    } else if (act === 'drop' && picked.size) {
      if (app.exportData()[key].every(x => picked.has(x))) return app.toast('Sisakan minimal satu');
      const data = app.exportData();
      const used = key === 'paymentMethods'
        ? data.transactions.filter(x => picked.has(x.method)).length
        : data.transactions.filter(x => picked.has(x.category)).length + data.debts.filter(x => picked.has(x.category)).length;
      const walletCount = key === 'paymentMethods' ? data.wallets.filter(w => picked.has(w.name)).length : 0;
      dialog('Hapus item terpilih?', `<p>${picked.size} item akan dihapus dari daftar. ${used ? `Ada ${used} catatan lama yang menggunakan item ini; riwayat lama tetap menyimpan nama aslinya.` : 'Riwayat lama tidak akan diubah.'} ${walletCount ? `${walletCount} dompet terkait juga akan dihapus dari saldo.` : ''} Lanjutkan?</p>`,
        [['Hapus', () => {
          save(d => {
            d[key] = d[key].filter(x => !picked.has(x));
            if (key === 'paymentMethods') d.wallets = d.wallets.filter(w => !picked.has(w.name));
            if (key === 'paymentMethods' && !d.paymentMethods.length) d.paymentMethods = ['Lainnya'];
            if (key === 'paymentMethods' && !d.wallets.length) {
              d.wallets = [{ name: 'Tunai / Cash', initial: 0, isPocket: true }];
              if (!d.paymentMethods.includes('Tunai / Cash')) d.paymentMethods.unshift('Tunai / Cash');
            }
          });
          bulk = ''; picked = new Set(); render();
        }]]);
    }
  });

  // Ikut segar saat data diubah dari tempat lain
  new MutationObserver(render).observe(oldCard, { childList: true, subtree: true });
  render();
})();
