/* Arta Baki: kelola kategori & metode bayar */
(() => {
  const app = window.ArtaBaki;
  const LOCKED = [];
  const GROUPS = [['categoriesExpense','Kategori Pengeluaran'],['categoriesIncome','Kategori Pemasukan'],['paymentMethods','Metode Bayar']];
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const has = (arr, v) => arr.some(x => x.toLowerCase() === v.toLowerCase());
  const save = change => { const d = app.exportData(); change(d); if(app.importData(d)) render(); };
  let bulk = '', picked = new Set();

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
      if (Object.hasOwn(Object.prototype,name)||name==='prototype') {app.toast('Nama tidak valid');return false;}
      if (has(app.exportData()[key].filter(x => x !== old), name)) { app.toast('Nama sudah ada'); return false; }
      save(d => {
        d[key] = d[key].map(x => x === old ? name : x);
        const field = key === 'paymentMethods' ? 'method' : 'category';
        const type = key === 'categoriesIncome' ? 'Pemasukan' : 'Pengeluaran';
        d.transactions.forEach(t => { if (t[field] === old && (field === 'method' || t.type === type)) t[field] = name; });
        if (key === 'categoriesIncome') return;
        d.onlineOrders.forEach(o => { if (o[field] === old) o[field] = name; });
        if (key === 'categoriesExpense') [d.budgets, ...Object.values(d.monthlyBudgets)].forEach(b => { if (b[old]) { b[name] = b[old]; delete b[old]; } });
      });
    }]]);
  }

  const oldCard = [...document.querySelectorAll('.card')].find(c => /Kategori (&|dan) Metode Bayar/.test((c.querySelector('h2, h3, .card-title') || {}).textContent || ''));
  if (!app || !oldCard) return;
  const card = document.createElement('div');
  card.className = 'card';
  // Pengelolaan dipindah dari Pengaturan ke menu Transaksi
  const wrap = document.createElement('details');
  wrap.className = 'cat-manage';
  wrap.innerHTML = '<summary>Kelola Kategori &amp; Metode Bayar</summary>';
  wrap.append(oldCard, card);
  document.querySelector('#view-transaksi .filter-bar').closest('.card').after(wrap);
  oldCard.hidden = true;

  function render() {
    const d = app.exportData();
    card.innerHTML = `<h3 style="margin:0 0 12px">Kategori &amp; Metode Bayar</h3>
      ` +
      GROUPS.map(([key, title]) => `<div data-key="${key}" style="margin-top:18px">
        <div class="row-wrap" style="justify-content:space-between"><strong>${title}</strong><button type="button" class="btn btn-sm btn-outline" data-act="bulk">${bulk === key ? 'Selesai' : 'Hapus'}</button></div>
        <div class="row-wrap" style="margin:8px 0">${d[key].map(v => `<button type="button" class="chip-btn" data-act="item" data-v="${e(v)}" aria-pressed="${bulk === key && picked.has(v)}">${LOCKED.includes(v) ? '🔒 ' : bulk === key ? (picked.has(v) ? '☑ ' : '☐ ') : ''}${e(v)}</button>`).join('')}</div>
        ${bulk === key ? `<button type="button" class="btn btn-danger-outline" data-act="drop">Hapus ${picked.size} item</button>` : `<div class="row-wrap"><input type="text" class="input" style="flex:1; min-width:0" maxlength="40" placeholder="Tambah…" aria-label="Tambah ${title}"><button type="button" class="btn btn-outline" data-act="add">Tambah</button></div>`}
      </div>`).join('') + '<p class="text-muted" style="margin:12px 0 0">Ketuk nama untuk menggantinya. Pilih sumber dana di transaksi. Kredit / PayLater dapat dicatat tanpa mengubah saldo kas; catat pembayaran tagihannya terpisah.</p>';
  }

  card.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v, group = b.closest('[data-key]'), key = group && group.dataset.key;
    const add = name => { if(Object.hasOwn(Object.prototype,name)||name==='prototype')return app.toast('Nama tidak valid'); if (name && !has(app.exportData()[key], name)) save(d => d[key].push(name)); };
    if (act === 'add') add(group.querySelector('input').value.trim());
    else if (act === 'bulk') { bulk = bulk === key ? '' : key; picked = new Set(); render(); }
    else if (act === 'item') {
      if (LOCKED.includes(v)) return app.toast('Item tidak dapat diubah');
      if (bulk !== key) return rename(key, v);
      picked.has(v) ? picked.delete(v) : picked.add(v);
      render();
    } else if (act === 'drop' && picked.size) {
      const snapshot = app.exportData();
      if (key === 'paymentMethods' && snapshot.paymentMethods.length <= picked.size) return app.toast('Sisakan minimal satu metode bayar');
      const field = key === 'paymentMethods' ? 'method' : 'category';
      const count = snapshot.transactions.filter(t => picked.has(t[field])).length + (key === 'categoriesExpense' ? snapshot.onlineOrders.filter(o => picked.has(o.category)).length : 0);
      dialog('Konfirmasi penghapusan', `<p>Item ini dipakai di <strong>${count} catatan</strong>. Riwayat lama tetap aman dan tetap menampilkan nama aslinya. Lanjut hapus?</p>`, [['Lanjut hapus', () => { save(d => { d[key] = d[key].filter(x => !picked.has(x)); }); bulk = ''; picked = new Set(); render(); }]]);
    }
  });

  // Ikut segar saat data diubah dari tempat lain
  new MutationObserver(render).observe(oldCard, { childList: true, subtree: true });
  render();
})();
