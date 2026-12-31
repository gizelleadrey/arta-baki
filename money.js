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
    // Keep the input focused while tapping the quick-add chips. Without this,
    // mobile browsers blur the input on pointerdown, hide the chips, and cancel
    // the click before the amount is applied.
    quick.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-add]')) e.preventDefault();
    });
    quick.addEventListener('mousedown', e => {
      if (e.target.closest('[data-add]')) e.preventDefault();
    });
    quick.addEventListener('click', e => {
      const b = e.target.closest('[data-add]');
      if (!b) return;
      const current = digits(native.get.call(el));
      const n = Number(b.dataset.add);
      const next = n ? String((Number(current) || 0) + n) : `${current}000`;
      native.set.call(el, fmt(next));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.focus({ preventScroll: true });
    });
    el.addEventListener('input', () => native.set.call(el, fmt(native.get.call(el))));
    el.addEventListener('focus', () => setTimeout(() => el.select(), 0));
  }

  const scan = () => document.querySelectorAll('input[type="number"]').forEach(upgrade);
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function openSaldo() {
    if (document.getElementById('saldo-pop')) return;
    let data = app.exportData();
    const box = document.createElement('div');
    box.id = 'saldo-pop';
    box.className = 'ask-overlay';
    const render = () => {
      data = app.exportData();
      box.querySelector('.saldo-wallet-fields').innerHTML = data.wallets.map((w, i) => `
        <div class="field"><label for="saldo-${i}">${esc(w.name)}</label>
          <input type="number" id="saldo-${i}" class="input" min="0" step="1" value="${Number(w.initial)||0}"></div>`).join('');
    };
    box.innerHTML = `<form class="ask-box stack-md" style="max-height:90vh;overflow:auto">
      <h3>Isi saldo awal dompetmu</h3><div class="saldo-wallet-fields"></div>
      <div class="field"><label for="saldo-new-wallet">Tambah dompet baru</label>
        <div style="display:flex;gap:8px"><input id="saldo-new-wallet" class="input" maxlength="36" placeholder="Misalnya: BCA atau Celengan" style="min-width:0;flex:1"><button type="button" class="btn btn-outline" id="saldo-add-wallet">Tambah</button></div>
        <div class="row-wrap" style="gap:6px;margin-top:7px">${['BCA','BRI','Mandiri','SeaBank','DANA','GoPay','ShopeePay'].map(q=>`<button type="button" class="btn btn-sm btn-soft" data-saldo-suggest="${q}">+ ${q}</button>`).join('')}</div>
      </div>
      <div class="ask-actions"><button type="button" class="btn btn-outline">Lewati</button><button type="submit" class="btn btn-primary">Simpan</button></div>
    </form>`;
    document.body.appendChild(box);
    render();
    const addWallet = name => {
      const clean = String(name || '').trim();
      if (!clean) return;
      if (data.wallets.some(w => w.name.toLowerCase() === clean.toLowerCase())) return app.toast('Nama dompet sudah ada');
      data.wallets.push({ name: clean, initial: 0, type: 'wallet', isPocket: true });
      if (!data.paymentMethods.includes(clean)) data.paymentMethods.push(clean);
      app.importData(data);
      box.querySelector('#saldo-new-wallet').value = '';
      render();
    };
    box.querySelector('#saldo-add-wallet').onclick = () => addWallet(box.querySelector('#saldo-new-wallet').value);
    box.querySelectorAll('[data-saldo-suggest]').forEach(btn => btn.onclick = () => addWallet(btn.dataset.saldoSuggest));
    box.querySelector('.ask-actions button').onclick = () => box.remove();
    box.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const next = app.exportData();
      next.wallets.forEach((w, i) => { w.initial = Math.max(0, Number(box.querySelector('#saldo-' + i)?.value) || 0); });
      app.importData(next);
      box.remove();
      app.toast('Saldo awal disimpan');
    };
  }

  // Tombol Beranda membuka popup di tempat
  document.addEventListener('click', e => {
    if (!e.target.closest('#btn-hint-wallet, #btn-adjust-saldo')) return;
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
