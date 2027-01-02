/* Arta Baki: format rupiah di semua kolom nominal + popup saldo awal */
(() => {
  const app = window.ArtaBaki;
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const digits = v => String(v == null ? '' : v).replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);
  const fmt = v => digits(v) ? Number(digits(v)).toLocaleString('id-ID') : '';

  function upgrade(el) {
    if (el.dataset.money) return;
    el.dataset.money = '1';
    const start = native.get.call(el);
    el.type = 'text';
    el.inputMode = 'numeric';
    el.autocomplete = 'off';
    if (!el.placeholder || el.placeholder === '0') el.placeholder = 'Contoh: 500.000';
    // Kode lama tetap membaca angka murni; yang tampil pakai titik ribuan
    Object.defineProperty(el, 'value', {
      configurable: true,
      get() { return digits(native.get.call(el)); },
      set(v) { native.set.call(el, fmt(v)); }
    });
    el.value = start;
    const wrap = document.createElement('span');
    wrap.className = 'money-wrap';
    el.before(wrap);
    wrap.innerHTML = '<span>Rp</span>';
    wrap.appendChild(el);
    const quick = document.createElement('div');
    quick.className = 'money-quick';
    quick.innerHTML = [['+50rb', 50000], ['+100rb', 100000], ['000', 0]].map(([l, n]) => `<button type="button" class="btn btn-sm btn-outline" data-add="${n}">${l}</button>`).join('');
    wrap.after(quick);
    quick.addEventListener('click', e => {
      const b = e.target.closest('[data-add]');
      if (!b) return;
      const n = Number(b.dataset.add);
      el.value = n ? Number(el.value) + n : el.value + '000';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    el.addEventListener('input', () => native.set.call(el, fmt(native.get.call(el))));
    el.addEventListener('focus', () => setTimeout(() => el.select(), 0));
  }

  const scan = (root=document) => {if(root.matches?.('input[type="number"]'))upgrade(root);root.querySelectorAll?.('input[type="number"]').forEach(upgrade);};
  new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n.nodeType===1&&n.isConnected)scan(n);}).observe(document.body, { childList: true, subtree: true });
  scan();

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function openSaldo() {
    if (document.getElementById('saldo-pop')) return;
    const W = window.ArtaWallet;
    const box = document.createElement('div');
    box.id = 'saldo-pop';
    box.className = 'ask-overlay';
    const drafts = new Map();
    function readDrafts() {
      box.querySelectorAll('[data-opening-id]').forEach(input => drafts.set(input.dataset.openingId, input.value));
    }
    function render() {
      const data = app.exportData(), balances = app.walletBalances();
      box.innerHTML = `<form class="ask-box stack-md" role="dialog" aria-modal="true" aria-label="Kelola dompet" style="max-height:90vh; overflow:auto"><h3>Kelola dompet &amp; saldo awal</h3>
      <p class="text-muted" style="margin:0">Saldo awal adalah titik awal pencatatan, bukan saldo terkini.</p>
      <div id="wallet-edit-list">${data.wallets.filter(w=>!w.archived).map(w => `<div class="field wallet-edit-row"><label for="saldo-${esc(w.id)}">${esc(w.name)} · saldo kini Rp${(balances[w.id]||0).toLocaleString('id-ID')}</label><div class="wallet-edit-controls"><input type="number" id="saldo-${esc(w.id)}" data-opening-id="${esc(w.id)}" class="input" value="${esc(drafts.get(w.id) ?? w.initial)}"><button type="button" class="btn btn-outline btn-sm" data-wallet-rename="${esc(w.id)}">Nama</button><button type="button" class="btn btn-danger-outline btn-sm" data-wallet-delete="${esc(w.id)}">Hapus</button></div></div>`).join('') || '<p class="text-muted">Belum ada dompet aktif.</p>'}</div>
      <div class="row-wrap"><input id="new-wallet-name" maxlength="60" class="input" placeholder="Nama dompet baru" style="flex:1;min-width:0"><button type="button" class="btn btn-outline" id="add-wallet">+ Tambah dompet</button></div>
      <div class="row-wrap" style="gap:6px">${['Tunai / Cash','BCA','BRI','Mandiri','SeaBank','DANA','GoPay','ShopeePay'].filter(n=>!data.wallets.some(w=>w.name.toLowerCase()===n.toLowerCase())).map(n=>`<button type="button" class="btn btn-soft btn-sm" data-wallet-quick="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>
      ${data.wallets.some(w=>w.archived) ? '<details><summary>Dompet diarsipkan</summary>'+data.wallets.filter(w=>w.archived).map(w=>`<div class="row-wrap" style="margin-top:8px"><span>${esc(w.name)} · Rp${(balances[w.id]||0).toLocaleString('id-ID')}${w.recovered?' (riwayat lama, saldo awal belum diketahui)':''}</span><button type="button" class="btn btn-outline btn-sm" data-wallet-restore="${esc(w.id)}">Aktifkan</button></div>`).join('')+'</details>':''}
      <div class="ask-actions"><button type="button" class="btn btn-outline">Tutup</button><button type="submit" class="btn btn-primary">Simpan saldo awal</button></div></form>`;
      scan(box);
      box.querySelector('.ask-actions button').onclick = () => box.remove();
      const commit = next => { if (!app.importData(next)) return false; render(); return true; };
      const addWallet = name => {
        name=String(name||'').trim(); if(!name || name.length>60) return app.toast('Isi nama dompet (maks. 60 karakter)');
        readDrafts(); const next=app.exportData();
        if(next.wallets.some(w=>w.name.toLowerCase()===name.toLowerCase())) return app.toast('Nama sudah ada; periksa juga dompet arsip');
        next.wallets.push({id:W.newId(),name,initial:0,archived:false});
        commit(next);
      };
      box.querySelector('#add-wallet').onclick = () => addWallet(box.querySelector('#new-wallet-name').value);
      box.querySelectorAll('[data-wallet-quick]').forEach(b=>b.onclick=()=>addWallet(b.dataset.walletQuick));
      box.querySelectorAll('[data-wallet-rename]').forEach(b=>b.onclick=async()=>{
        readDrafts(); const id=b.dataset.walletRename, old=app.exportData().wallets.find(w=>w.id===id); if(!old)return;
        const value=await app.confirm('Ubah nama dompet','Saldo dan riwayat tetap terhubung. Metode pembayaran tidak ikut diubah.','Simpan',{value:old.name});
        if(typeof value!=='string')return; const name=value.trim(); if(!name || name.length>60)return app.toast('Nama tidak valid');
        const next=app.exportData(), w=next.wallets.find(w=>w.id===id); if(!w)return;
        if(next.wallets.some(x=>x.id!==id && x.name.toLowerCase()===name.toLowerCase()))return app.toast('Nama dompet sudah ada');
        const previous=w.name; w.name=name;
        next.transfers.forEach(t=>{if(t.fromId===id)t.from=name;if(t.toId===id)t.to=name;});
        next.debts.forEach(d=>{if(d.wallet===previous)d.wallet=name;});
        next.targets.forEach(t=>{if(t.wallet===previous)t.wallet=name;});
        commit(next);
      });
      box.querySelectorAll('[data-wallet-delete]').forEach(b=>b.onclick=async()=>{
        readDrafts(); const id=b.dataset.walletDelete; let next=app.exportData(); const w=next.wallets.find(w=>w.id===id); if(!w)return;
        if((app.walletBalances()[id]||0)!==0)return app.toast('Selesaikan atau pindahkan saldo terlebih dahulu');
        const archive=W.referenced(next,id);
        if(!(await app.confirm(`${archive?'Arsipkan':'Hapus'} ${w.name}?`,archive?'Riwayat tetap utuh dan dompet dapat diaktifkan kembali.':'Dompet tanpa saldo dan riwayat akan dihapus.','Lanjutkan',{danger:true})))return;
        next=app.exportData(); const fresh=next.wallets.find(w=>w.id===id); if(!fresh || (app.walletBalances()[id]||0)!==0)return app.toast('Saldo berubah. Coba lagi.');
        if(W.referenced(next,id)) fresh.archived=true; else next.wallets=next.wallets.filter(w=>w.id!==id);
        drafts.delete(id); commit(next);
      });
      box.querySelectorAll('[data-wallet-restore]').forEach(b=>b.onclick=()=>{
        readDrafts(); const next=app.exportData(), w=next.wallets.find(w=>w.id===b.dataset.walletRestore); if(w){w.archived=false;commit(next);}
      });
      box.querySelector('form').onsubmit = e => {
        e.preventDefault(); readDrafts(); const next=app.exportData();
        next.wallets.filter(w=>!w.archived && drafts.has(w.id)).forEach(w=>{w.initial=Number(drafts.get(w.id))||0;});
        if(app.importData(next)){box.remove();app.toast('Saldo awal disimpan');}
      };
    }
    document.body.appendChild(box); render();
  }

  // Tombol Beranda membuka popup di tempat
  document.addEventListener('click', e => {
    if (!e.target.closest('#btn-hint-wallet, #btn-adjust-saldo, #btn-manage-wallets')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openSaldo();
  }, true);
  document.addEventListener('submit', e => { if (e.target.id === 'form-nick') setTimeout(openSaldo, 500); }, true);

  const label = document.getElementById('kpi-total-saldo');
  if (label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'btn-adjust-saldo';
    b.className = 'hero-tab';
    b.textContent = '✎ Sesuaikan Saldo';
    b.style.margin = '4px 0 8px';
    label.after(b);
  }
})();
