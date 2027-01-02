
(function () {
  'use strict';

  /* ===== CONSTANTS & STORAGE ===== */
  const SUB = localStorage.getItem('artabaki_sub') || '';
  const UKEY = name => `arta_baki_${SUB || 'guest'}_${name}`;
  const STORAGE_KEY = UKEY('data');
  const THEME_KEY = 'artabaki_theme_mode';
  const HIDE_KEY = 'artabaki_hide_amounts';
  const MONTHS_ID = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  const VIEWS = ['beranda','transaksi','anggaran','piutang','belanja','atur'];
  const CHART_COLORS_LIGHT = ['#702D43','#C58D9B','#3B6850','#825A2A','#6B5B7B','#B07268','#9E404F','#5A6B78'];
  const CHART_COLORS_DARK  = ['#C08096','#B5A2C5','#91B49F','#D2B995','#D98C91','#91465F','#A99BAE','#7FA1A8'];

  let storageOk = true;
  let deferredInstallPrompt = null;
  let activeView = 'beranda';
  let heroWallet = 'Semua';
  const W = window.ArtaWallet;
  let txQuickFilter = 'all';
  let txPage=0, txQueryKey='';
  let debtFilter = 'all';
  let debtKindFilter = 'piutang';
  let undoTimer = null;
  let undoAction = null;
  let currentPickerSelect = null;
  let modalReturnFocus = null, txDraftBaseline = null, dismissPending = false;

  /* ===== SAFE STORAGE HELPERS ===== */
  function lsGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { storageOk = false; return null; }
  }
  function lsSet(key, val) {
    try { window.localStorage.setItem(key, val); storageOk = true; return true; } catch (e) { storageOk = false; return false; }
  }

  /* ===== PRIVACY-SAFE DEFAULT EMPTY STATE ===== */
  const {createDefaultData,normalizeData}=window.ArtaData;

  let migrationRaw = null;
  let storedRaw = lsGet(STORAGE_KEY);
  let state = (() => {
    const raw = storedRaw;
    if (!raw) return createDefaultData();
    try { const parsed = JSON.parse(raw); if (parsed.walletSchema !== 1) migrationRaw = raw; return normalizeData(parsed); } catch (e) { migrationRaw = raw; return createDefaultData(); }
  })();

  let committedState = JSON.stringify(state);
  function saveState({ keepForm = false } = {}) {
    try {
      if (SUB && lsGet('artabaki_sub') !== SUB) throw new Error('Akun berubah. Muat ulang aplikasi.');
      if (migrationRaw !== null && lsGet(UKEY('backup_before_rev15a')) === null && !lsSet(UKEY('backup_before_rev15a'), migrationRaw)) throw new Error('Cadangan migrasi gagal');
      W.migrate(state);
      ArtaLedger.reconcileCredit(state);
      const next = JSON.stringify(state);
      storedRaw = ArtaSafety.commit(localStorage, STORAGE_KEY, storedRaw, next);
      committedState = next; migrationRaw = null; storageOk = true;
    } catch(e) {
      state = JSON.parse(committedState); storageOk = false;
      updateStorageStatus(); if (!keepForm) closeModal(); renderAll();
      showToast('Gagal menyimpan. Data sebelumnya dipertahankan. ' + e.message);
      return false;
    }
    updateStorageStatus(); return true;
  }
  window.addEventListener('storage', e => {
    if (e.key === STORAGE_KEY || e.key === 'artabaki_sub') showToast('Data / akun berubah di tab lain. Muat ulang sebelum menyimpan.');
  });

  /* ===== UTILITIES ===== */
  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function formatRupiah(n) {
    const num = Math.round(Number(n) || 0);
    const abs = Math.abs(num).toLocaleString('id-ID');
    return num < 0 ? `-Rp${abs}` : `Rp${abs}`;
  }
  function formatShortRp(n) {
    const abs = Math.abs(Number(n) || 0);
    if (abs >= 1e6) return `${(abs / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
    if (abs >= 1e3) return `${Math.round(abs / 1e3)} rb`;
    return String(abs);
  }
  function formatDateID(iso) {
    if (!ArtaSafety.date(iso)) return '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return '-';
    return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function computeWalletBalances() { return W.balances(state); }
  function activeWallets() { return state.wallets.filter(w => !w.archived); }
  function walletName(id) { return id === W.UNASSIGNED ? 'Belum ditentukan' : state.wallets.find(w => w.id === id)?.name || 'Belum ditentukan'; }
  function walletOptions(selected, method) {
    const value = selected === undefined ? W.suggest(activeWallets(), method) : selected;
    return `<option value="" ${value === '' ? 'selected' : ''}>Pilih sumber dana</option>` +
      state.wallets.filter(w => !w.archived || w.id === value).map(w => `<option value="${esc(w.id)}" ${w.id === value ? 'selected' : ''}>${esc(w.name)}${w.archived ? ' (arsip)' : ''}</option>`).join('') +
      `<option value="no-cash" ${value === null ? 'selected' : ''}>Kredit / PayLater (tanpa mengurangi kas)</option>`;
  }
  function walletField(id, selected, method) {
    return `<div class="field"><label for="${id}">Sumber dana / dompet</label><select id="${id}" class="select">${walletOptions(selected, method)}</select><small class="text-muted">Pilih dompet yang digunakan. Pembelian kredit yang selesai akan masuk Transaksi dan Utang; kas berkurang saat tagihan dibayar.</small></div>`;
  }
  function readWallet(id) { const value = document.getElementById(id).value; return value === 'no-cash' ? null : value; }
  function suggestOnMethod(methodEl, walletEl) {
    let manual = false;
    walletEl.addEventListener('change', () => { manual = true; });
    methodEl.addEventListener('change', () => {
      if (manual) return;
      const v = W.suggest(activeWallets(), methodEl.value);
      walletEl.value = v === null ? 'no-cash' : v;
      syncCustomSelect(walletEl);
    });
  }

  function getAvailableYears() {
    const yrs = new Set([new Date().getFullYear()]);
    ArtaLedger.rows(state).forEach(t => {
      const y = Number((t.date || '').slice(0, 4));
      if (y >= 2020 && y <= 2035) yrs.add(y);
    });
    return Array.from(yrs).sort((a, b) => a - b);
  }

  function getSelectedYearMonth(yId, mId) {
    const yEl = document.getElementById(yId);
    const mEl = document.getElementById(mId);
    return {
      year: (yEl && yEl.value) || String(new Date().getFullYear()),
      month: (mEl && mEl.value) || String(new Date().getMonth() + 1).padStart(2, '0')
    };
  }

  const txMatchesPeriod = ArtaTransactions.matchesPeriod;

  /* ===== TOAST ===== */
  function showToast(msg, undoFn) {
    const toast = document.getElementById('toast');
    const msgEl = document.getElementById('toast-msg');
    const btn = document.getElementById('toast-undo-btn');
    const bar = document.getElementById('toast-progress');
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    msgEl.textContent = msg;
    undoAction = undoFn || null;
    if (undoAction) {
      btn.style.display = 'inline-flex';
      bar.style.display = 'block';
      bar.classList.remove('run');
      void bar.offsetWidth;
      bar.classList.add('run');
    } else {
      btn.style.display = 'none';
      bar.style.display = 'none';
    }
    toast.classList.add('show');
    undoTimer = setTimeout(() => {
      toast.classList.remove('show');
      undoAction = null;
    }, undoAction ? 5000 : 4200);
  }

  /* ===== THEME & PRIVACY EYE ===== */
  function applyTheme(mode) {
    const valid = (mode === 'light' || mode === 'dark' || mode === 'system') ? mode : 'light';
    lsSet(THEME_KEY, valid);
    const resolved = valid === 'system'
      ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light')
      : valid;
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.setAttribute('data-theme-mode', valid);
    const mc = document.getElementById('meta-theme-color');
    if (mc) mc.setAttribute('content', resolved === 'dark' ? '#17151C' : '#702D43');

    const moon = document.getElementById('icon-moon');
    const sun = document.getElementById('icon-sun');
    if (moon && sun) {
      moon.style.display = resolved === 'dark' ? 'none' : 'block';
      sun.style.display = resolved === 'dark' ? 'block' : 'none';
    }
    const sbLbl = document.getElementById('sidebar-theme-label');
    if (sbLbl) sbLbl.textContent = valid === 'system' ? 'Tema: Sistem' : (resolved === 'dark' ? 'Tema: Gelap' : 'Tema: Terang');
    document.querySelectorAll('.theme-card').forEach(b => {
      b.setAttribute('aria-pressed', b.dataset.themeChoice === valid ? 'true' : 'false');
    });
    document.querySelectorAll('.menu-theme-btn').forEach(b => {
      b.setAttribute('aria-pressed', b.dataset.themeChoice === valid ? 'true' : 'false');
    });
    if (activeView === 'beranda') renderDonut();
  }

  function applyHideAmounts(hide) {
    if (hide) document.documentElement.setAttribute('data-hide-amounts', '1');
    else document.documentElement.removeAttribute('data-hide-amounts');
    lsSet(HIDE_KEY, hide ? '1' : '0');
    const eye = document.getElementById('btn-privacy-eye');
    if (eye) { eye.setAttribute('aria-pressed', String(hide)); eye.setAttribute('aria-label', hide ? 'Tampilkan nominal' : 'Sembunyikan nominal'); eye.title = eye.getAttribute('aria-label'); }
    const eo = document.getElementById('eye-open');
    const ec = document.getElementById('eye-closed');
    if (eo && ec) {
      eo.style.display = hide ? 'none' : 'block';
      ec.style.display = hide ? 'block' : 'none';
    }
  }

  /* ===== CUSTOM THEMED DROPDOWN PICKER (SINGLE PORTAL) ===== */
  function getPickerTitleForSelect(sel) {
    const aria = sel.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const id = sel.id;
    if (id) {
      const lbl = document.querySelector(`label[for="${id}"]`);
      if (lbl && lbl.textContent.trim()) return 'Pilih ' + lbl.textContent.trim();
    }
    return 'Pilih Opsi';
  }

  function enhanceCustomSelect(sel) {
    if (!sel || sel.tagName !== 'SELECT') return;
    if (sel.dataset.csEnhanced === '1') {
      syncCustomSelect(sel);
      return;
    }
    sel.dataset.csEnhanced = '1';
    sel.classList.add('cselect-native');
    sel.tabIndex = -1;
    sel.setAttribute('aria-hidden', 'true');
    const wrap = document.createElement('div');
    wrap.className = 'cselect-wrap' + (sel.dataset.compact === '1' ? ' compact' : '');
    if (sel.style.minWidth) wrap.style.minWidth = sel.style.minWidth;
    if (sel.style.width === 'auto') wrap.style.width = 'auto';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cselect-trigger';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'cpicker-backdrop');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = `<span class="cselect-label"></span><svg class="cselect-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;

    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    wrap.appendChild(btn);

    btn.addEventListener('click', () => openCustomPicker(sel, btn));
    sel.addEventListener('change', () => syncCustomSelect(sel));
    syncCustomSelect(sel);
  }

  function syncCustomSelect(sel) {
    if (!sel) return;
    const wrap = sel.closest('.cselect-wrap');
    if (!wrap) return;
    const lbl = wrap.querySelector('.cselect-label');
    if (!lbl) return;
    const opt = sel.options[sel.selectedIndex];
    lbl.textContent = opt ? opt.textContent : 'Pilih...';
    const trigger = wrap.querySelector('.cselect-trigger');
    trigger.disabled = sel.disabled;
    trigger.setAttribute('aria-label', getPickerTitleForSelect(sel) + ': ' + lbl.textContent);
    trigger.setAttribute('aria-invalid', sel.getAttribute('aria-invalid') || 'false');
    if (sel.getAttribute('aria-invalid') !== 'true') trigger.removeAttribute('aria-describedby');
  }

  function enhanceAllSelects(root) {
    (root || document).querySelectorAll('select').forEach(enhanceCustomSelect);
  }

  function openCustomPicker(sel, triggerBtn) {
    if (sel.disabled) return;
    currentPickerSelect = { sel, triggerBtn };
    const backdrop = document.getElementById('cpicker-backdrop');
    const titleEl = document.getElementById('cpicker-title');
    const listEl = document.getElementById('cpicker-list');
    titleEl.textContent = getPickerTitleForSelect(sel);
    listEl.innerHTML = Array.from(sel.options).map((opt, idx) => {
      const selected = idx === sel.selectedIndex;
      return `<button type="button" class="cpicker-opt ${selected ? 'selected' : ''}" role="option" aria-selected="${selected}" data-idx="${idx}" data-val="${esc(opt.value)}" ${opt.disabled || opt.parentElement.disabled ? 'disabled' : ''}>
        <span class="cpicker-opt-left"><span class="cpicker-dot"></span><span>${esc(opt.textContent)}</span></span>
        ${selected ? '<span class="cpicker-check" aria-hidden="true">✓</span>' : ''}
      </button>`;
    }).join('');
    triggerBtn.setAttribute('aria-expanded', 'true');
    backdrop.classList.add('open');

    listEl.querySelectorAll('.cpicker-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (sel.selectedIndex !== idx) {
          sel.selectedIndex = idx;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncCustomSelect(sel);
        closeCustomPicker();
      });
    });
    const refKey = /^(tx|o|a)-method$/.test(sel.id)?'paymentMethods':sel.id==='tx-cat'||sel.id==='tx-category'?(document.getElementById('tx-type')?.value==='Pemasukan'?'categoriesIncome':'categoriesExpense'):sel.id==='o-category'?'categoriesExpense':sel.id==='tg-icon'?'targetIcons':/^(tx|o|a)-wallet$|^tr-(from|to)$|^sp-(source|destination)$|^pay-credit-wallet$/.test(sel.id)||(/^sp-[ab]$/.test(sel.id)&&document.getElementById('sp-mode-wallet')?.getAttribute('aria-selected')==='true')?'wallets':null;
    if(refKey){const add=document.createElement('button');add.type='button';add.className='btn btn-outline picker-add';add.textContent=refKey==='wallets'?'+ Tambah dompet':refKey==='targetIcons'?'+ Tambah ikon':refKey==='paymentMethods'?'+ Tambah metode bayar':'+ Tambah kategori';listEl.append(add);
      add.onclick=async()=>{closeCustomPicker();const name=await askConfirm(add.textContent,refKey==='targetIcons'?'Masukkan satu emoji dari keyboard perangkat.':'Nama baru akan tersedia di akun ini.','Tambah',{value:''});if(typeof name!=='string'||!name.trim())return;
        if(refKey==='targetIcons'&&(!/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)/u.test(name)||(typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('id',{granularity:'grapheme'}).segment(name)].length!==1:/[a-z]/i.test(name))))return showToast('Masukkan satu emoji saja');
        if(Object.hasOwn(Object.prototype,name)||name==='prototype')return showToast('Nama tidak valid');
        const list=state[refKey]||(state[refKey]=[]);let value=name;
        if(refKey==='wallets'){if(list.some(w=>w.name.toLowerCase()===name.toLowerCase()))return showToast('Dompet sudah ada, periksa juga arsip');value=W.newId();list.push({id:value,name,initial:0,archived:false});}
        else {if(list.some(v=>v.toLowerCase()===name.toLowerCase())||[...sel.options].some(o=>o.value===name))return showToast('Pilihan sudah ada');list.push(name);}
        if(!saveState({keepForm:true}))return;sel.add(new Option(name,value));sel.value=value;syncCustomSelect(sel);sel.dispatchEvent(new Event('change',{bubbles:true}));showToast('Pilihan ditambahkan');
        if(refKey==='wallets')document.querySelectorAll('select').forEach(other=>{if(other!==sel&&(/^(tx|o|a)-wallet$|^tr-(from|to)$|^sp-(source|destination)$|^pay-credit-wallet$/.test(other.id)||(/^sp-[ab]$/.test(other.id)&&document.getElementById('sp-mode-wallet')?.getAttribute('aria-selected')==='true'))&&![...other.options].some(o=>o.value===value)){other.add(new Option(name,value));syncCustomSelect(other);}});
      };}
    const activeOpt = listEl.querySelector('.cpicker-opt.selected:not(:disabled)') || listEl.querySelector('.cpicker-opt:not(:disabled)');
    (activeOpt || listEl.querySelector('.picker-add') || document.getElementById('cpicker-close')).focus();
  }

  function closeCustomPicker() {
    const backdrop = document.getElementById('cpicker-backdrop');
    backdrop.classList.remove('open');
    if (currentPickerSelect && currentPickerSelect.triggerBtn) {
      currentPickerSelect.triggerBtn.setAttribute('aria-expanded', 'false');
      currentPickerSelect.triggerBtn.focus();
    }
    currentPickerSelect = null;
  }

  /* ===== MODAL / BOTTOM SHEET (SINGLE SWIPE-DOWN HANDLER) ===== */
  function askConfirm(title, message, okLabel, opts = {}) {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.className = 'ask-overlay';
      box.innerHTML = `<div class="ask-box" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p></p>
        <div class="ask-actions"><button type="button" class="btn btn-outline">Batal</button><button type="button" class="btn btn-primary">${esc(okLabel)}</button></div></div>`;
      const p = box.querySelector('p');
      p.textContent = message;
      p.hidden = !message;
      const dlg = box.querySelector('.ask-box');
      dlg.classList.add('themed');
      if (opts.danger) dlg.classList.add('danger');
      const input = opts.value === undefined ? null : document.createElement('input');
      if (input) { input.className = 'input'; input.value = opts.value; input.maxLength = 40; input.setAttribute('aria-label', title); p.after(input);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(input.value.trim()); } }); }
      const [no, yes] = box.querySelectorAll('button');
      const previousFocus=document.activeElement;
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if(e.key==='Tab'){const controls=[...dlg.querySelectorAll('button,input')].filter(x=>!x.disabled);const first=controls[0],last=controls.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}} };
      const done = v => { document.removeEventListener('keydown', onKey, true); box.remove(); previousFocus?.focus(); resolve(input && v === false ? null : v); };
      document.addEventListener('keydown', onKey, true);
      box.addEventListener('click', e => { if (e.target === box) done(false); });
      no.addEventListener('click', () => done(false));
      yes.addEventListener('click', () => done(input ? input.value.trim() : true));
      if(typeof opts.backup==='function'){const backup=document.createElement('button');backup.type='button';backup.className='btn btn-outline ask-backup';backup.textContent='Cadangkan JSON dulu';backup.addEventListener('click',()=>{done(false);opts.backup();});dlg.appendChild(backup);}
      document.body.appendChild(box);
      if (input) { input.focus(); input.select(); } else no.focus();
    });
  }

  function openModal(title, html) {
    if (!document.getElementById('modal-backdrop').classList.contains('open')) modalReturnFocus = document.activeElement;
    txDraftBaseline = null;
    document.getElementById('modal-title').textContent = title;
    const body = document.getElementById('modal-body');
    body.innerHTML = html;
    const dlg = document.getElementById('modal-dialog');
    dlg.style.transform = '';
    document.getElementById('modal-backdrop').classList.add('open');
    enhanceAllSelects(body);
    body.scrollTop = 0;
    document.getElementById('btn-modal-close').focus({preventScroll:true});
  }

  function txDraft() {
    const form = document.getElementById('form-tx');
    return form ? JSON.stringify([...form.querySelectorAll('input:not([type=file]),select,textarea')].map(el => [el.id, el.type === 'checkbox' ? el.checked : el.value])) : null;
  }
  async function requestCloseModal() {
    document.getElementById('modal-dialog').style.transform = '';
    if (dismissPending) return;
    if (txDraftBaseline !== null && txDraft() !== txDraftBaseline) {
      dismissPending = true;
      try { if (!await askConfirm('Buang perubahan?', 'Perubahan transaksi belum disimpan. Kembali untuk melanjutkan pencatatan.', 'Buang perubahan', {danger:true})) return; }
      finally { dismissPending = false; }
    }
    closeModal();
  }

  function closeModal() {
    if (typeof abortActiveScan === 'function') abortActiveScan();
    document.getElementById('modal-backdrop').classList.remove('open');
    document.getElementById('modal-dialog').style.transform = '';
    txDraftBaseline = null;
    if (modalReturnFocus?.isConnected) modalReturnFocus.focus({preventScroll:true});
    modalReturnFocus = null;
  }

  function setupSheetSwipe() {
    const grab = document.getElementById('sheet-grab');
    const head = document.getElementById('modal-head');
    const dlg = document.getElementById('modal-dialog');
    let startY = null;
    let deltaY = 0;

    function onStart(e) {
      if (e.target.closest('button')) return;
      startY = e.touches[0].clientY;
      deltaY = 0;
      dlg.style.transition = 'none';
    }
    function onMove(e) {
      if (startY === null) return;
      deltaY = Math.max(0, e.touches[0].clientY - startY);
      dlg.style.transform = `translateY(${deltaY}px)`;
    }
    function onEnd() {
      if (startY === null) return;
      dlg.style.transition = '';
      if (deltaY > 110) requestCloseModal();
      else dlg.style.transform = '';
      startY = null; deltaY = 0;
    }

    [grab, head].forEach(el => {
      if (!el) return;
      el.addEventListener('touchstart', onStart, { passive: true });
      el.addEventListener('touchmove', onMove, { passive: true });
      el.addEventListener('touchend', onEnd);
    });
  }

  /* ===== NAVIGATION & FULL MENU PANEL (OPSI 1) ===== */
  const VIEW_LABELS = {
    beranda: 'BERANDA',
    transaksi: 'TRANSAKSI',
    anggaran: 'ANGGARAN',
    piutang: 'UTANG & PIUTANG',
    belanja: 'BELANJA ONLINE',
    atur: 'ATUR'
  };
  let headerDateStr = '';

  function updateHeaderSub() {
    const lbl = document.getElementById('mobile-date-label');
    if (lbl && headerDateStr) {
      lbl.textContent = headerDateStr;
    }
  }

  function openMenu() {
    const bd = document.getElementById('menu-backdrop');
    const toggle = document.getElementById('btn-menu-toggle');
    if (!bd) return;
    bd.inert = false;
    bd.removeAttribute('inert');
    bd.classList.add('open');
    bd.setAttribute('aria-hidden', 'false');
    document.body.classList.add('menu-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
    const closeBtn = document.getElementById('btn-menu-close');
    if (closeBtn) setTimeout(() => closeBtn.focus(), 40);
  }

  function closeMenu(restoreFocus) {
    const bd = document.getElementById('menu-backdrop');
    const toggle = document.getElementById('btn-menu-toggle');
    if (!bd || !bd.classList.contains('open')) return;
    bd.classList.remove('open');
    bd.setAttribute('aria-hidden', 'true');
    bd.inert = true;
    bd.setAttribute('inert', '');
    document.body.classList.remove('menu-open');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      if (restoreFocus) toggle.focus();
    }
  }

  function setupMenuSwipe() {
    const panel = document.getElementById('menu-panel');
    if (!panel) return;
    let sx = 0, sy = 0, tracking = false;
    panel.addEventListener('touchstart', (e) => {
      if (!document.getElementById('menu-backdrop').classList.contains('open')) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    panel.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (dx < -75 && Math.abs(dx) > Math.abs(dy) * 1.3) closeMenu(true);
    }, { passive: true });
  }

  function fabAction() {
    const view = (document.querySelector('.view-panel.active') || {}).id;
    if (view === 'view-transaksi') return null; // sudah ada tombol Catat transaksi
    if (view === 'view-piutang') return null;
    if (view === 'view-beranda') return ['Catat transaksi baru', () => openTxModal()];
    if (view === 'view-belanja') return null; // sudah ada tombol Catat pesanan
    if (view === 'view-piutang') return ['Catat piutang', () => openDebtModal()];
    if (!document.getElementById('panel-targets').hidden && view !== 'view-atur') return ['Tambah target', () => openTargetModal()];
    return null;
  }
  function updateFab() {
    const fab = document.getElementById('fab-add-tx'), a = fabAction();
    fab.hidden = !a;
    if (a) { fab.setAttribute('aria-label', a[0]); fab.title = a[0]; }
  }

  function switchView(name, skipShimmer) {
    setTimeout(updateFab, 0);
    if (!VIEWS.includes(name)) return;
    activeView = name;
    closeMenu(false);
    updateHeaderSub();

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.setAttribute('aria-selected', btn.dataset.view === name ? 'true' : 'false');
    });
    document.querySelectorAll('.view-panel').forEach(p => {
      p.classList.toggle('active', p.id === `view-${name}`);
    });

    // Local views render synchronously; do not show a fake loading state.
    document.getElementById(`view-${name}`).classList.remove('is-loading');
    renderAll();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ===== POPULATE PERIOD DROPDOWNS ===== */
  function populatePeriodSelectors(preserve) {
    const years = getAvailableYears();
    const curY = String(new Date().getFullYear());
    const curM = String(new Date().getMonth() + 1).padStart(2, '0');

    ['dash-year','tx-filter-year','budget-year'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = preserve ? sel.value : (id === 'tx-filter-year' ? 'all' : curY);
      let opts = id === 'tx-filter-year' ? '<option value="all">Semua</option>' : '';
      years.forEach(y => { opts += `<option value="${y}">${y}</option>`; });
      sel.innerHTML = opts;
      sel.value = Array.from(sel.options).some(o => o.value === prev) ? prev : (id === 'tx-filter-year' ? 'all' : String(years[0]));
      enhanceCustomSelect(sel);
    });

    ['dash-month','tx-filter-month','budget-month'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = preserve ? sel.value : (id === 'tx-filter-month' ? 'all' : curM);
      let opts = `<option value="all">Semua Bulan</option>`;
      MONTHS_ID.forEach((m, i) => {
        const val = String(i + 1).padStart(2, '0');
        opts += `<option value="${val}">${m}</option>`;
      });
      sel.innerHTML = opts;
      sel.value = Array.from(sel.options).some(o => o.value === prev) ? prev : curM;
      enhanceCustomSelect(sel);
    });
  }

  /* ===== THEMATIC FINANCIAL SVG ICONS (NO SIGNAL BARS) ===== */
  function walletIconSVG(name) {
    if (name === 'Rekening Bank') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 10h18L12 4 3 10z"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 18h18M2 21h20"/>
      </svg>`;
    }
    if (name === 'E-Wallet') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M9 17.5h6"/><rect x="8.5" y="7" width="7" height="5" rx="1"/>
      </svg>`;
    }
    return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>
    </svg>`;
  }

  /* ===== RENDER: BERANDA ===== */
  function renderBeranda() {
    const { year, month } = getSelectedYearMonth('dash-year', 'dash-month');
    const bal = computeWalletBalances();
    const totalBal = Object.values(bal).reduce((a, b) => a + b, 0);
    const unresolved = state.transactions.filter(t => t.walletId === '');
    const visible = state.wallets.filter(w => !w.archived || (bal[w.id] || 0) !== 0);
    if (heroWallet !== 'Semua' && heroWallet !== W.UNASSIGNED && !visible.some(w => w.id === heroWallet)) heroWallet = 'Semua';
    if (heroWallet === W.UNASSIGNED && !unresolved.length) heroWallet = 'Semua';
    document.getElementById('hero-wallet-tabs').innerHTML = [{id:'Semua',name:'Semua'}, ...visible, ...(unresolved.length ? [{id:W.UNASSIGNED,name:'Belum ditentukan'}] : [])].map(w => `<button type="button" class="hero-tab" data-hw="${esc(w.id)}">${esc(w.name)}</button>`).join('');
    const activeBal = heroWallet === 'Semua' ? totalBal : (bal[heroWallet] || 0);

    // Planned / COD total (all upcoming or wallet-specific)
    const plannedAll = state.transactions.filter(t => t.type === 'Pengeluaran' && t.status === 'Terencana');
    const plannedTotal = plannedAll
      .filter(t => t.walletId !== null && (heroWallet === 'Semua' || (t.walletId || (t.walletId === '' ? W.UNASSIGNED : null)) === heroWallet))
      .reduce((a, t) => a + t.amount, 0);

    document.getElementById('hero-wallet-scope').textContent = heroWallet === 'Semua' ? 'Semua Dompet' : walletName(heroWallet);
    document.getElementById('hero-bal-lbl').textContent = heroWallet === 'Semua' ? 'Saldo Saat Ini' : `Saldo ${walletName(heroWallet)}`;
    document.getElementById('kpi-total-saldo').textContent = formatRupiah(activeBal);
    document.getElementById('sidebar-total-saldo').textContent = formatRupiah(totalBal);
    const plannedAllTotal = plannedAll.filter(t => t.walletId !== null).reduce((a, t) => a + t.amount, 0);
    const menuBalEl = document.getElementById('menu-total-saldo');
    const menuSafeEl = document.getElementById('menu-safe-saldo');
    if (menuBalEl) menuBalEl.textContent = formatRupiah(totalBal);
    if (menuSafeEl) { menuSafeEl.textContent = formatRupiah(totalBal - plannedAllTotal); const safeRow=menuSafeEl.closest('.menu-saldo-safe'); if(safeRow) safeRow.hidden = (totalBal - plannedAllTotal) === totalBal; }
    document.getElementById('kpi-safe-val').textContent = formatRupiah(activeBal - plannedTotal);
    document.getElementById('kpi-saldo-proyeksi').hidden = !plannedTotal;

    document.querySelectorAll('.hero-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.hw === heroWallet);
    });

    // Monthly spending limit progress in Hero Card
    const expPeriodLunas = state.transactions
      .filter(t => t.type === 'Pengeluaran' && t.status === 'Lunas' && txMatchesPeriod(t, year, month))
      .reduce((a, t) => a + t.amount, 0);
    const limit = Number(state.spendingLimit) || 0;
    const pctLimit = limit ? Math.min(100, Math.round((expPeriodLunas / limit) * 100)) : 0;
    document.getElementById('hero-limit-text').innerHTML = limit ? `${formatRupiah(expPeriodLunas)} / ${formatRupiah(limit)}`
      : 'Belum diatur';
    const fill = document.getElementById('hero-limit-fill');
    fill.style.width = `${pctLimit}%`;
    fill.classList.toggle('over', limit > 0 && expPeriodLunas > limit);

    // First-run onboarding hint
    const hint = document.getElementById('first-run-hint');
    let hintClosed = false;
    try { hintClosed = localStorage.getItem(UKEY('hint')) === '1'; } catch (e) {}
    const hasAnyData = state.transactions.length > 0 || state.debts.length > 0 || (state.onlineOrders && state.onlineOrders.length > 0) || totalBal !== 0;
    hint.style.display = hasAnyData || hintClosed || state.wallets.some(w => Number(w.initial) > 0) ? 'none' : 'block';

    // KPI Dot-Matrix Cards (Bulanan vs Tahunan)
    renderDotMatrixCard('inc', 'dot-matrix-inc', 'tip-inc', 'kpi-inc-scope', 'kpi-pemasukan', 'kpi-pemasukan-sub', 'Pemasukan', year, month);
    renderDotMatrixCard('exp', 'dot-matrix-exp', 'tip-exp', 'kpi-exp-scope', 'kpi-pengeluaran', 'kpi-pengeluaran-sub', 'Pengeluaran', year, month);

    // Queue badge counts across navs
    const qCount = plannedAll.length;
    document.querySelectorAll('.swipe-guide').forEach(el => { el.hidden = !qCount; });
    ['queue-count-badge','menu-queue-badge','hamburger-badge','sidebar-queue-badge'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = String(qCount);
      if (id !== 'queue-count-badge') el.style.display = qCount > 0 ? 'inline-grid' : 'none';
    });

    // Render Needs You Queue (COD)
    const qEl = document.getElementById('needs-you-queue');
    if (plannedAll.length === 0) {
      qEl.innerHTML = `<div class="empty-box" style="padding:18px">Tidak ada yang perlu diselesaikan 🎉</div>`;
    } else {
      const sorted = [...plannedAll].sort((a, b) => a.date.localeCompare(b.date));
      qEl.innerHTML = sorted.map(t => `
        <div class="queue-swipe-wrap" data-id="${esc(t.id)}">
          <div class="queue-bg" aria-hidden="true">
            <span class="queue-bg-left">✓ Selesai</span>
            <span class="queue-bg-right">Edit ✎</span>
          </div>
          <div class="queue-item" data-qid="${esc(t.id)}">
            <div class="queue-info">
              <div class="queue-title">${esc(t.desc)}</div>
              <div class="queue-meta">${formatDateID(t.date)} · ${esc(t.method)}</div>
            </div>
            <div class="queue-right">
              <div class="queue-amt tabular money-val">${formatRupiah(t.amount)}</div>
            </div>
          </div>
        </div>
      `).join('');
      attachQueueSwipeHandlers();
    }

    // Saldo Dompet
    const wEl = document.getElementById('dash-wallets');
    wEl.innerHTML = visible.map(w => {
      const amt = bal[w.id] || 0;
      const cls = amt < 0 ? 'neg' : (amt === 0 ? 'zero' : '');
      const iconCls = w.name === 'Rekening Bank' ? 'bank' : (w.name === 'E-Wallet' ? 'ewallet' : '');
      return `<div class="wallet-row" role="button" tabindex="0" data-wallet="${esc(w.id)}">
        <div class="wallet-left">
          <div class="wallet-icon-box ${iconCls}">${walletIconSVG(w.name)}</div>
          <div style="min-width:0">
            <div class="wallet-name">${esc(w.name)}${w.archived ? ' (arsip)' : ''}</div>
            
          </div>
        </div>
        <div class="wallet-amt tabular money-val ${cls}">${formatRupiah(amt)}</div><span class="chev" aria-hidden="true">›</span>
      </div>`;
    }).join('') + (unresolved.length ? `<div class="wallet-row" role="button" tabindex="0" data-wallet="${W.UNASSIGNED}"><div><strong>Belum ditentukan</strong><div class="wallet-sub">${unresolved.length} transaksi — saldo per dompet belum pasti; edit di Transaksi</div></div><strong class="money-val">${formatRupiah(bal[W.UNASSIGNED] || 0)}</strong></div>` : '') + (!visible.length && !unresolved.length ? '<p class="text-muted">Belum ada dompet aktif. Ketuk Saldo awal untuk menambahkan dompet.</p>' : '');

    // Donut & Piutang
    renderDonut();
    ['utang', 'piutang'].forEach(k => {
      const list = state.debts.filter(d => !d.lunas && (d.jenis || 'piutang') === k);
      document.getElementById(`dash-${k}-total`).textContent = formatRupiah(list.reduce((a, d) => a + Math.max(0, d.amount - d.paid), 0));
      const el = document.getElementById(`dash-${k}-total`); el.style.setProperty('--n', el.textContent.length);
      document.getElementById(`dash-${k}-count`).textContent = `${list.length} ${k} aktif`;
    });
  }

  function renderDotMatrixCard(kind, gridId, tipId, scopeId, valId, subId, typeLabel, year, month) {
    const scope = document.getElementById(scopeId).value;
    const isYearly = scope === 'tahunan';
    const total = state.transactions
      .filter(t => t.type === typeLabel && t.status === 'Lunas' && txMatchesPeriod(t, year, isYearly ? 'all' : month))
      .reduce((a, t) => a + t.amount, 0);

    document.getElementById(valId).textContent = formatRupiah(total);
    document.getElementById(subId).textContent = isYearly
      ? `Tercatat · Tahun ${year}`
      : `Tercatat · ${month === 'all' ? year : (MONTHS_SHORT[Number(month) - 1] || '') + ' ' + year}`;

    // Build 6 visual columns
    let cols = [];
    if (isYearly) {
      for (let q = 0; q < 6; q++) {
        const m1 = String(q * 2 + 1).padStart(2, '0');
        const m2 = String(q * 2 + 2).padStart(2, '0');
        const sum = state.transactions
          .filter(t => t.type === typeLabel && t.status === 'Lunas' && (txMatchesPeriod(t, year, m1) || txMatchesPeriod(t, year, m2)))
          .reduce((a, t) => a + t.amount, 0);
        cols.push({ label: `${MONTHS_SHORT[q * 2]}–${MONTHS_SHORT[q * 2 + 1]}`, short: MONTHS_SHORT[q * 2], val: sum });
      }
    } else {
      const mIdx = month === 'all' ? new Date().getMonth() : Number(month) - 1;
      for (let back = 5; back >= 0; back--) {
        const dt = new Date((Number(year) || new Date().getFullYear()), mIdx - back, 1);
        const yy = String(dt.getFullYear());
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const sum = state.transactions
          .filter(t => t.type === typeLabel && t.status === 'Lunas' && txMatchesPeriod(t, yy, mm))
          .reduce((a, t) => a + t.amount, 0);
        cols.push({ label: `${MONTHS_SHORT[dt.getMonth()]} ${yy}`, short: MONTHS_SHORT[dt.getMonth()], val: sum });
      }
    }

    const maxVal = Math.max(1, ...cols.map(c => c.val));
    const ROWS = 5;
    const grid = document.getElementById(gridId);
    const tip = document.getElementById(tipId);

    grid.innerHTML = cols.map((c, idx) => {
      const h = c.val > 0 ? 14 + Math.round((c.val / maxVal) * 38) : 10;
      return `<div class="dot-col" data-cidx="${idx}" tabindex="0" aria-label="${esc(c.label)}: ${formatRupiah(c.val)}">
        <span class="bar ${c.val > 0 ? kind : ''}" style="height:${h}px"></span>
        <span class="dot-col-lbl">${esc(c.short)}</span>
      </div>`;
    }).join('');

    grid.querySelectorAll('.dot-col').forEach(el => {
      const showTip = () => {
        const c = cols[Number(el.dataset.cidx)];
        const hide = document.documentElement.getAttribute('data-hide-amounts') === '1';
        tip.textContent = `${c.label}: ${hide ? '••••' : formatRupiah(c.val)}`;
        tip.classList.add('show');
        el.classList.add('active');
      };
      const hideTip = () => { tip.classList.remove('show'); el.classList.remove('active'); };
      el.addEventListener('mouseenter', showTip);
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('focus', showTip);
      el.addEventListener('blur', hideTip);
      el.addEventListener('click', showTip);
    });
  }

  function renderDonut() {
    const { year, month } = getSelectedYearMonth('dash-year', 'dash-month');
    const lbl = month === 'all' ? `TAHUN ${year}` : `${(MONTHS_SHORT[Number(month) - 1] || '').toUpperCase()} ${year}`;
    document.getElementById('proporsi-sub').textContent = lbl;

    const box = document.getElementById('chart-proportion');
    const sel = document.getElementById('prop-type');
    sel.onchange = renderDonut;
    const types = sel.value === 'Keduanya' ? ['Pengeluaran', 'Pemasukan'] : [sel.value];
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    box.innerHTML = '';

    types.forEach(type => {
      const map = {};
      let total = 0;
      state.transactions.forEach(t => {
        if (t.type !== type || t.status !== 'Lunas') return;
        if (!txMatchesPeriod(t, year, month)) return;
        map[t.category] = (map[t.category] || 0) + t.amount;
        total += t.amount;
      });
      const part = document.createElement('div');
      part.className = 'prop-part';
      box.appendChild(part);
      const head = types.length > 1 ? `<h3 class="prop-title ${type === 'Pemasukan' ? 'in' : ''}">${type}</h3>` : '';
      if (total <= 0) {
        part.innerHTML = head + `<div class="empty-box" style="padding:20px">Belum ada ${type.toLowerCase()} lunas pada periode ini.</div>`;
        return;
      }
      const palette = type === 'Pemasukan' ? ['#2f5c45', '#4f8270', '#78a592', '#a9c9bb', '#cfe2d9'] : (dark ? ['#b8577a', '#cf7f9b', '#dfa5b8', '#eccbd6'] : ['#722d43', '#a85a72', '#c58b9b', '#e4bcc7']);
      const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
      const named = entries.filter(e => e[0] !== 'Lainnya');
      const top = named.slice(0, 3);
      const rest = total - top.reduce((a, e) => a + e[1], 0);
      if (rest > 0) top.push(['Lainnya', rest]);
      const key = 'all' + type;
      const showAll = box.dataset[key] === '1';
      const rows = showAll ? entries : top;
      const R = 65, C = 2 * Math.PI * R;
      let offset = 0;
      const circles = rows.map(([cat, val], i) => {
        const frac = val / total;
        const svg = `<circle cx="77" cy="77" r="${R}" fill="none" stroke="${palette[i % palette.length]}" stroke-width="14" stroke-dasharray="${Math.max(0, frac * C - (rows.length > 1 ? 1.5 : 0)).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 77 77)"/>`;
        offset += frac * C;
        return svg;
      }).join('');
      const amt = formatRupiah(total);
      part.innerHTML = head + `<div class="donut-wrap">
        <div class="donut-svg-box">
          <svg viewBox="0 0 154 154" width="154" height="154" aria-hidden="true">${circles}</svg>
          <div class="donut-center"><span class="donut-center-lbl">Total<br>${type}</span><span class="donut-center-val tabular money-val" style="font-size:${Math.min(15, Math.floor(175 / amt.length))}px">${amt}</span></div>
        </div>
        <div class="donut-legend">${rows.map(([cat, val], i) => `
          <div class="prop-row"><span class="legend-swatch" style="background:${palette[i % palette.length]}"></span><span class="prop-name">${esc(cat)}</span><span class="tabular money-val">${formatRupiah(val)}</span><b class="tabular">${Math.round((val / total) * 100)}%</b></div>`).join('')}
        </div>
      </div>${named.length > 3 ? '<button type="button" class="see-all">' + (showAll ? 'Tutup rincian' : 'Lihat Semua') + '</button>' : ''}`;
      const more = part.querySelector('.see-all');
      if (more) more.onclick = () => { box.dataset[key] = showAll ? '' : '1'; renderDonut(); };
    });
  }

  /* ===== QUEUE SWIPE HANDLERS ===== */
  function attachQueueSwipeHandlers() {
    document.querySelectorAll('.queue-item').forEach(item => {
      let sx = 0, dx = 0, active = false;
      item.addEventListener('touchstart', (e) => {
        if (e.target.closest('button')) return;
        sx = e.touches[0].clientX; dx = 0; active = true;
        item.classList.add('dragging');
      }, { passive: true });
      item.addEventListener('touchmove', (e) => {
        if (!active) return;
        dx = Math.max(-110, Math.min(110, e.touches[0].clientX - sx));
        item.style.transform = `translateX(${dx}px)`;
      }, { passive: true });
      item.addEventListener('touchend', () => {
        if (!active) return;
        active = false;
        item.classList.remove('dragging');
        const id = item.dataset.qid;
        if (dx > 72) {
          item.style.transform = 'translateX(120%)';
          item.style.opacity = '0';
          setTimeout(() => markTxPaid(id), 180);
        } else if (dx < -72) {
          item.style.transform = '';
          openTxModal(id);
        } else {
          item.style.transform = '';
        }
      });
    });
  }

  // Kembalikan fungsi untuk membatalkan
  function receiveOrder(tx) {
    const o = state.onlineOrders.find(x => x.txId === tx.id && x.scheme === 'COD' && x.status !== 'Diterima');
    if (!o) return () => {};
    o.status = 'Diterima';
    o.receivedDate = todayISO();
    return () => { o.status = 'Belum Diterima'; o.receivedDate = ''; };
  }

  function markTxPaid(id) {
    const tx = state.transactions.find(t => t.id === id);
    if (!tx) return;
    const prev = {
      status: tx.status,
      cek: tx.cek,
      syncStatus: tx.syncStatus,
      syncExpected: tx.syncExpected ? { ...tx.syncExpected } : undefined
    };
    if (tx.rowNumber) {
      tx.syncExpected = tx.syncExpected || txExpectedPayload(tx);
      tx.syncStatus = 'updated';
    }
    tx.status = 'Lunas';
    tx.cek = true;
    const undoOrder = receiveOrder(tx);
    if (!saveState()) return;
    renderAll();
    updateSyncUI();
    showToast('Ditandai Lunas (lokal) ✓', () => {
      undoOrder();
      tx.status = prev.status;
      tx.cek = prev.cek;
      tx.syncStatus = prev.syncStatus;
      if (prev.syncExpected) tx.syncExpected = prev.syncExpected;
      else delete tx.syncExpected;
      if (!saveState()) return;
      renderAll();
      updateSyncUI();
    });
  }

  /* ===== RENDER: TRANSAKSI ===== */
  function statusLabel(t) {
    if(t.type==='Transfer')return 'Transfer internal';
    if(t.type==='Pelunasan Kredit')return 'Pelunasan tagihan';
    if(t.credit&&t.status==='Lunas')return 'Pembelian kredit';
    return (t.status === 'Lunas' ? 'Sudah ' : 'Belum ') + (t.type === 'Pemasukan' ? 'diterima' : 'dibayar');
  }

  function renderTransaksi() {
    const q = (document.getElementById('tx-search').value || '').trim().toLowerCase();
    const y = document.getElementById('tx-filter-year').value;
    const m = document.getElementById('tx-filter-month').value;
    const tp = document.getElementById('tx-filter-type').value;
    const st = document.getElementById('tx-filter-status').value;
    const stSel = document.getElementById('tx-filter-status');
    const words = { Pemasukan: ['Sudah diterima', 'Belum diterima'], Pengeluaran: ['Sudah dibayar', 'Belum dibayar'] }[txQuickFilter] || ['Selesai', 'Belum Selesai'];
    [...stSel.options].forEach(o => { if (o.value === 'Lunas') o.textContent = words[0]; if (o.value === 'Terencana') o.textContent = words[1]; });
    syncCustomSelect(stSel);
    const active = ['tx-filter-year', 'tx-filter-month', 'tx-filter-type', 'tx-filter-status'].filter(id => document.getElementById(id).value !== 'all').length;
    const count = document.getElementById('tx-filter-count');
    count.hidden = !active;
    count.textContent = active;
    document.getElementById('btn-tx-reset').hidden = !active && !q && txQuickFilter==='all' && document.getElementById('tx-sort').value === 'date-desc';

    const sortMode = document.getElementById('tx-sort').value || 'date-desc';
    const filters={q,year:y,month:m,type:tp,status:st,quick:txQuickFilter,sort:sortMode};
    const queryKey=JSON.stringify(filters);
    if(queryKey!==txQueryKey){txPage=0;txQueryKey=queryKey;}
    const names=new Map(state.wallets.map(w=>[w.id,w.name]));
    const result=ArtaTransactions.query(ArtaLedger.rows(state),filters,id=>names.get(id)||walletName(id),txPage);
    txPage=result.page;
    const list=result.items;
    document.getElementById('tx-summary-line').innerHTML = `${result.count} Catatan · Pemasukan <span class="val-income money-val">${formatRupiah(result.income)}</span> · Pengeluaran <span class="val-expense money-val">${formatRupiah(result.expense)}</span>`;
    document.getElementById('tx-pagination').hidden=result.pages<=1;
    document.getElementById('tx-prev').disabled=txPage===0;
    document.getElementById('tx-next').disabled=txPage>=result.pages-1;
    document.getElementById('tx-page-label').textContent=`Halaman ${txPage+1} / ${result.pages} · ${result.count} transaksi`;

    const mob = document.getElementById('tx-list-mobile');
    const desk = document.getElementById('tx-list-desktop');

    if (list.length === 0) {
      const empty = (state.transactions.length || state.transfers.length) ? `<div class="empty-box"><strong>Tidak ada hasil yang cocok</strong><p>Coba ubah pencarian atau filter transaksi.</p></div>` : `<div class="empty-box"><strong>Belum ada transaksi</strong><p>Catat pemasukan atau pengeluaran pertama melalui tombol Catat transaksi.</p></div>`;
      mob.innerHTML = empty; desk.innerHTML = empty;
      return;
    }

    mob.innerHTML = list.map(t => {
      const isInc = t.type === 'Pemasukan';
      const stBadge = t.status === 'Lunas' ? 'badge-income' : 'badge-planned';
      return `<div class="tx-card">
        <div class="tx-card-top">
          <div style="min-width:0; flex:1">
            <div class="tx-title">${esc(t.desc)}</div>
            <div class="tx-meta">${formatDateID(t.date)} · ${esc(t.category)} · ${esc(t.method)} · ${esc(t.walletId === null ? "Non-kas" : walletName(t.walletId))}</div>
          </div>
          <div style="text-align:right; flex-shrink:0">
            <div class="tabular money-val ${t.transfer ? '' : isInc ? 'val-income' : 'val-expense'}" style="font-weight:800; font-size:14px">${t.transfer ? '↔ ' : isInc ? '+' : t.credit && t.walletId===null ? '' : '-'}${formatRupiah(t.amount)}</div>
            <div style="display:flex; gap:4px; justify-content:flex-end; flex-wrap:wrap; margin-top:2px">
              <span class="badge ${stBadge}">${statusLabel(t)}</span>
              ${!SHEETS_API_URL ? '' : t.syncStatus === 'new' ? '<span class="badge badge-primary" title="Belum dikirim ke Google Sheets">Baru · Lokal</span>' : (t.syncStatus === 'updated' ? '<span class="badge badge-planned" title="Perubahan belum dikirim ke Google Sheets">Diubah · Lokal</span>' : '')}
            </div>
          </div>
        </div>
        ${t.note ? `<div class="tx-note">Catatan: ${esc(t.note)}</div>` : ''}${t.walletId===null&&!t.credit&&t.type==='Pengeluaran' ? '<p class="text-muted">Kredit lama: periksa utang yang sudah dicatat sebelum menautkan ulang.</p>' : ''}
        <div class="tx-card-foot">
          <div class="row-wrap" style="gap:6px">
            ${t.transfer || t.type==='Pelunasan Kredit' ? '' : `<button type="button" class="btn btn-outline btn-sm" data-action="edit-tx" data-id="${esc(t.id)}">Edit</button>`}
            <button type="button" class="btn btn-danger-outline btn-sm" data-action="${t.transfer?'cancel-transfer':'del-tx'}" data-id="${esc(t.id)}">${t.transfer||t.type==='Pelunasan Kredit'?'Batalkan':'Hapus'}</button>
          </div>
        </div>
      </div>`;
    }).join('');

    desk.innerHTML = `<table>
      <thead><tr><th>Tanggal</th><th>Deskripsi &amp; Catatan</th><th>Kategori</th><th>Metode</th><th>Status</th><th class="num">Nominal</th><th>Aksi</th></tr></thead>
      <tbody>
        ${list.map(t => {
          const isInc = t.type === 'Pemasukan';
          const stBadge = t.status === 'Lunas' ? 'badge-income' : 'badge-planned';
          return `<tr>
            <td style="white-space:nowrap">${formatDateID(t.date)}</td>
            <td><div style="font-weight:600">${esc(t.desc)} ${t.syncStatus === 'new' ? '<span class="badge badge-primary" style="margin-left:4px">Baru</span>' : (t.syncStatus === 'updated' ? '<span class="badge badge-planned" style="margin-left:4px">Diubah</span>' : '')}</div>${t.note ? `<div class="text-muted" style="font-size:11.5px">${esc(t.note)}</div>` : ''}</td>
            <td>${esc(t.category)}</td>
            <td>${esc(t.method)}<div class="text-muted">${esc(t.walletId === null ? "Non-kas" : walletName(t.walletId))}</div></td>
            <td><span class="badge ${stBadge}">${statusLabel(t)}</span></td>
            <td class="num tabular money-val ${t.transfer ? '' : isInc ? 'val-income' : 'val-expense'}" style="font-weight:700">${t.transfer ? '↔ ' : isInc ? '+' : t.credit && t.walletId===null ? '' : '-'}${formatRupiah(t.amount)}</td>
            <td style="white-space:nowrap">
              ${t.transfer || t.type==='Pelunasan Kredit' ? '' : `<button type="button" class="btn btn-outline btn-sm" data-action="edit-tx" data-id="${esc(t.id)}">Edit</button>`}
              <button type="button" class="btn btn-danger-outline btn-sm" data-action="${t.transfer?'cancel-transfer':'del-tx'}" data-id="${esc(t.id)}">${t.transfer||t.type==='Pelunasan Kredit'?'Batalkan':'Hapus'}</button>
            </td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  }

  /* ===== RENDER: ANGGARAN & TARGET ===== */
  function renderAnggaran() {
    const { year, month } = getSelectedYearMonth('budget-year', 'budget-month');
    const bList = document.getElementById('budget-list');
    const activeCategories = Array.isArray(state.categoriesExpense) ? state.categoriesExpense : [];
    if (!activeCategories.length) {
      bList.innerHTML = `<div class="budget-empty"><strong>Belum ada kategori anggaran</strong>Mulai kelola pengeluaran dengan menambahkan kategori anggaran sesuai kebutuhanmu.<div style="margin-top:14px"><button type="button" class="btn btn-primary" id="btn-budget-empty-add">+ Tambah Kategori</button></div></div>`;
      document.getElementById('btn-budget-empty-add')?.addEventListener('click', () => openBudgetCategoryModal());
    } else {
      bList.innerHTML = activeCategories.map(cat => {
        const cfg = budgetFor(cat, year, month);
        const limit = Math.max(0, Number(cfg.amount) || 0);
        const spent = state.transactions.filter(t => t.type === 'Pengeluaran' && t.status === 'Lunas' && t.category === cat && txMatchesPeriod(t, year, month)).reduce((a,t)=>a+t.amount,0);
        const pct = limit > 0 ? (spent / limit) * 100 : 0;
        let badge = '<span class="badge badge-neutral">Belum Diatur</span>', barCls = 'unset';
        if (limit > 0) {
          if (pct > 100) { badge = `<span class="badge badge-expense">Overbudget (${Math.round(pct)}%)</span>`; barCls = 'over'; }
          else if (pct >= 80) { badge = `<span class="badge badge-planned">Waspada (${Math.round(pct)}%)</span>`; barCls = 'warn'; }
          else { badge = `<span class="badge badge-income">Aman (${Math.round(pct)}%)</span>`; barCls = ''; }
        }
        return `<div class="budget-card">
          <div class="row-between" style="align-items:flex-start"><div style="min-width:0"><div class="small-strong">${esc(cat)}</div>
          <div class="text-muted" style="font-size:11.5px;margin-top:2px">Realisasi <strong class="tabular money-val">${formatRupiah(spent)}</strong> ${limit>0?`/ <span class="tabular money-val">${formatRupiah(limit)}</span>`:''}</div></div>${badge}</div>
          <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${limit>0?Math.min(100,pct):(spent>0?100:0)}%"></div></div>
          <div class="row-between" style="gap:8px;flex-wrap:wrap"><span class="text-muted" style="font-size:11px">${cfg.note?esc(cfg.note):(limit>0?`Sisa <span class="tabular money-val">${formatRupiah(limit-spent)}</span>`:'Ketuk untuk atur batas')}</span>
          <div class="budget-category-actions"><button type="button" class="btn btn-outline btn-sm" data-action="edit-budget" data-cat="${esc(cat)}">Atur</button><button type="button" class="btn btn-outline btn-sm" data-action="rename-budget-category" data-cat="${esc(cat)}">Edit</button><button aria-label="Hapus kategori" title="Hapus kategori" type="button" class="btn btn-danger-outline btn-sm" data-action="archive-budget-category" data-cat="${esc(cat)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg></button></div></div>
        </div>`;
      }).join('');
    }

    // Targets with circular SVG progress ring
    const tList = document.getElementById('target-list');
    const R = 26, C = 2 * Math.PI * R;
    const cards = state.targets.map(tg => {
      const pct = Math.min(100, Math.round((tg.saved / Math.max(1, tg.goal)) * 100));
      const offset = C - (pct / 100) * C;
      return `<div class="target-card">
        <div class="ring-box">
          <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
            <circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--dot-dim)" stroke-width="6"/>
            <circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--${pct >= 100 ? 'income' : ({Tinggi:'expense',Sedang:'planned',Rendah:'income'}[tg.priority]||'primary')})" stroke-width="6"
              stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" stroke-linecap="round"/>
          </svg>
          <span class="ring-pct tabular">${pct}%</span>
        </div>
        <div style="min-width:0; flex:1">
          <div class="small-strong">${esc(tg.icon || '🎯')} ${esc(tg.name)}</div>
          <div class="row-wrap" style="gap:6px; margin-top:4px"><span class="badge badge-neutral">${esc(tg.kind || 'Wishlist')}</span><span class="badge ${tg.priority === 'Tinggi' ? 'badge-expense' : tg.priority === 'Rendah' ? 'badge-income' : 'badge-planned'}">Prioritas ${esc(tg.priority || 'Sedang')}</span></div>
          <div class="text-muted" style="font-size:11.5px; margin-top:4px; overflow-wrap:anywhere">${tg.deadline ? 'Tenggat ' + formatDateID(tg.deadline) : 'Tenggat belum diisi'}${tg.wallet ? ' · ' + esc(tg.wallet) : ''}<br>${targetEstimate(tg.goal, tg.saved, tg.deadline, tg.freq)}${tg.note ? '<br>' + (/^https?:\/\/\S+$/.test(tg.note) ? `<a href="${esc(tg.note)}" target="_blank" rel="noopener">Buka tautan</a>` : esc(tg.note)) : ''}</div>
          <div class="text-muted tabular money-val" style="font-size:12px; margin-top:2px">${formatRupiah(tg.saved)} / ${formatRupiah(tg.goal)}</div>
          <div class="row-wrap mt-2" style="gap:6px">
            <button type="button" class="btn btn-soft btn-sm" data-action="add-target-saving" data-id="${esc(tg.id)}">+ Tabung</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="edit-target" data-id="${esc(tg.id)}">Edit</button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-action="del-target" data-id="${esc(tg.id)}">Hapus</button>
          </div>
        </div>
      </div>`;
    }).join('');
    tList.innerHTML = (cards || `<div class="budget-empty" style="grid-column:1/-1"><strong>Belum ada target</strong>Tambahkan target tabungan atau wishlist pertamamu.</div>`) + `<button type="button" class="target-add-card" id="btn-add-target-card">+ Tambah target baru</button>`;
    const addBtn = document.getElementById('btn-add-target-card');
    if (addBtn) addBtn.addEventListener('click', () => openTargetModal());
  }

  /* ===== RENDER: PIUTANG ===== */
  function renderPiutang() {
    const debtItems = state.debts.filter(d => (d.jenis || 'piutang') === debtKindFilter);
    const totalLoan = debtItems.reduce((a, d) => a + d.amount, 0);
    const totalPaid = debtItems.reduce((a, d) => a + d.paid, 0);
    const totalRemain = debtItems.filter(d => !d.lunas).reduce((a, d) => a + Math.max(0, d.amount - d.paid), 0);
    const labels = debtKindFilter === 'utang' ? ['Total Pinjaman', 'Sudah Dibayar', 'Sisa Utang Aktif'] : ['Total Dipinjamkan', 'Sudah Diterima', 'Sisa Piutang Aktif'];
    document.querySelectorAll('.debt-kpi .metric-label').forEach((el,i)=>{ if(labels[i]) el.textContent=labels[i]; });
    document.querySelectorAll('[data-debt-kind]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.debtKind===debtKindFilter)));

    document.getElementById('debt-total-loan').textContent = formatRupiah(totalLoan);
    document.getElementById('debt-total-paid').textContent = formatRupiah(totalPaid);
    document.getElementById('debt-total-remain').textContent = formatRupiah(totalRemain);

    const list = debtItems.filter(d => {
      if (debtFilter === 'aktif') return !d.lunas;
      if (debtFilter === 'lunas') return d.lunas;
      return true;
    }).sort((a, b) => Number(a.lunas) - Number(b.lunas) || b.date.localeCompare(a.date));

    const mob = document.getElementById('debt-list-mobile');
    const desk = document.getElementById('debt-list-desktop');
    if (list.length === 0) {
      const empty = `<div class="empty-box">Belum ada catatan pada tab ini. Ketuk "Catat baru" untuk menambah.</div>`;
      mob.innerHTML = empty; desk.innerHTML = empty;
      return;
    }

    mob.innerHTML = list.map(d => {
      const sisa = d.lunas ? 0 : Math.max(0, d.amount - d.paid);
      return `<div class="tx-card">
        <div class="tx-card-top">
          <div style="min-width:0; flex:1">
            <div class="tx-title">${esc(d.name)}</div>
            <div class="tx-meta">${formatDateID(d.date)}${d.dueDate ? ' · Jatuh tempo ' + formatDateID(d.dueDate) : ''} · ${esc(d.desc)}</div>
          </div>
          <span class="badge ${d.lunas ? 'badge-income' : 'badge-planned'}">${d.lunas ? 'Lunas' : 'Aktif'}</span>
        </div>
        <div class="row-between" style="font-size:12px">
          <span class="text-muted">${d.jenis==='utang'?'Pinjaman':'Dipinjamkan'} <strong class="tabular money-val">${formatRupiah(d.amount)}</strong> · ${d.jenis==='utang'?'Dibayar':'Diterima'} <strong class="tabular money-val val-income">${formatRupiah(d.paid)}</strong></span>
          <span class="tabular money-val val-accent" style="font-weight:800">Sisa ${formatRupiah(sisa)}</span>
        </div>
        <div class="row-wrap" style="gap:6px; padding-top:4px">
          ${!d.lunas ? `<button type="button" class="btn btn-soft btn-sm" data-action="pay-debt" data-id="${esc(d.id)}">Catat Bayar</button>` : ''}
          <button type="button" class="btn btn-outline btn-sm" data-action="edit-debt" data-id="${esc(d.id)}">Edit</button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-action="del-debt" data-id="${esc(d.id)}">Hapus</button>
        </div>
      </div>`;
    }).join('');

    desk.innerHTML = `<table>
      <thead><tr><th>Nama Pihak</th><th>Keperluan</th><th>Tanggal</th><th>Jatuh Tempo</th><th class="num">Nominal</th><th class="num">Terbayar</th><th class="num">Sisa</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>
        ${list.map(d => {
          const sisa = d.lunas ? 0 : Math.max(0, d.amount - d.paid);
          return `<tr>
            <td style="font-weight:700">${esc(d.name)}</td>
            <td>${esc(d.desc)}</td>
            <td style="white-space:nowrap">${formatDateID(d.date)}</td>
            <td style="white-space:nowrap">${d.dueDate ? formatDateID(d.dueDate) : '—'}</td>
            <td class="num tabular money-val">${formatRupiah(d.amount)}</td>
            <td class="num tabular money-val val-income">${formatRupiah(d.paid)}</td>
            <td class="num tabular money-val val-accent" style="font-weight:700">${formatRupiah(sisa)}</td>
            <td><span class="badge ${d.lunas ? 'badge-income' : 'badge-planned'}">${d.lunas ? 'Lunas' : 'Aktif'}</span></td>
            <td style="white-space:nowrap">
              ${!d.lunas ? `<button type="button" class="btn btn-soft btn-sm" data-action="pay-debt" data-id="${esc(d.id)}">Bayar</button>` : ''}
              <button type="button" class="btn btn-outline btn-sm" data-action="edit-debt" data-id="${esc(d.id)}">Edit</button>
              <button type="button" class="btn btn-danger-outline btn-sm" data-action="del-debt" data-id="${esc(d.id)}">Hapus</button>
            </td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  }

  /* ===== RENDER: ATUR ===== */
  function renderAtur() {
    const opening = document.getElementById('form-wallets');
    opening.innerHTML = activeWallets().map(w => `<div class="field"><label for="opening-${esc(w.id)}">${esc(w.name)}</label><input type="number" id="opening-${esc(w.id)}" data-opening="${esc(w.id)}" class="input tabular" min="0" step="1" value="${w.initial}"></div>`).join('') + '<div style="grid-column:1/-1"><button type="submit" class="btn btn-primary">Simpan saldo awal</button></div>';

    const renderChips = (id, arr, kind) => {
      document.getElementById(id).innerHTML = arr.map((item, i) => `
        <span class="cat-chip">${esc(item)}<button type="button" data-action="del-ref" data-kind="${kind}" data-idx="${i}" aria-label="Hapus ${esc(item)}">&times;</button></span>
      `).join('');
    };
    renderChips('chips-exp', state.categoriesExpense, 'exp');
    renderChips('chips-inc', state.categoriesIncome, 'inc');
    renderChips('chips-methods', state.paymentMethods, 'method');
    updateStorageStatus();
  }

  function updateStorageStatus() {
    const el = document.getElementById('storage-status-label');
    if (!el) return;
    el.textContent = storageOk ? 'localStorage aktif (tersimpan di HP)' : 'Penyimpanan bermasalah — perubahan yang gagal tidak disimpan';
  }

  function renderAll() {
    populatePeriodSelectors(true);
    renderBeranda();
    updateOrderBadges();
    setTimeout(updateSyncUI, 0);
    setTimeout(updateFab, 0);
    if (activeView === 'belanja') renderBelanja();
    if (activeView === 'transaksi') renderTransaksi();
    if (activeView === 'anggaran') renderAnggaran();
    if (activeView === 'piutang') renderPiutang();
    if (activeView === 'atur') renderAtur();
    enhanceAllSelects(document);
  }

  /* ===== MODALS ===== */
  function openTxModal(editId) {
    const tx = editId ? state.transactions.find(t => t.id === editId) : null;
    if(tx?.type==='Pelunasan Kredit')return showToast('Batalkan pembayaran lalu catat kembali bila perlu.');
    const isInc = tx ? tx.type === 'Pemasukan' : false;
    const catOpts = withOld(isInc ? state.categoriesIncome : state.categoriesExpense, tx && tx.category)
      .map(c => `<option value="${esc(c)}" ${tx && tx.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('');
    const methodOpts = withOld(state.paymentMethods, tx && tx.method)
      .map(m => `<option value="${esc(m)}" ${tx && tx.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('');

    openModal(tx ? 'Edit Transaksi' : 'Catat Transaksi Baru', `
      <form id="form-tx" class="stack-md" novalidate>
        <div class="scan-box" id="tx-scan-box">
          <div class="scan-head">
            <span class="scan-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 7V5a2 2 0 0 1 2-2h2"/>
                <path d="M17 3h2a2 2 0 0 1 2 2v2"/>
                <path d="M21 17v2a2 2 0 0 1-2 2h-2"/>
                <path d="M7 21H5a2 2 0 0 1-2-2v-2"/>
                <path d="M7 12h10"/>
              </svg>
              Scan Struk / Bukti
            </span>
            <span class="badge badge-neutral" id="tx-scan-badge">AI Vision</span>
          </div>
          <div class="scan-actions">
            <button type="button" class="btn btn-soft scan-btn" id="btn-tx-scan-camera">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
                <circle cx="12" cy="13" r="3"/>
              </svg>
              Ambil Foto
            </button>
            <button type="button" class="btn btn-outline scan-btn" id="btn-tx-scan-gallery">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>
                <circle cx="9" cy="9" r="2"/>
                <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
              </svg>
              Pilih Galeri
            </button>
          </div>
          <input type="file" id="tx-scan-camera" accept="image/*" capture="environment" hidden>
          <input type="file" id="tx-scan-gallery" accept="image/*" hidden>
          <div class="scan-preview" id="tx-scan-preview" style="display:none">
            <img id="tx-scan-thumb" class="scan-thumb" alt="Pratinjau foto struk">
            <div class="scan-preview-meta">
              <span class="scan-preview-title" id="tx-scan-preview-name">Pratinjau sementara</span>
              <span class="scan-preview-sub" id="tx-scan-preview-sub">Tidak disimpan ke HP / Drive</span>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-tx-scan-clear" style="padding:5px 10px">Tutup</button>
          </div>
          <div class="scan-status" id="tx-scan-status" role="status" aria-live="polite">
            <span id="tx-scan-spinner" class="scan-spinner" style="display:none" aria-hidden="true"></span>
            <span id="tx-scan-status-text">Bisa foto struk belanja, screenshot QRIS/m-banking, atau pesanan COD. Hanya teks/angka yang diambil; foto tidak disimpan.</span>
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="tx-type">Tipe</label>
            <select id="tx-type" class="select" aria-label="Pilih Tipe">
              <option value="Pengeluaran" ${!isInc ? 'selected' : ''}>Pengeluaran</option>
              <option value="Pemasukan" ${isInc ? 'selected' : ''}>Pemasukan</option>
            </select>
          </div>
          <div class="field">
            <label for="tx-date">Tanggal</label>
            <input type="date" id="tx-date" class="input" value="${tx ? esc(tx.date) : todayISO()}" required>
          </div>
        </div>
        <div class="field">
          <label for="tx-desc">Deskripsi</label>
          <input type="text" id="tx-desc" class="input" placeholder="Contoh: Jajan sore / Paket Shopee COD" value="${tx ? esc(tx.desc) : ''}" required>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="tx-amount">Nominal (Rp)</label>
            <input type="number" id="tx-amount" class="input tabular" min="1" step="1" value="${tx ? tx.amount : ''}" placeholder="0" required>
          </div>
          <div class="field">
            <label for="tx-status">Status</label>
            <select id="tx-status" class="select" aria-label="Pilih Status">
              <option value="Lunas" ${!tx || tx.status === 'Lunas' ? 'selected' : ''}>Lunas</option>
              <option value="Terencana" ${tx && tx.status === 'Terencana' ? 'selected' : ''}>Terencana/Tertunda</option>
            </select>
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="tx-cat">Kategori</label>
            <select id="tx-cat" class="select" aria-label="Pilih Kategori">${catOpts}</select>
          </div>
          <div class="field">
            <label for="tx-method">Metode Bayar</label>
            <select id="tx-method" class="select" aria-label="Pilih Metode Bayar">${methodOpts}</select>
          </div>
        </div>
        ${walletField('tx-wallet', tx ? tx.walletId : undefined, tx ? tx.method : state.paymentMethods[0])}
        <div class="field">
          <label for="tx-note">Catatan Tambahan (opsional)</label>
          <input type="text" id="tx-note" class="input" placeholder="Misal: Shopeepay / Bayar pakai SeaBank" value="${tx ? esc(tx.note) : ''}">
        </div>
        <label class="cek-label">
          <input type="checkbox" id="tx-cek" ${tx ? (tx.cek ? 'checked' : '') : 'checked'}>
          <span>Sudah dicek / sesuai struk</span>
        </label>
        <p id="tx-form-error" class="form-error" role="alert" hidden></p>
        <div class="tx-form-actions">
          <button type="button" class="btn btn-outline" id="btn-tx-cancel">Batal</button>
          <button type="submit" class="btn btn-primary">${tx ? 'Simpan Perubahan' : 'Simpan Transaksi'}</button>
        </div>
      </form>
    `);

    const typeSel = document.getElementById('tx-type');
    const dateEl = document.getElementById('tx-date');
    const descEl = document.getElementById('tx-desc');
    const amountEl = document.getElementById('tx-amount');
    const statusSel = document.getElementById('tx-status');
    const catSel = document.getElementById('tx-cat');
    const methodSel = document.getElementById('tx-method');
    if (!tx) suggestOnMethod(methodSel, document.getElementById('tx-wallet'));
    const noteEl = document.getElementById('tx-note');
    const cekEl = document.getElementById('tx-cek');

    // Label form mengikuti tipe; nilai data yang disimpan tidak berubah
    cekEl.closest('label').hidden = true;
    const typeField = typeSel.closest('.field');
    const tabs = document.createElement('div');
    tabs.className = 'type-tabs';
    tabs.innerHTML = ['Pemasukan', 'Pengeluaran'].map(v => `<button type="button" class="chip-btn" data-type="${v}">${v}</button>`).join('');
    typeSel.closest('form').prepend(tabs);
    typeField.hidden = true;
    const adaptTxForm = () => {
      const inc = typeSel.value === 'Pemasukan';
      tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.type === typeSel.value)));
      const label = (id, text) => { const l = document.querySelector(`#form-tx label[for="${id}"], label[for="${id}"]`); if (l) l.textContent = text; };
      label('tx-desc', inc ? 'Sumber Pemasukan' : 'Keperluan / Item');
      label('tx-method', inc ? 'Metode penerimaan' : 'Metode pembayaran');
      label('tx-wallet', inc ? 'Dompet tujuan' : 'Sumber dana / dompet');
      methodSel.setAttribute('aria-label', inc ? 'Metode penerimaan' : 'Metode pembayaran');
      syncCustomSelect(methodSel);
      const walletEl=document.getElementById('tx-wallet');const creditOpt=[...walletEl.options].find(o=>o.value==='no-cash');if(creditOpt)creditOpt.disabled=inc;if(inc&&walletEl.value==='no-cash')walletEl.value='';syncCustomSelect(walletEl);
      const help = document.getElementById('tx-status-help');
      if (help) help.textContent = statusSel.value === 'Lunas' ? (inc ? 'Dana masuk diperhitungkan jika dompet dipilih.' : walletEl.value==='no-cash'?'Pembelian masuk pengeluaran dan utang. Saldo kas tidak berkurang hingga tagihan dibayar.':'Pengeluaran diperhitungkan pada dompet yang dipilih.') : 'Belum memengaruhi saldo kas sampai status selesai.';
      document.getElementById('tx-desc').placeholder = inc ? 'Gaji, kiriman orang tua, hasil jualan...' : 'Makan siang, token listrik, ongkos...';
      noteEl.placeholder = inc ? 'Dari siapa / referensi transfer' : 'Nama toko, varian barang, atau info COD';
      statusSel.options[0].textContent = inc ? 'Sudah diterima' : walletEl.value==='no-cash'?'Pembelian selesai (tagihan aktif)':'Sudah dibayar';
      statusSel.options[1].textContent = inc ? 'Belum diterima' : walletEl.value==='no-cash'?'Pembelian direncanakan':'Belum dibayar';
      syncCustomSelect(statusSel);
    };
    tabs.addEventListener('click', e => {
      const b = e.target.closest('[data-type]');
      if (!b || b.dataset.type === typeSel.value) return;
      typeSel.value = b.dataset.type;
      typeSel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    typeSel.addEventListener('change', adaptTxForm);document.getElementById('tx-wallet').addEventListener('change',adaptTxForm);methodSel.addEventListener('change',()=>queueMicrotask(adaptTxForm));
    const statusHelp = document.createElement('small'); statusHelp.id = 'tx-status-help'; statusHelp.className = 'text-muted';
    statusSel.closest('.field').append(statusHelp);
    statusSel.addEventListener('change', adaptTxForm);
    adaptTxForm();

    const scanBox = document.getElementById('tx-scan-box');
    const scanBadge = document.getElementById('tx-scan-badge');
    const scanStatusText = document.getElementById('tx-scan-status-text');
    const scanSpinner = document.getElementById('tx-scan-spinner');
    const scanPreview = document.getElementById('tx-scan-preview');
    const scanThumb = document.getElementById('tx-scan-thumb');
    const scanPreviewName = document.getElementById('tx-scan-preview-name');
    const scanPreviewSub = document.getElementById('tx-scan-preview-sub');
    const btnCam = document.getElementById('btn-tx-scan-camera');
    const btnGal = document.getElementById('btn-tx-scan-gallery');
    const btnClearScan = document.getElementById('btn-tx-scan-clear');
    const inpCam = document.getElementById('tx-scan-camera');
    const inpGal = document.getElementById('tx-scan-gallery');

    const setScanUI = (mode, badgeLabel, badgeClass, text, loading) => {
      if (!scanBox) return;
      scanBox.className = 'scan-box' + (mode ? ' ' + mode : '');
      scanBadge.textContent = badgeLabel;
      scanBadge.className = 'badge ' + (badgeClass || 'badge-neutral');
      scanStatusText.textContent = text;
      scanSpinner.style.display = loading ? 'inline-block' : 'none';
      btnCam.disabled = Boolean(loading);
      btnGal.disabled = Boolean(loading);
    };

    const handleScanFile = async (file) => {
      if (!file) return;
      if (!navigator.onLine) {
        setScanUI('is-warning', 'Offline', 'badge-planned', 'Fitur scan butuh koneksi internet. Kamu tetap bisa mencatat manual di bawah.', false);
        showToast('Offline — scan butuh internet');
        return;
      }

      abortActiveScan();
      const seq = ++activeScanSeq;
      const controller = new AbortController();
      activeScanController = controller;
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        try { controller.abort(); } catch (e) {}
      }, 45000);

      setScanUI('is-loading', 'Memproses...', 'badge-planned', 'Mengompres foto di HP...', true);

      try {
        const compressed = await compressReceiptImage(file);
        if (seq !== activeScanSeq || !document.body.contains(scanBox)) return;

        scanThumb.src = compressed.previewUrl;
        scanPreviewName.textContent = file.name || 'Foto struk';
        scanPreviewSub.textContent = `${compressed.width}×${compressed.height} px · ${compressed.kb} KB (sementara)`;
        scanPreview.style.display = 'flex';

        setScanUI('is-loading', 'Membaca...', 'badge-planned', 'Membaca teks & angka struk dengan AI...', true);

        const data = await requestReceiptScan(compressed, controller.signal);
        if (seq !== activeScanSeq || !document.body.contains(scanBox)) return;

        if (data.isReceipt === false) {
          const warnMsg = String(data.warning || '').trim() || 'Gambar kurang jelas atau tidak terlihat seperti struk/bukti transaksi.';
          setScanUI('is-warning', 'Tidak Terbaca', 'badge-planned', warnMsg + ' Coba foto lebih terang dan tegak.', false);
          showToast('Struk kurang terbaca');
          return;
        }

        const amt = applyScanResultToTxForm(data, {
          typeSel, dateEl, descEl, amountEl, statusSel, catSel, methodSel, noteEl
        });

        const warn = String(data.warning || '').trim();
        if (amt <= 0) {
          setScanUI('is-warning', 'Cek Nominal', 'badge-planned', (warn ? warn + ' ' : '') + 'Nominal belum terdeteksi — silakan isi manual sebelum simpan.', false);
          showToast('Data terisi sebagian — cek nominal');
        } else if (warn || data.confidence === 'rendah') {
          const msg = warn || 'Sebagian teks agak buram. Cek kembali nominal, tanggal, dan kategori sebelum menyimpan.';
          setScanUI('is-warning', 'Perlu Dicek', 'badge-planned', msg, false);
          showToast('Hasil scan masuk — mohon cek ulang');
        } else {
          setScanUI('is-success', 'Terbaca', 'badge-income', `Berhasil diisi (${formatRupiah(amt)}). Periksa sebentar lalu ketuk ${tx ? 'Simpan Perubahan' : 'Simpan Transaksi'}.`, false);
          showToast('Data struk berhasil diisi ✓');
        }
      } catch (err) {
        if (seq !== activeScanSeq || !document.body.contains(scanBox)) return;
        const msg = timedOut || (err && err.name === 'AbortError')
          ? 'Waktu scan habis (jaringan lambat). Silakan coba lagi atau catat manual.'
          : (err && err.message ? err.message : 'Gagal membaca gambar.');
        setScanUI('is-error', 'Gagal', 'badge-expense', msg, false);
        showToast('Gagal scan struk');
      } finally {
        clearTimeout(timeoutId);
        if (activeScanController === controller) activeScanController = null;
      }
    };

    btnCam.addEventListener('click', () => { inpCam.value = ''; inpCam.click(); });
    btnGal.addEventListener('click', () => { inpGal.value = ''; inpGal.click(); });
    inpCam.addEventListener('change', () => {
      const f = inpCam.files && inpCam.files[0];
      inpCam.value = '';
      if (f) handleScanFile(f);
    });
    inpGal.addEventListener('change', () => {
      const f = inpGal.files && inpGal.files[0];
      inpGal.value = '';
      if (f) handleScanFile(f);
    });
    btnClearScan.addEventListener('click', () => {
      abortActiveScan();
      scanThumb.removeAttribute('src');
      scanPreview.style.display = 'none';
      setScanUI('', 'AI Vision', 'badge-neutral', 'Bisa foto struk belanja, screenshot QRIS/m-banking, atau pesanan COD. Hanya teks/angka yang diambil; foto tidak disimpan.', false);
    });

    typeSel.addEventListener('change', () => {
      const arr = typeSel.value === 'Pemasukan' ? state.categoriesIncome : state.categoriesExpense;
      const old = tx && tx.type === typeSel.value ? tx.category : '';
      catSel.innerHTML = withOld(arr, old).map(c => `<option value="${esc(c)}" ${c === old ? 'selected' : ''}>${esc(c)}</option>`).join('');
      syncCustomSelect(catSel);
    });
    const form = document.getElementById('form-tx');
    const error = document.getElementById('tx-form-error');
    function clearError() { error.hidden = true; form.querySelectorAll('[aria-invalid=true]').forEach(el=>{el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); if(el.tagName==='SELECT')syncCustomSelect(el);}); }
    function invalid(el, message) { clearError(); el.closest('.field')?.append(error); error.textContent=message; error.hidden=false; el.setAttribute('aria-invalid','true'); const trigger=el.closest('.cselect-wrap')?.querySelector('.cselect-trigger'); if(trigger)syncCustomSelect(el); const focus=trigger||el; focus.setAttribute('aria-describedby','tx-form-error'); focus.focus(); }
    form.addEventListener('input', clearError); form.addEventListener('change', clearError);
    document.getElementById('btn-tx-cancel').addEventListener('click', requestCloseModal);
    // Capture after money.js has formatted the initial values.
    txDraftBaseline = txDraft();
    queueMicrotask(()=>{ if(form.isConnected && txDraftBaseline!==null) txDraftBaseline=txDraft(); });
    document.getElementById('form-tx').addEventListener('submit', async (e) => {
      e.preventDefault();
      abortActiveScan();
      const source = readWallet('tx-wallet');
      if (!isValidIsoDate(dateEl.value)) return invalid(dateEl, 'Masukkan tanggal transaksi yang valid.');
      if (!descEl.value.trim()) return invalid(descEl, 'Isi deskripsi transaksi terlebih dahulu.');
      if (!Number.isSafeInteger(Number(amountEl.value)) || Number(amountEl.value) <= 0) return invalid(amountEl, 'Nominal harus lebih dari Rp0 dan berupa rupiah utuh.');
      if (!catSel.value) return invalid(catSel, 'Pilih atau tambahkan kategori dari daftar.');
      if (!methodSel.value) return invalid(methodSel, 'Pilih atau tambahkan metode bayar dari daftar.');
      if(source===null&&/^(tunai|cash|tunai\s*\/\s*cash)$/i.test(methodSel.value.trim()))return invalid(methodSel,'Pilih atau tambahkan nama metode kredit yang digunakan, bukan Tunai / Cash.');
      if(typeSel.value==='Pemasukan'&&source===null)return invalid(document.getElementById('tx-wallet'),'Pilih dompet penerima pemasukan.');
      if(typeSel.value==='Pengeluaran'&&ArtaLedger.creditMethod(methodSel.value)&&source!==null)return invalid(document.getElementById('tx-wallet'),'Untuk pembelian kredit, pilih Kredit / PayLater (tanpa mengurangi kas).');
      if (source === '' && (!tx || tx.walletId !== '')) return invalid(document.getElementById('tx-wallet'), 'Pilih dompet atau opsi tidak mengubah saldo.');
      
      if(tx&&tx.walletId===null&&!tx.credit&&source===null&&typeSel.value==='Pengeluaran'){if(!(await askConfirm('Tautkan kredit lama?','Pastikan tagihan ini belum dicatat manual di Utang & Piutang agar tidak tercatat dua kali.','Buat utang terkait')))return;}
      const obj = {
        id: tx ? tx.id : uid('tx'),
        date: dateEl.value || todayISO(),
        type: typeSel.value,
        category: catSel.value,
        desc: descEl.value.trim(),
        method: methodSel.value, walletId: source, credit: typeSel.value==='Pengeluaran'&&source===null,
        note: noteEl.value.trim(),
        amount: Math.max(1, Math.round(Number(amountEl.value) || 0)),
        status: statusSel.value,
        cek: cekEl.checked
      };
      if (tx) {
        const changed = (
          obj.date !== tx.date ||
          obj.type !== tx.type ||
          obj.category !== tx.category ||
          obj.desc !== tx.desc ||
          obj.method !== tx.method || obj.walletId !== tx.walletId ||
          obj.note !== tx.note ||
          obj.amount !== tx.amount ||
          obj.status !== tx.status ||
          Boolean(obj.cek) !== Boolean(tx.cek)
        );
        if (tx.rowNumber) {
          obj.rowNumber = tx.rowNumber;
          obj.syncExpected = tx.syncExpected || txExpectedPayload(tx);
          obj.syncStatus = changed ? 'updated' : (tx.syncStatus || 'synced');
        } else {
          obj.syncStatus = 'new';
        }
        const idx = state.transactions.findIndex(x => x.id === tx.id);
        if (idx >= 0) state.transactions[idx] = obj;
      } else {
        obj.syncStatus = 'new';
        state.transactions.push(obj);
      }
      if (!saveState({keepForm:true})) { form.querySelector('.tx-form-actions').before(error); error.textContent='Penyimpanan gagal. Isian tetap tersedia; jangan tutup sebelum menyalin data atau mencoba lagi.'; error.hidden=false; return; }
      closeModal(); renderAll(); updateSyncUI();
      showToast(tx ? 'Transaksi diperbarui (lokal)' : 'Transaksi dicatat (lokal)');
    });
  }

  function openTransferModal() {
    const opts = '<option value="">Pilih dompet</option>'+activeWallets().map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
    openModal('Transfer Antar Dompet', `
      <form id="form-transfer" class="stack-md">
        <div class="grid-2">
          <div class="field">
            <label for="tr-from">Dari Dompet</label>
            <select id="tr-from" class="select" aria-label="Pilih Dompet Asal">${opts}</select>
          </div>
          <div class="field">
            <label for="tr-to">Ke Dompet</label>
            <select id="tr-to" class="select" aria-label="Pilih Dompet Tujuan">${opts}</select>
          </div>
        </div>
        <div class="field">
          <label for="tr-amt">Nominal (Rp)</label>
          <input type="number" id="tr-amt" class="input tabular" min="100" step="1" placeholder="50000" required>
        </div>
        <div class="field">
          <label for="tr-note">Catatan</label>
          <input type="text" id="tr-note" class="input" placeholder="Misal: Top up ShopeePay">
        </div>
        <button type="submit" class="btn btn-primary">Transfer Sekarang</button>
      </form>
    `);
    const toSel = document.getElementById('tr-to');
    if (toSel.options.length > 2) { toSel.selectedIndex = 2; syncCustomSelect(toSel); }
    document.getElementById('form-transfer').addEventListener('submit', (e) => {
      e.preventDefault();
      const fromId = document.getElementById('tr-from').value;
      const toId = document.getElementById('tr-to').value;
      const from = walletName(fromId), to = walletName(toId);
      const amount = Math.max(1, Math.round(Number(document.getElementById('tr-amt').value) || 0));
      if (fromId === toId || !activeWallets().some(w => w.id === fromId) || !activeWallets().some(w => w.id === toId) || (!Number.isSafeInteger(Number(document.getElementById('tr-amt').value)) || Number(document.getElementById('tr-amt').value) <= 0)) { showToast('Pilih dua dompet berbeda dan nominal valid'); return; }
      try{ArtaLedger.transfer(state,{id:uid('tr'),date:todayISO(),fromId,toId,amount,note:document.getElementById('tr-note').value.trim()},computeWalletBalances());}catch(e){return showToast(e.message);}
      if (!saveState()) return;
      closeModal(); renderAll();
      showToast(`Transfer ${formatRupiah(amount)} berhasil`);
    });
  }

  /* Signature Modal 1: Kontrol & Batas (Tick-mark Ruler Slider) */
  function openControlsModal() {
    const original=Number(state.spendingLimit)||0;
    let ceiling=Math.max(Number(state.spendingLimitRange)||5000000,original);
    openModal('Kontrol & Batas Belanja', `<div class="stack-md">
      <p class="text-muted">Atur batas sesuai kebutuhanmu. Ketik nominal apa pun (rupiah utuh), atau sesuaikan jangkauan penggaris.</p>
      <div class="ruler-val tabular money-val" id="ctrl-val-display">${original?formatRupiah(original):'Belum diatur'}</div>
      <div class="field"><label for="ctrl-num">Batas pengeluaran bulanan (Rp)</label><input type="number" id="ctrl-num" class="input tabular" min="0" step="1" value="${original||''}"></div>
      <div><div class="ruler-ticks">${Array.from({length:21},(_,i)=>`<span class="ruler-tick ${i%5===0?'major':''}"></span>`).join('')}</div><input type="range" id="ctrl-slider" class="styled-range" aria-label="Penggaris batas belanja" min="0" max="${ceiling}" step="1" value="${original}"><div class="row-between text-muted"><span>Rp0</span><span id="ctrl-max-label">${formatRupiah(ceiling)}</span></div></div>
      <details><summary>Atur jangkauan penggaris</summary><div class="field"><label for="ctrl-max">Batas maksimum penggaris (Rp)</label><input type="number" id="ctrl-max" class="input" min="1" step="1" value="${ceiling}"></div><button class="btn btn-outline" type="button" id="ctrl-set-max">Terapkan jangkauan</button></details>
      <button type="button" class="btn btn-primary" id="btn-save-ctrl">Simpan Batas Bulanan</button><button type="button" class="btn btn-outline" id="btn-disable-ctrl">Nonaktifkan batas</button></div>`);
    const slider=document.getElementById('ctrl-slider'),num=document.getElementById('ctrl-num'),disp=document.getElementById('ctrl-val-display'),max=document.getElementById('ctrl-max');
    const setMax=n=>{ceiling=n;slider.max=n;max.value=n;document.getElementById('ctrl-max-label').textContent=formatRupiah(n);};
    const update=()=>{const n=Number(num.value)||0;if(n>ceiling)setMax(n);slider.value=n;disp.textContent=n?formatRupiah(n):'Belum diatur';};
    slider.oninput=()=>{num.value=slider.value;update();};num.addEventListener('input',update);
    document.getElementById('ctrl-set-max').onclick=()=>{const n=Number(max.value);if(!Number.isSafeInteger(n)||n<=0||n<Number(num.value))return showToast('Jangkauan harus positif dan tidak kurang dari batas saat ini');setMax(n);update();};
    const save=n=>{state.spendingLimit=n;state.spendingLimitRange=ceiling;if(!saveState())return;closeModal();renderAll();showToast(n?'Batas bulanan: '+formatRupiah(n):'Batas belanja dinonaktifkan');};
    document.getElementById('btn-save-ctrl').onclick=()=>{const n=Number(num.value);if(!Number.isSafeInteger(n)||n<=0)return showToast('Isi batas yang valid atau pilih Nonaktifkan batas');save(n);};
    document.getElementById('btn-disable-ctrl').onclick=()=>save(0);
  }

  /* Signature Modal 2: Bagi Dua Kantong (Split Allocator — 2 × 40-dot matrix) */
  function askAmount(title, desc, def, onOk) {
    openModal(title, `<form id="form-ask" class="stack-md"><p class="text-muted" style="margin:0">${esc(desc)}</p>
      <div class="field"><label for="ask-amt">Nominal (Rp)</label><input type="number" id="ask-amt" class="input tabular" min="1" step="1" value="${def}" required></div>
      <button type="submit" class="btn btn-primary">Simpan</button></form>`);
    document.getElementById('form-ask').addEventListener('submit', e => {
      e.preventDefault();
      const v = Math.round(Number(document.getElementById('ask-amt').value) || 0);
      if (v > 0) { closeModal(); onOk(v); }
    });
  }

  function openSplitModal(defaultMode) {
    const canTarget = state.targets.length >= 2;
    let mode = (defaultMode === 'target' && canTarget) ? 'target' : 'wallet';
    const wOpts = activeWallets().map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
    const tOpts = state.targets.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');

    openModal('Bagi Dua Kantong', `
      <div class="stack-md">
        <div class="subtabs" style="margin:0; align-self:center">
          <button type="button" class="subtab-btn" id="sp-mode-wallet" aria-selected="${mode === 'wallet'}">Antar Dompet</button>
          <button type="button" class="subtab-btn" id="sp-mode-target" aria-selected="${mode === 'target'}" ${canTarget ? '' : 'disabled title="Buat minimal 2 target dulu"'}>Antar Target</button>
        </div>
        <p class="text-muted" id="sp-explain" style="margin:0; font-size:12px"></p>
        <div class="stack-md" id="sp-funding" ${mode==='target'?'':'hidden'}><div class="field"><label for="sp-source">Dompet sumber dana</label><select id="sp-source" class="select"><option value="">Pilih dompet asal</option>${wOpts}</select></div><div class="field"><label for="sp-destination">Dompet penyimpanan tabungan</label><select id="sp-destination" class="select"><option value="">Pilih dompet tujuan</option>${wOpts}</select><small class="text-muted">Dana dipindahkan ke dompet tujuan, lalu progres kedua target bertambah. Gunakan dompet tabungan yang berbeda dari sumber.</small></div></div>
        <div class="field">
          <label for="sp-total">Jumlah uang (Rp)</label>
          <input type="number" id="sp-total" class="input tabular" min="1" step="1" value="" placeholder="Masukkan jumlah uang">
        </div>
        <div class="grid-2" id="sp-select-row">
          <div class="field">
            <label for="sp-a" id="sp-lbl-a">Dari / kantong 1</label>
            <select id="sp-a" class="select" aria-label="Pilih Kantong A">${mode === 'wallet' ? wOpts : tOpts}</select>
          </div>
          <div class="field">
            <label for="sp-b" id="sp-lbl-b">Ke / kantong 2</label>
            <select id="sp-b" class="select" aria-label="Pilih Kantong B">${mode === 'wallet' ? wOpts : tOpts}</select>
          </div>
        </div>
        <div class="split-pockets">
          <div class="split-pocket">
            <div class="mono-label" id="sp-name-a">KANTONG A</div>
            <div class="tabular money-val" style="font-weight:800; font-size:15px" id="sp-val-a">Rp0</div>
            <div class="text-muted" id="sp-pct-a" style="font-size:11px">50%</div>
            <div class="split-dots-grid" id="sp-dots-a"></div>
          </div>
          <div class="split-pocket">
            <div class="mono-label" id="sp-name-b">KANTONG B</div>
            <div class="tabular money-val val-income" style="font-weight:800; font-size:15px" id="sp-val-b">Rp0</div>
            <div class="text-muted" id="sp-pct-b" style="font-size:11px">50%</div>
            <div class="split-dots-grid" id="sp-dots-b"></div>
          </div>
        </div>
        <input type="range" id="sp-slider" aria-label="Persentase kantong pertama" class="styled-range" min="0" max="100" step="5" value="50">
        <div class="quick-chips" style="justify-content:center">${[25, 50, 75].map(p => `<button type="button" class="chip-btn" data-sp="${p}">${100 - p}% ke kantong 2</button>`).join('')}</div>
        <p class="text-muted" id="sp-summary" aria-live="polite" style="margin:0"></p><button type="button" class="btn btn-primary" id="btn-sp-apply">${mode === 'wallet' ? 'Pindahkan ke dompet kedua' : 'Alokasikan ke 2 Target'}</button>

      </div>
    `);

    document.querySelectorAll('[data-sp]').forEach(c => c.addEventListener('click', () => {
      const sl = document.getElementById('sp-slider');
      sl.value = c.dataset.sp;
      sl.dispatchEvent(new Event('input'));
    }));
    const selA = document.getElementById('sp-a');
    const selB = document.getElementById('sp-b');
    if (selB.options.length > 1) { selB.selectedIndex = 1; syncCustomSelect(selB); }

    const renderDots = () => {
      const total = Math.max(0, Number(document.getElementById('sp-total').value) || 0);
      const pctA = Number(document.getElementById('sp-slider').value);
      const pctB = 100 - pctA;
      const amtA = Math.round(total * (pctA / 100));
      const amtB = total - amtA;
      const from=mode==='wallet'?selA.value:document.getElementById('sp-source').value;const to=mode==='wallet'?selB.value:document.getElementById('sp-destination').value;document.getElementById('sp-summary').textContent=from&&to?`Saldo ${walletName(from)}: ${formatRupiah(computeWalletBalances()[from]||0)} · Akan dipindahkan ke ${walletName(to)}: ${formatRupiah(mode==='wallet'?amtB:total)}`:'Pilih dompet asal dan tujuan untuk melihat ringkasan.';
      const dotsA = Math.round((pctA / 100) * 40);
      const dotsB = 40 - dotsA;

      document.getElementById('sp-name-a').textContent = selA.options[selA.selectedIndex]?.textContent || 'KANTONG A';
      document.getElementById('sp-name-b').textContent = selB.options[selB.selectedIndex]?.textContent || 'KANTONG B';
      document.getElementById('sp-val-a').textContent = formatRupiah(amtA);
      document.getElementById('sp-val-b').textContent = formatRupiah(amtB);
      document.getElementById('sp-pct-a').textContent = `${pctA}%`; 
      document.getElementById('sp-pct-b').textContent = `${pctB}%`; 

      document.getElementById('sp-dots-a').innerHTML = Array.from({ length: 40 }, (_, i) => `<span class="s-dot ${i < dotsA ? 'on-a' : ''}"></span>`).join('');
      document.getElementById('sp-dots-b').innerHTML = Array.from({ length: 40 }, (_, i) => `<span class="s-dot ${i < dotsB ? 'on-b' : ''}"></span>`).join('');
    };

    const setMode = (m) => {
      mode = m;
      document.getElementById('sp-funding').hidden=m!=='target';
      document.getElementById('sp-explain').textContent=m==='wallet'?'Jumlah uang dibagi menjadi dua: porsi pertama tetap di dompet asal, porsi kedua dipindah ke dompet tujuan.':'Pindahkan dana dari dompet asal ke dompet penyimpanan tabungan dan bagi nominalnya ke dua target. Bukan pengeluaran baru.';
      document.getElementById('sp-lbl-a').textContent=m==='wallet'?'Dompet asal (kantong 1)':'Target pertama';
      document.getElementById('sp-lbl-b').textContent=m==='wallet'?'Dompet tujuan (kantong 2)':'Target kedua';
      document.getElementById('sp-mode-wallet').setAttribute('aria-selected', m === 'wallet');
      document.getElementById('sp-mode-target').setAttribute('aria-selected', m === 'target');
      const nowOpts=activeWallets().map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
      selA.innerHTML = m === 'wallet' ? nowOpts : tOpts;
      selB.innerHTML = m === 'wallet' ? nowOpts : tOpts;
      if (selB.options.length > 1) selB.selectedIndex = 1;
      syncCustomSelect(selA); syncCustomSelect(selB);
      document.getElementById('btn-sp-apply').textContent = m === 'wallet' ? 'Pindahkan ke dompet kedua' : 'Alokasikan ke 2 Target';
      renderDots();
    };
    document.getElementById('sp-mode-wallet').addEventListener('click', () => setMode('wallet'));
    document.getElementById('sp-mode-target').addEventListener('click', () => { if (canTarget) setMode('target'); });
    document.getElementById('sp-total').addEventListener('input', renderDots);
    document.getElementById('sp-slider').addEventListener('input', renderDots);
    selA.addEventListener('change', renderDots);
    selB.addEventListener('change', renderDots);document.getElementById('sp-source').addEventListener('change',renderDots);document.getElementById('sp-destination').addEventListener('change',renderDots);
    setMode(mode);

    document.getElementById('btn-sp-apply').addEventListener('click', () => {
      const total = Number(document.getElementById('sp-total').value);
      if(!Number.isSafeInteger(total)||total<=0)return showToast('Isi jumlah uang yang valid');
      const pctA = Number(document.getElementById('sp-slider').value);
      const amtA = Math.round(total * (pctA / 100));
      const amtB = total - amtA;
      if (selA.value === selB.value) { showToast('Pilih 2 kantong berbeda'); return; }
      if (mode === 'wallet') {
        if (!activeWallets().some(w => w.id === selA.value) || !activeWallets().some(w => w.id === selB.value)) { showToast('Pilih dua dompet aktif'); return; }
        if (amtB <= 0) { showToast('Porsi B masih Rp0'); return; }
        if((computeWalletBalances()[selA.value]||0)<total)return showToast('Saldo dompet asal tidak cukup untuk jumlah yang dibagi');
        try{ArtaLedger.transfer(state,{id:uid('tr'),date:todayISO(),fromId:selA.value,toId:selB.value,amount:amtB,note:`Bagi Dua Kantong (${100-pctA}%)`},computeWalletBalances());}catch(e){return showToast(e.message);}
        if (!saveState()) return;
        closeModal(); renderAll();
        showToast(`Transfer bagi dana ${formatRupiah(amtB)} selesai`);
      } else {
        const tA = state.targets.find(t => t.id === selA.value);
        const tB = state.targets.find(t => t.id === selB.value);
        if(!tA||!tB||amtA<=0||amtB<=0)return showToast('Kedua target harus mendapat porsi positif');
        const fromId=document.getElementById('sp-source').value,toId=document.getElementById('sp-destination').value;
        try{ArtaLedger.transfer(state,{id:uid('tr'),date:todayISO(),fromId,toId,amount:total,note:`Bagi target: ${tA.name} (${formatRupiah(amtA)}) + ${tB.name} (${formatRupiah(amtB)})`,allocations:[{targetId:tA.id,amount:amtA},{targetId:tB.id,amount:amtB}]},computeWalletBalances());}catch(e){return showToast(e.message);}
        if (!saveState()) return; closeModal(); renderAll();
        showToast('Dana dialokasikan ke 2 target ✓');
      }
    });
  }

  function openBudgetCategoryModal(oldName) {
    const editing = Boolean(oldName);
    openModal(editing ? 'Edit Kategori Anggaran' : 'Tambah Kategori Anggaran', `
      <form id="form-budget-category" class="stack-md">
        <div class="field"><label for="budget-category-name">Nama kategori</label><input id="budget-category-name" class="input" maxlength="40" required value="${esc(oldName || '')}" placeholder="Contoh: Kebutuhan Rumah"></div>
        <p class="text-muted" style="margin:0;font-size:12px">Nama kategori digunakan bersama pencatatan pengeluaran dan perhitungan anggaran.</p>
        <button type="submit" class="btn btn-primary">${editing ? 'Simpan Perubahan' : 'Tambah Kategori'}</button>
      </form>`);
    document.getElementById('form-budget-category').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('budget-category-name').value.trim();
      if (!name || (Object.hasOwn(Object.prototype,name)||name==='prototype')) return showToast('Nama kategori tidak valid');
      if (state.categoriesExpense.some(x => x.toLocaleLowerCase() === name.toLocaleLowerCase() && x !== oldName)) return showToast('Kategori dengan nama tersebut sudah ada');
      if (editing && oldName !== name) {
        state.categoriesExpense = state.categoriesExpense.map(x => x === oldName ? name : x);
        state.transactions.forEach(t => { if (t.type === 'Pengeluaran' && t.category === oldName) t.category = name; });
        (state.onlineOrders || []).forEach(o => { if (o.category === oldName) o.category = name; });
        Object.values(state.monthlyBudgets || {}).forEach(bucket => {
          if (Object.prototype.hasOwnProperty.call(bucket, oldName)) {
            if (!Object.prototype.hasOwnProperty.call(bucket, name)) bucket[name] = bucket[oldName];
            delete bucket[oldName];
          }
        });
        if (state.budgets && Object.prototype.hasOwnProperty.call(state.budgets, oldName)) {
          if (!Object.prototype.hasOwnProperty.call(state.budgets, name)) state.budgets[name] = state.budgets[oldName];
          delete state.budgets[oldName];
        }
      } else if (!editing) {
        state.categoriesExpense.push(name);
        state.archivedExpenseCategories = (state.archivedExpenseCategories || []).filter(x => x.toLocaleLowerCase() !== name.toLocaleLowerCase());
      }
      if (!saveState()) return; closeModal(); renderAll(); showToast(editing ? 'Kategori diperbarui' : 'Kategori ditambahkan');
    });
  }

  function archiveBudgetCategory(name) {
    const used = state.transactions.filter(t => t.type === 'Pengeluaran' && t.category === name).length;
    const hasBudget = Object.values(state.monthlyBudgets || {}).some(bucket => bucket && Object.prototype.hasOwnProperty.call(bucket, name));
    const message = used || hasBudget
      ? `Kategori ini terkait dengan ${used} transaksi dan/atau riwayat anggaran. Kategori akan dihapus dari daftar pilihan; transaksi dan riwayat anggaran lama tetap dipertahankan.`
      : 'Kategori akan dihapus dari daftar pilihan. Kamu dapat menambahkannya kembali nanti.';
    askConfirm('Hapus kategori?', message, 'Hapus', { danger: true }).then(ok => {
      if (!ok) return;
      state.categoriesExpense = state.categoriesExpense.filter(x => x !== name);
      state.archivedExpenseCategories = [...new Set([...(state.archivedExpenseCategories || []), name])];
      if (!saveState()) return; renderAll(); showToast('Kategori dihapus. Riwayat lama tetap aman.');
    });
  }

  function budgetFor(cat, year, month) {
    const none = { amount: 0, note: cat === 'Pinjaman Keluar (Piutang)' ? 'Fleksibel' : '' };
    if (month !== 'all') return (state.monthlyBudgets[`${year}-${month}`] || {})[cat] || none;
    const sum = Object.entries(state.monthlyBudgets).filter(([k]) => k.startsWith(year + '-'))
      .reduce((a, [, m]) => a + (Number((m[cat] || {}).amount) || 0), 0);
    return { amount: sum, note: none.note };
  }

  function openBudgetModal(cat) {
    const page = getSelectedYearMonth('budget-year', 'budget-month');
    const startM = page.month === 'all' ? todayISO().slice(5, 7) : page.month;
    const cfg = budgetFor(cat, page.year, startM);
    const years = [...new Set([...getAvailableYears().map(String), page.year, String(Number(todayISO().slice(0, 4)) + 1)])].sort();
    const mOpts = MONTHS_ID.map((m, i) => { const v = String(i + 1).padStart(2, '0'); return `<option value="${v}" ${v === startM ? 'selected' : ''}>${m}</option>`; }).join('');
    const yOpts = years.map(y => `<option value="${y}" ${y === page.year ? 'selected' : ''}>${y}</option>`).join('');
    openModal(`Batas: ${cat}`, `
      <form id="form-budget-item" class="stack-md">
        <div class="grid-2">
          <div class="field"><label for="b-month">Bulan</label><select id="b-month" class="select" aria-label="Bulan">${mOpts}</select></div>
          <div class="field"><label for="b-year">Tahun</label><select id="b-year" class="select" aria-label="Tahun">${yOpts}</select></div>
        </div>
        <div class="field">
          <label for="b-amt">Batas Bulanan (Rp, isi 0 jika belum diatur)</label>
          <input type="number" id="b-amt" class="input tabular" min="0" step="1" value="${Number(cfg.amount) || 0}">
        </div>
        <div class="field">
          <label for="b-note">Catatan (contoh: Fleksibel)</label>
          <input type="text" id="b-note" class="input" value="${esc(cfg.note || '')}">
        </div>
        <button type="submit" class="btn btn-primary">Simpan Anggaran</button>
      </form>
    `);
    const el = id => document.getElementById(id);
    ['b-month', 'b-year'].forEach(id => el(id).addEventListener('change', () => {
      const c = budgetFor(cat, el('b-year').value, el('b-month').value);
      el('b-amt').value = Number(c.amount) || 0;
      el('b-note').value = c.note || '';
    }));
    el('form-budget-item').addEventListener('submit', (e) => {
      e.preventDefault();
      const y = el('b-year').value, mo = el('b-month').value;
      const bucket = state.monthlyBudgets[`${y}-${mo}`] || (state.monthlyBudgets[`${y}-${mo}`] = {});
      bucket[cat] = {
        amount: Math.max(0, Math.round(Number(document.getElementById('b-amt').value) || 0)),
        note: document.getElementById('b-note').value.trim()
      };
      // Tampilkan periode yang baru disimpan
      [['budget-year', y], ['budget-month', mo]].forEach(([id, v]) => {
        const s = el(id);
        if (![...s.options].some(o => o.value === v)) s.add(new Option(v, v));
        s.value = v; syncCustomSelect(s);
      });
      if (!saveState()) return; closeModal(); renderAnggaran();
      showToast(`Anggaran ${MONTHS_ID[Number(mo) - 1]} ${y} disimpan`);
    });
  }

  const money = v => Number(String(v).replace(/\D/g, '')) || 0;
  function targetEstimate(goal, saved, deadline, freq) {
    const left = goal - saved;
    if (!goal || !deadline) return '';
    if (left <= 0) return 'Target sudah tercapai 🎉';
    const days = Math.round((Date.parse(deadline) - Date.parse(todayISO())) / 86400000);
    if (days <= 0) return 'Tenggat sudah tiba atau lewat';
    const [unit, len] = { Harian: ['hari', 1], Mingguan: ['minggu', 7] }[freq] || ['bulan', 30.44];
    const n = Math.max(1, Math.ceil(days / len));
    return `Estimasi: nabung ${formatRupiah(Math.ceil(left / n))}/${unit} selama ${n} ${unit}`;
  }

  function openTargetModal(editId) {
    const tg = editId ? state.targets.find(t => t.id === editId) : null;
    const v = (k, d = '') => tg && tg[k] ? tg[k] : d;
    const sel = (label, k, list, def) => `<div class="field"><label for="tg-${k}">${label}</label><select id="tg-${k}" class="select" aria-label="${label}">${list.map(([val, text]) => `<option value="${esc(val)}" ${val === v(k, def) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></div>`;
    const same = list => list.map(x => [x, x]);
    const amount = (label, k, ph, req) => `<div class="field"><label for="tg-${k}">${label}</label><input type="text" inputmode="numeric" id="tg-${k}" class="input tabular" placeholder="${ph}" value="${tg && tg[k] ? tg[k].toLocaleString('id-ID') : ''}" ${req}></div>`;
    openModal(tg ? 'Edit Target Wishlist' : 'Tambah Target Baru', `
      <form id="form-target" class="stack-md">
        <p class="text-muted" style="margin:0; font-size:12px">* wajib diisi</p>
        <div class="field"><label for="tg-name">Nama target *</label><input type="text" id="tg-name" class="input" placeholder="Misal: Dana Darurat / Headset baru" value="${esc(v('name'))}" required></div>
        ${amount('Target nominal (Rp) *', 'goal', 'Contoh: 1.500.000', 'required')}
        ${amount('Terkumpul (Rp), opsional: saldo awal', 'saved', '0', '')}
        <div class="field"><label for="tg-deadline">Tenggat waktu *</label><input type="date" id="tg-deadline" class="input" value="${esc(v('deadline'))}" required></div>
        <div class="grid-2">${sel('Jenis target', 'kind', same(['Wishlist', 'Kebutuhan', 'Dana Darurat']), 'Wishlist')}${sel('Prioritas', 'priority', same(['Tinggi', 'Sedang', 'Rendah']), 'Sedang')}</div>
        ${sel('Dompet pilihan (opsional)', 'wallet', [['', 'Belum ditentukan'], ...activeWallets().map(w => [w.name, w.name])], '')}
        <details ${tg ? 'open' : ''}><summary style="cursor:pointer; font-weight:700; color:var(--primary)">Opsi tambahan</summary>
          <div class="stack-md" style="margin-top:12px">
            ${sel('Rencana setoran', 'freq', same(['Harian', 'Mingguan', 'Bulanan']), 'Bulanan')}
            ${sel('Ikon', 'icon', same([...new Set(['🎯','💰','⭐',...(state.targetIcons||[]),...(tg?[tg.icon]:[])])]), '🎯')}<small class="text-muted">Warna mengikuti prioritas. Ikon tambahan dapat dibuat melalui pilihan ikon.</small>
            <div class="field"><label for="tg-note">Catatan atau tautan produk</label><input type="text" id="tg-note" class="input" value="${esc(v('note'))}"></div>
          </div>
        </details>
        <p id="tg-estimate" style="margin:0; font-weight:700; color:var(--primary)"></p>
        <button type="submit" class="btn btn-primary">Simpan Target</button>
      </form>
    `);
    const el = k => document.getElementById('tg-' + k);
    const estimate = () => { el('estimate').textContent = targetEstimate(money(el('goal').value), money(el('saved').value), el('deadline').value, el('freq').value); };
    ['goal', 'saved'].forEach(k => el(k).addEventListener('input', () => {
      el(k).value = el(k).value.replace(/\D/g, '') ? money(el(k).value).toLocaleString('id-ID') : '';
    }));
    ['goal', 'saved', 'deadline', 'freq'].forEach(k => ['input', 'change'].forEach(ev => el(k).addEventListener(ev, estimate)));
    estimate();
    document.getElementById('form-target').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!money(el('goal').value)) { showToast('Isi target nominal'); return; }
      const obj = { id: tg ? tg.id : uid('tg'), goal: money(el('goal').value), saved: money(el('saved').value) };
      ['name', 'deadline', 'kind', 'priority', 'wallet', 'freq', 'icon', 'note'].forEach(k => { obj[k] = el(k).value.trim(); });
      obj.color=({Tinggi:'expense',Sedang:'planned',Rendah:'income'})[obj.priority]||'primary';
      const allocated=state.transfers.flatMap(t=>t.allocations||[]).filter(a=>a.targetId===obj.id).reduce((n,a)=>n+a.amount,0);if(obj.saved<allocated)return showToast('Progres tidak boleh kurang dari alokasi tercatat. Batalkan transfer terkait terlebih dahulu.');
      if (tg) { const i = state.targets.findIndex(x => x.id === tg.id); if (i >= 0) state.targets[i] = obj; }
      else state.targets.push(obj);
      if (!saveState()) return; closeModal(); renderAnggaran();
      showToast('Target disimpan');
    });
  }

  function openTargetSaving(id){const tg=state.targets.find(t=>t.id===id);if(!tg)return;const opts='<option value="">Pilih dompet</option>'+activeWallets().map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');openModal('Tambah Tabungan',`<form id="form-target-saving" class="stack-md"><p class="text-muted">${esc(tg.name)} · Pindahkan uang ke dompet penyimpanan tabungan. Saldo total tidak berubah.</p><div class="field"><label for="tr-from">Dompet asal</label><select id="tr-from" class="select">${opts}</select></div><div class="field"><label for="tr-to">Dompet tujuan</label><select id="tr-to" class="select">${opts}</select></div><div class="field"><label for="saving-amount">Nominal</label><input id="saving-amount" class="input" type="number" min="1" required></div><button class="btn btn-primary">Simpan tabungan</button></form>`);document.getElementById('form-target-saving').onsubmit=e=>{e.preventDefault();const amount=Number(document.getElementById('saving-amount').value);try{ArtaLedger.transfer(state,{id:uid('tr'),date:todayISO(),fromId:document.getElementById('tr-from').value,toId:document.getElementById('tr-to').value,amount,note:'Tabung: '+tg.name,allocations:[{targetId:id,amount}]},computeWalletBalances());}catch(err){return showToast(err.message);}if(saveState()){closeModal();renderAll();showToast('Tabungan dicatat');}};}
  function openCreditPayment(id){const d=state.debts.find(x=>x.id===id);if(!d)return;const remaining=d.amount-d.paid;openModal('Bayar Tagihan Kredit',`<form id="pay-credit-form" class="stack-md"><p class="text-muted">${esc(d.name)} · Sisa ${formatRupiah(remaining)}. Pembayaran mengurangi saldo dompet, bukan pengeluaran kedua.</p><div class="field"><label for="pay-credit-wallet">Dompet pembayaran</label><select id="pay-credit-wallet" class="select"><option value="">Pilih dompet</option>${activeWallets().map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('')}</select></div><div class="field"><label for="pay-credit-amount">Nominal (Rp)</label><input id="pay-credit-amount" type="number" min="1" class="input" required></div><button class="btn btn-primary">Catat pembayaran</button></form>`);document.getElementById('pay-credit-form').onsubmit=e=>{e.preventDefault();try{ArtaLedger.payCredit(state,{id:uid('tx'),debtId:id,date:todayISO(),walletId:document.getElementById('pay-credit-wallet').value,amount:Number(document.getElementById('pay-credit-amount').value)},computeWalletBalances());}catch(err){return showToast(err.message);}if(saveState()){closeModal();renderAll();showToast('Pembayaran kredit dicatat');}};}
  function openDebtModal(editId) {
    const d = editId ? state.debts.find(x => x.id === editId) : null;
    const kind = d ? (d.jenis || 'piutang') : debtKindFilter;
    openModal(d ? 'Edit Utang & Piutang' : 'Catat Utang & Piutang', `
      <form id="form-debt" class="stack-md">
        <div class="field"><label for="d-kind">Jenis</label><select id="d-kind" class="select"><option value="piutang" ${kind==='piutang'?'selected':''}>Piutang — Akan diterima</option><option value="utang" ${kind==='utang'?'selected':''}>Utang — Perlu dibayar</option></select></div>
        <div class="field"><label for="d-name" id="d-name-label">${kind==='utang'?'Pemberi Pinjaman':'Peminjam'}</label><input type="text" id="d-name" class="input" value="${d ? esc(d.name) : ''}" required></div>
        <div class="field"><label for="d-desc">Keperluan &amp; Rincian</label><input type="text" id="d-desc" class="input" value="${d ? esc(d.desc) : ''}" required></div>
        <div class="grid-2"><div class="field"><label for="d-date">Tanggal Pinjam</label><input type="date" id="d-date" class="input" value="${d ? esc(d.date) : todayISO()}" required></div><div class="field"><label for="d-due">Tanggal Jatuh Tempo (opsional)</label><input type="date" id="d-due" class="input" value="${d ? esc(d.dueDate || '') : ''}"></div></div>
        <div class="grid-2"><div class="field"><label for="d-amt">Nominal (Rp)</label><input type="number" id="d-amt" class="input tabular" min="1000" step="1" value="${d ? d.amount : ''}" required></div><div class="field"><label for="d-paid">Sudah dibayar/diterima (Rp)</label><input type="number" id="d-paid" class="input tabular" min="0" step="1" value="${d ? d.paid : 0}"></div></div>
        <div class="field"><label for="d-wallet">Dompet / Metode Bayar</label><select id="d-wallet" class="select"><option value="">Belum ditentukan</option>${state.wallets.filter(w => !w.archived || w.name === d?.wallet).map(w=>`<option value="${esc(w.name)}" ${d&&d.wallet===w.name?'selected':''}>${esc(w.name)}</option>`).join('')}</select></div>
        <label class="cek-label"><input type="checkbox" id="d-auto" ${!d||d.autoTransaction!==false?'checked':''}><span>Catat otomatis ke transaksi &amp; saldo</span></label>
        <label class="cek-label"><input type="checkbox" id="d-lunas" ${d && d.lunas ? 'checked' : ''}><span>Tandai Lunas</span></label>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>`);
    const kindInput=document.getElementById('d-kind');
    kindInput.addEventListener('change',()=>{document.getElementById('d-name-label').textContent=kindInput.value==='utang'?'Pemberi Pinjaman':'Peminjam';});
    document.getElementById('form-debt').addEventListener('submit', e => {
      e.preventDefault(); const amount=Math.max(0,Math.round(Number(document.getElementById('d-amt').value)||0));
      const paid=Math.min(amount,Math.max(0,Math.round(Number(document.getElementById('d-paid').value)||0)));
      const obj={id:d?d.id:uid('d'),name:document.getElementById('d-name').value.trim(),desc:document.getElementById('d-desc').value.trim(),jenis:kindInput.value,date:document.getElementById('d-date').value||todayISO(),dueDate:document.getElementById('d-due').value||'',wallet:document.getElementById('d-wallet').value,autoTransaction:document.getElementById('d-auto').checked,amount,paid,lunas:document.getElementById('d-lunas').checked||(amount>0&&paid>=amount)};
      if(d){const i=state.debts.findIndex(x=>x.id===d.id);if(i>=0)state.debts[i]={...state.debts[i],...obj};}
      else {
        state.debts.push(obj);
        if(obj.autoTransaction && obj.wallet){ const incoming=obj.jenis==='utang'; const category=incoming?'Pinjaman Masuk (Utang)':'Pinjaman Keluar (Piutang)'; state.transactions.push({id:uid('tx'),date:obj.date,type:incoming?'Pemasukan':'Pengeluaran',category:(incoming?state.categoriesIncome:state.categoriesExpense).includes(category)?category:'Lainnya',desc:(incoming?'Pinjaman dari ':'Pinjaman ke ')+obj.name,method:obj.wallet,walletId:W.exact(state.wallets,obj.wallet),note:obj.desc,amount:obj.amount,status:'Lunas',cek:true,syncStatus:'new'}); }
      }
      if (!saveState()) return;closeModal();renderAll();updateSyncUI();showToast('Catatan utang & piutang disimpan');
    });
  }

  /* ===== EXPORT / IMPORT ===== */
  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /* ===== PWA SERVICE WORKER & INSTALL PROMPT ===== */
  function initPWA() {
    const swLbl = document.getElementById('sw-status-label');
    const badge = document.getElementById('pwa-status-badge');
    const desc = document.getElementById('pwa-status-desc');
    const btnInst = document.getElementById('btn-pwa-install');

    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) {
      badge.textContent = 'Terpasang';
      desc.textContent = 'Aplikasi sudah berjalan dalam mode layar penuh (PWA).';
    }

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js', { scope: './' })
        .then(reg => { reg.update().catch(() => {}); return navigator.serviceWorker.ready; })
        .then(() => setOffline(true, 'Arta Baki siap digunakan tanpa koneksi internet.'))
        .catch(() => setOffline(false, 'Mode offline tidak tersedia di alamat ini.'));
    } else {
      setOffline(false, 'Buka lewat HTTPS agar mode offline tersedia.');
    }
    function setOffline(on, text) {
      swLbl.textContent = on ? '● Aktif' : 'Tidak aktif';
      swLbl.className = 'badge ' + (on ? 'badge-income' : 'badge-neutral');
      document.getElementById('sw-status-desc').textContent = text;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      btnInst.style.display = 'inline-flex';
      badge.textContent = 'Siap Dipasang';
      desc.textContent = 'Perangkat mendukung instalasi langsung! Ketuk Instal Aplikasi untuk menambahkan ikon ke layar utama.';
    });

    btnInst.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') showToast('Aplikasi sedang dipasang...');
      deferredInstallPrompt = null;
      btnInst.style.display = 'none';
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      btnInst.style.display = 'none';
      badge.textContent = 'Terpasang';
      desc.textContent = 'Aplikasi berhasil dipasang di HP kamu.';
      showToast('Berhasil dipasang ke layar utama ✓');
    });
  }


  /* ===== SINKRONISASI GOOGLE SHEETS (APPS SCRIPT WEB APP) ===== */
  const SHEETS_API_URL = ''; // versi publik: belum ada backend
  let SHEETS_SECRET_TOKEN = '';
  try { SHEETS_SECRET_TOKEN = localStorage.getItem('artabaki_sheets_token') || ''; } catch (e) {}

  function formatBulanID(iso) {
    if (!iso || iso.length < 7) return "";
    const [y, m] = iso.slice(0, 7).split("-").map(Number);
    if (!y || !m || m < 1 || m > 12) return "";
    return `${MONTHS_ID[m - 1]} ${y}`;
  }

  function txToSheetPayload(tx) {
    return {
      tanggal: tx.date || todayISO(),
      bulan: formatBulanID(tx.date || todayISO()),
      tipe: tx.type || "Pengeluaran",
      kategori: tx.category || "",
      deskripsi: tx.desc || "",
      metodeBayar: tx.method || "",
      catatanTambahan: tx.note || "",
      nominal: Number(tx.amount) || 0,
      status: tx.status || "Lunas",
      cek: Boolean(tx.cek)
    };
  }

  function setSheetsStatus(text, badgeText, badgeClass) {
    const st = document.getElementById("sheets-sync-status");
    const bd = document.getElementById("sheets-sync-badge");
    if (st) st.textContent = text;
    if (bd && badgeText) {
      bd.textContent = badgeText;
      bd.className = "badge " + (badgeClass || "badge-neutral");
    }
  }

  function txExpectedPayload(tx) {
    if (!tx) return null;
    return {
      tanggal: String(tx.date || "").trim().slice(0, 10),
      deskripsi: String(tx.desc || "").trim(),
      nominal: Math.round(Number(tx.amount) || 0)
    };
  }

  function parseSheetsJsonResponse(rawText) {
    try {
      return JSON.parse(rawText);
    } catch (e) {
      throw new Error("Respons server bukan JSON. Pastikan akses Web App Apps Script disetel ke 'Anyone' dan sudah di-deploy versi terbaru.");
    }
  }

  let isSyncing = false;
  const SYNC_BTN_IDS = [
    'btn-sheets-pull', 'btn-sheets-push',
    'btn-menu-pull', 'btn-menu-push',
    'btn-sidebar-pull', 'btn-sidebar-push',
    'btn-hint-sheets'
  ];

  function formatSyncTimestamp() {
    const now = new Date();
    const tgl = `${now.getDate()} ${MONTHS_SHORT[now.getMonth()]}`;
    const jam = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return `${tgl} · ${jam}`;
  }

  const debtSig = d => JSON.stringify([d.name, d.desc, d.date, d.amount, d.paid, Boolean(d.lunas)]);
  function pendingDebts() {
    const upserts = state.debts.filter(d => !d.rowNumber || d.sync !== debtSig(d)).map(d => {
      const base = state.debtRows.find(r => r.row === d.rowNumber);
      return { rowNumber: d.rowNumber || 0, expectedName: base ? base.name : '', name: d.name, desc: d.desc, date: d.date, amount: d.amount, paid: d.paid, lunas: d.lunas };
    });
    const deletes = state.debtRows.filter(r => !state.debts.some(d => d.rowNumber === r.row)).map(r => ({ rowNumber: r.row, expectedName: r.name }));
    return { upserts, deletes, total: upserts.length + deletes.length };
  }
  function applySheetDebts(list) {
    state.debts = list.map(r => {
      const d = { id: 'p-' + r.rowNumber, rowNumber: r.rowNumber, name: r.name, desc: r.desc, date: r.date, amount: r.amount,
        paid: Math.min(r.amount, r.paid), lunas: Boolean(r.lunas || (r.amount > 0 && r.paid >= r.amount)) };
      d.sync = debtSig(d);
      return d;
    });
    state.debtRows = list.map(r => ({ row: r.rowNumber, name: r.name }));
  }

  const ORDER_KEYS = ['platform','date','item','eta','status','total','scheme','method','category','note','receivedDate','id'];
  const orderSig = o => JSON.stringify(ORDER_KEYS.map(k => o[k]));
  function pendingOrders() {
    const upserts = state.onlineOrders.filter(o => o.sync !== orderSig(o));
    const deletes = state.orderIds.filter(id => !state.onlineOrders.some(o => o.id === id));
    return { upserts, deletes, total: upserts.length + deletes.length };
  }
  function applySheetOrders(list) {
    const prev = new Map(state.onlineOrders.map(o => [o.id, o]));
    const used = new Set(state.onlineOrders.map(o => o.txId).filter(Boolean));
    state.onlineOrders = list.map(r => {
      const o = { courier: '', resi: '', price: 0, shipping: 0, fee: 0, discount: 0 };
      ORDER_KEYS.forEach(k => { o[k] = k === 'total' ? Number(r[k]) || 0 : String(r[k] || ''); });
      o.status = o.status === 'Diterima' ? 'Diterima' : 'Belum Diterima';
      o.scheme = o.scheme === 'COD' ? 'COD' : 'Non-COD';
      o.txId = (prev.get(o.id) || {}).txId || '';
      if (!state.transactions.some(t => t.id === o.txId)) {
        const hit = state.transactions.find(t => !used.has(t.id) && t.amount === o.total && t.date === o.date && t.desc.toLowerCase().includes(o.item.toLowerCase()));
        o.txId = hit ? hit.id : '';
        if (hit) used.add(hit.id);
      }
      o.sync = orderSig(o);
      return o;
    });
    state.orderIds = list.map(r => String(r.id));
  }

  function getPendingSyncCounts() {
    if (!SHEETS_API_URL) return { adds: 0, updates: 0, deletes: 0, total: 0 };
    const adds = state.transactions.filter(t => !t.rowNumber || t.syncStatus === 'new').length;
    const updates = state.transactions.filter(t => t.rowNumber && t.syncStatus === 'updated').length;
    const deletes = Array.isArray(state.pendingDeletes) ? state.pendingDeletes.length : 0;
    return { adds, updates, deletes, total: adds + updates + deletes + pendingDebts().total + pendingOrders().total };
  }

  function setSyncButtonsBusy(busy) {
    isSyncing = Boolean(busy);
    SYNC_BTN_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = isSyncing;
    });
  }

  function updateSyncUI(overrideStatus, overrideBadge, overrideBadgeCls) {
    const p = getPendingSyncCounts();
    const parts = [];
    if (p.adds) parts.push(`${p.adds} baru`);
    if (p.updates) parts.push(`${p.updates} ubah`);
    if (p.deletes) parts.push(`${p.deletes} hapus`);
    if (pendingDebts().total) parts.push(`${pendingDebts().total} piutang`);
    if (pendingOrders().total) parts.push(`${pendingOrders().total} belanja`);

    const pushBtnAtur = document.getElementById('btn-sheets-push');
    const pullBtnAtur = document.getElementById('btn-sheets-pull');
    const pushBtnMenu = document.getElementById('btn-menu-push');
    const pushBtnSide = document.getElementById('btn-sidebar-push');
    const pendBadge = document.getElementById('sheets-pending-badge');

    if (pushBtnAtur) {
      pushBtnAtur.textContent = p.total > 0 ? `Simpan ke Drive (${p.total})` : 'Simpan ke Drive';
      pushBtnAtur.className = p.total > 0 ? 'btn btn-primary' : 'btn btn-outline';
    }
    if (pullBtnAtur) {
      pullBtnAtur.className = p.total > 0 ? 'btn btn-outline' : 'btn btn-primary';
    }
    if (pushBtnMenu) {
      pushBtnMenu.textContent = p.total > 0 ? `Simpan ke Drive (${p.total})` : 'Simpan ke Drive';
      pushBtnMenu.className = p.total > 0 ? 'btn btn-primary' : 'btn btn-outline';
    }
    if (pushBtnSide) {
      pushBtnSide.textContent = p.total > 0 ? `Simpan ke Drive (${p.total})` : 'Simpan ke Drive';
      pushBtnSide.className = p.total > 0 ? 'btn btn-primary' : 'btn btn-outline';
    }
    if (pendBadge) {
      if (p.total > 0) {
        pendBadge.textContent = `${p.total} belum dikirim (${parts.join(', ')})`;
        pendBadge.style.display = 'inline-flex';
      } else {
        pendBadge.style.display = 'none';
      }
    }

    if (overrideStatus) {
      setSheetsStatus(overrideStatus, overrideBadge, overrideBadgeCls);
      return;
    }

    if (p.total > 0) {
      setSheetsStatus(`Ada ${p.total} perubahan lokal (${parts.join(', ')}) yang belum dikirim ke Google Sheets.`, 'Ada Perubahan', 'badge-planned');
    } else if (state.lastSyncedAt) {
      const verb = state.lastSyncAction === 'kirim' ? 'Terakhir kirim' : 'Terakhir tarik';
      setSheetsStatus(`${verb} ${state.lastSyncedAt} (${state.transactions.length} transaksi di aplikasi).`, 'Tersinkron', 'badge-income');
    } else if (state.transactions.length === 0) {
      setSheetsStatus('Mulai bersih · belum disinkronkan dengan Google Sheets.', 'Manual', 'badge-neutral');
    } else {
      setSheetsStatus(`Siap sinkronisasi manual (${state.transactions.length} transaksi lokal).`, 'Manual', 'badge-neutral');
    }
  }

  async function pullFromSheets() {
    if (isSyncing) return;
    if (!navigator.onLine) {
      updateSyncUI('Offline — tidak bisa menarik data saat ini.', 'Offline', 'badge-planned');
      showToast('Tidak ada koneksi internet');
      return;
    }
    const pending = getPendingSyncCounts();
    if (pending.total > 0) {
      const ok = await askConfirm('Tarik data dari Sheets?',
        `Ada ${pending.total} perubahan lokal yang belum dikirim.\nMenarik data sekarang akan menimpanya dengan isi Spreadsheet.`, 'Tarik data');
      if (!ok) return;
    }

    setSyncButtonsBusy(true);
    setSheetsStatus('Menarik data dari Sheets...', 'Menarik...', 'badge-planned');
    try {
      const res = await fetch(`${SHEETS_API_URL}?token=${encodeURIComponent(SHEETS_SECRET_TOKEN)}`);
      const rawText = await res.text();
      const json = parseSheetsJsonResponse(rawText);
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || `Gagal mengambil data (HTTP ${res.status})`);
      }

      // Simpan acuan transaksi tertaut: ID baris bisa bergeser setelah ditarik
      const links = state.onlineOrders.map(o => ({ o, t: state.transactions.find(t => t.id === o.txId) }));
      if (Array.isArray(json.transaksi)) {
        const oldTransactions = state.transactions;
        state.transactions = json.transaksi.map(r => {
          const normDate = (() => {
            const raw = String(r.tanggal || '').trim();
            if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
            const parsed = new Date(raw);
            if (!isNaN(parsed.getTime())) {
              const y = parsed.getFullYear();
              const m = String(parsed.getMonth() + 1).padStart(2, '0');
              const d = String(parsed.getDate()).padStart(2, '0');
              return `${y}-${m}-${d}`;
            }
            return todayISO();
          })();
          const desc = String(r.deskripsi || '').trim();
          const amount = Math.max(0, Math.round(Number(r.nominal) || 0));
          return {
            id: 'row-' + r.rowNumber,
            rowNumber: r.rowNumber,
            date: normDate,
            type: r.tipe === 'Pemasukan' ? 'Pemasukan' : 'Pengeluaran',
            category: r.kategori || 'Pengeluaran Lainnya',
            desc: desc,
            method: r.metodeBayar || 'Tunai / Cash',
            walletId: (() => { const matches = oldTransactions.filter(t => t.rowNumber === r.rowNumber && t.date === normDate && t.desc === desc && t.amount === amount && t.method === (r.metodeBayar || 'Tunai / Cash')); return matches.length === 1 ? matches[0].walletId : undefined; })(),
            note: r.catatanTambahan || '',
            amount: amount,
            status: r.status === 'Terencana' ? 'Terencana' : 'Lunas',
            cek: Boolean(r.cek),
            syncStatus: 'synced',
            syncExpected: { tanggal: normDate, deskripsi: desc, nominal: amount }
          };
        });
      }
      state.pendingDeletes = [];
      const used = new Set();
      links.forEach(({ o, t }) => {
        if (!t) return;
        const hit = state.transactions.find(n => !used.has(n.id) && n.desc === t.desc.trim() && n.amount === t.amount && n.date === t.date);
        o.txId = hit ? hit.id : '';
        if (hit) used.add(hit.id);
      });
      if (Array.isArray(json.piutang)) {
        // Piutang yang belum pernah dikirim dan belum ada di Sheets tetap disimpan
        const key = d => [d.name.trim().toLowerCase(), d.amount, d.date].join('|');
        const inSheet = new Set(json.piutang.map(key));
        const localOnly = state.debts.filter(d => !d.rowNumber && !inSheet.has(key(d)));
        applySheetDebts(json.piutang);
        state.debts.push(...localOnly);
      }
      if (Array.isArray(json.belanja)) {
        const inSheet = new Set(json.belanja.map(o => String(o.id)));
        const localOnly = state.onlineOrders.filter(o => !o.sync && !inSheet.has(o.id));
        applySheetOrders(json.belanja);
        state.onlineOrders.push(...localOnly);
      }
      if (Array.isArray(json.wallets)) {
        json.wallets.forEach(w => {
          const mine = state.wallets.find(s => s.name.toLowerCase() === String(w.name || '').trim().toLowerCase());
          if (mine && Number.isFinite(Number(w.initial))) mine.initial = Math.round(Number(w.initial));
        });
      }

      if (json.referensi) {
        if (Array.isArray(json.referensi.kategoriPengeluaran) && json.referensi.kategoriPengeluaran.length) {
          state.categoriesExpense = json.referensi.kategoriPengeluaran;
        }
        if (Array.isArray(json.referensi.kategoriPemasukan) && json.referensi.kategoriPemasukan.length) {
          state.categoriesIncome = json.referensi.kategoriPemasukan;
        }
        if (Array.isArray(json.referensi.metodeBayar) && json.referensi.metodeBayar.length) {
          state.paymentMethods = json.referensi.metodeBayar;
        }
      }

      state.lastSyncedAt = formatSyncTimestamp();
      state.lastSyncAction = 'tarik';
      if (!saveState()) return;
      populatePeriodSelectors(true);
      renderAll();
      updateSyncUI();
      showToast(`Berhasil tarik ${state.transactions.length} transaksi dari Sheets ✓`);
    } catch (err) {
      updateSyncUI('Gagal tarik data: ' + (err.message || err), 'Gagal', 'badge-expense');
      showToast('Gagal tarik data dari Sheets');
    } finally {
      setSyncButtonsBusy(false);
    }
  }

  async function pushAllToSheets() {
    if (isSyncing) return;
    if (!navigator.onLine) {
      updateSyncUI('Offline — perubahan tetap tersimpan lokal.', 'Offline', 'badge-planned');
      showToast('Tidak ada koneksi internet');
      return;
    }

    const orders = pendingOrders();
    if (orders.total) {
      setSyncButtonsBusy(true);
      try {
        const res = await fetch(SHEETS_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ token: SHEETS_SECRET_TOKEN, action: 'belanja', upserts: orders.upserts, deletes: orders.deletes })
        });
        const json = parseSheetsJsonResponse(await res.text());
        if (json.status !== 'success' || !Array.isArray(json.belanja)) throw new Error(json.message || 'Apps Script belum versi baru.');
        applySheetOrders(json.belanja);
        if (!saveState()) return;
        renderAll();
      } catch (err) {
        updateSyncUI('Gagal kirim belanja: ' + (err.message || err), 'Gagal', 'badge-expense');
        showToast('Gagal kirim belanja online');
        return;
      } finally {
        setSyncButtonsBusy(false);
      }
      if (getPendingSyncCounts().total === 0) {
        updateSyncUI();
        showToast('Belanja online terkirim ke Sheets ✓');
        return;
      }
    }

    const debts = pendingDebts();
    if (debts.total) {
      setSyncButtonsBusy(true);
      try {
        const res = await fetch(SHEETS_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ token: SHEETS_SECRET_TOKEN, action: 'piutang', upserts: debts.upserts, deletes: debts.deletes })
        });
        const json = parseSheetsJsonResponse(await res.text());
        if (json.status !== 'success' || !Array.isArray(json.piutang)) throw new Error(json.message || 'Apps Script belum versi baru.');
        applySheetDebts(json.piutang);
        if (!saveState()) return;
        renderAll();
      } catch (err) {
        updateSyncUI('Gagal kirim piutang: ' + (err.message || err), 'Gagal', 'badge-expense');
        showToast('Gagal kirim piutang');
        return;
      } finally {
        setSyncButtonsBusy(false);
      }
      if (getPendingSyncCounts().total === 0) {
        updateSyncUI();
        showToast('Piutang terkirim ke Sheets ✓');
        return;
      }
    }

    const updates = state.transactions
      .filter(t => t.rowNumber && t.syncStatus === 'updated')
      .map(t => ({
        clientId: t.id,
        rowNumber: t.rowNumber,
        expected: t.syncExpected || txExpectedPayload(t),
        data: txToSheetPayload(t)
      }));

    const deletes = (Array.isArray(state.pendingDeletes) ? state.pendingDeletes : [])
      .filter(p => Number.isInteger(Number(p.rowNumber)) && Number(p.rowNumber) >= 2)
      .map(p => ({
        rowNumber: Number(p.rowNumber),
        expected: p.expected || null
      }));

    const adds = state.transactions
      .filter(t => !t.rowNumber || t.syncStatus === 'new')
      .map(t => ({
        clientId: t.id,
        data: txToSheetPayload(t)
      }));

    const totalPending = updates.length + deletes.length + adds.length;
    if (totalPending === 0) {
      updateSyncUI();
      showToast('Tidak ada perubahan lokal untuk dikirim');
      return;
    }

    setSyncButtonsBusy(true);
    setSheetsStatus(`Mengirim ${totalPending} perubahan ke Sheets...`, 'Mengirim...', 'badge-planned');
    try {
      const res = await fetch(SHEETS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: SHEETS_SECRET_TOKEN,
          action: 'batch',
          updates,
          deletes,
          adds
        })
      });
      const rawText = await res.text();
      const json = parseSheetsJsonResponse(rawText);

      if (!res.ok || json.status !== 'success') {
        if (json.code === 'ROW_MISMATCH') {
          updateSyncUI(json.message || 'Baris Sheets berubah — tarik ulang data dulu.', 'Perlu Tarik', 'badge-planned');
          showToast('Baris di Sheets berubah — tarik data dulu');
          return;
        }
        if (String(json.message || '').includes('Action tidak dikenali')) {
          throw new Error("Apps Script belum diperbarui (action 'batch' belum ada). Tempel kode revisi lalu Deploy versi baru.");
        }
        throw new Error(json.message || `Gagal kirim (HTTP ${res.status})`);
      }

      // 1. Tandai item yang di-update (masih memakai rowNumber sebelum delete)
      if (Array.isArray(json.updated)) {
        json.updated.forEach(u => {
          const tx = state.transactions.find(t => t.id === u.clientId);
          if (tx) {
            tx.rowNumber = u.rowNumber;
            tx.syncStatus = 'synced';
            tx.syncExpected = u.expected;
          }
        });
      }

      // 2. Geser rowNumber transaksi lama yang posisinya di bawah baris terhapus
      const delRows = Array.isArray(json.deletedRowNumbers) ? json.deletedRowNumbers : [];
      if (delRows.length > 0) {
        state.transactions.forEach(tx => {
          if (tx.rowNumber) {
            const shift = delRows.filter(dr => dr < tx.rowNumber).length;
            tx.rowNumber -= shift;
          }
        });
      }
      state.pendingDeletes = [];

      // 3. Pasangkan rowNumber baru ke item yang ditambahkan (dihitung sesudah delete di server)
      if (Array.isArray(json.added)) {
        json.added.forEach(a => {
          const tx = state.transactions.find(t => t.id === a.clientId);
          if (tx) {
            tx.rowNumber = a.rowNumber;
            tx.syncStatus = 'synced';
            tx.syncExpected = a.expected;
          }
        });
      }

      state.lastSyncedAt = formatSyncTimestamp();
      state.lastSyncAction = 'kirim';
      if (!saveState()) return;
      renderAll();
      updateSyncUI();

      const summary = [];
      if (adds.length) summary.push(`${adds.length} baru`);
      if (updates.length) summary.push(`${updates.length} ubah`);
      if (deletes.length) summary.push(`${deletes.length} hapus`);
      showToast(`Terkirim ke Sheets ✓ (${summary.join(', ')})`);
    } catch (err) {
      updateSyncUI('Gagal kirim ke Sheets: ' + (err.message || err), 'Gagal', 'badge-expense');
      showToast('Gagal kirim perubahan ke Sheets');
    } finally {
      setSyncButtonsBusy(false);
    }
  }

  /* ===== SCAN STRUK / BUKTI TRANSAKSI (AI VISION VIA APPS SCRIPT) ===== */
  let activeScanController = null;
  let activeScanSeq = 0;

  function abortActiveScan() {
    activeScanSeq++;
    if (activeScanController) {
      try { activeScanController.abort(); } catch (e) {}
      activeScanController = null;
    }
  }

  function loadImageForCanvas(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(() => createImageBitmap(file))
        .then(bmp => ({
          source: bmp,
          width: bmp.width,
          height: bmp.height,
          cleanup: () => { try { bmp.close(); } catch (e) {} }
        }));
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        resolve({
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          cleanup: () => URL.revokeObjectURL(url)
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Gambar tidak bisa dibuka. Pastikan format JPG, PNG, atau WebP.'));
      };
      img.src = url;
    });
  }

  async function compressReceiptImage(file) {
    if (!file || !String(file.type || '').startsWith('image/')) {
      throw new Error('File yang dipilih bukan gambar.');
    }
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Ukuran gambar terlalu besar (maks. 25 MB).');
    }
    const imgObj = await loadImageForCanvas(file);
    try {
      const render = (maxSide, quality) => {
        const srcW = Math.max(1, imgObj.width);
        const srcH = Math.max(1, imgObj.height);
        const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
        const dstW = Math.max(1, Math.round(srcW * scale));
        const dstH = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = dstW;
        canvas.height = dstH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Perangkat tidak mendukung pemrosesan gambar.');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, dstW, dstH);
        ctx.drawImage(imgObj.source, 0, 0, dstW, dstH);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
        return { base64, dataUrl, dstW, dstH };
      };

      let out = render(1280, 0.82);
      if (out.base64.length > 1800000) {
        out = render(1024, 0.70);
      }
      if (!out.base64) throw new Error('Gagal mengonversi gambar.');
      const approxKB = Math.max(1, Math.round((out.base64.length * 0.75) / 1024));
      return {
        base64: out.base64,
        mimeType: 'image/jpeg',
        previewUrl: out.dataUrl,
        width: out.dstW,
        height: out.dstH,
        kb: approxKB
      };
    } finally {
      imgObj.cleanup();
    }
  }

  function matchSelectOption(list, rawVal) {
    if (!Array.isArray(list) || !list.length || !rawVal) return null;
    const target = String(rawVal).trim().toLowerCase();
    const exact = list.find(x => String(x).trim().toLowerCase() === target);
    if (exact) return exact;
    const partial = list.find(x => {
      const lx = String(x).trim().toLowerCase();
      return lx.includes(target) || target.includes(lx);
    });
    return partial || null;
  }

  function isValidIsoDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === m && dt.getUTCDate() === d;
  }

  function pulseField(el) {
    if (!el) return;
    const wrap = el.closest('.cselect-wrap');
    const target = wrap ? (wrap.querySelector('.cselect-trigger') || wrap) : el;
    target.classList.remove('scan-filled-pulse');
    void target.offsetWidth;
    target.classList.add('scan-filled-pulse');
  }

  function applyScanResultToTxForm(data, els) {
    const filled = [];
    const nextType = data.type === 'Pemasukan' ? 'Pemasukan' : 'Pengeluaran';
    if (els.typeSel) {
      els.typeSel.value = nextType;
      const catArr = nextType === 'Pemasukan' ? state.categoriesIncome : state.categoriesExpense;
      if (els.catSel) {
        els.catSel.innerHTML = catArr.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
        const matchedCat = matchSelectOption(catArr, data.category);
        if (matchedCat) {
          els.catSel.value = matchedCat;
          filled.push(els.catSel);
        }
        syncCustomSelect(els.catSel);
      }
      syncCustomSelect(els.typeSel);
      filled.push(els.typeSel);
    }

    if (els.dateEl && isValidIsoDate(data.date)) {
      els.dateEl.value = data.date;
      filled.push(els.dateEl);
    }

    if (els.descEl && String(data.desc || '').trim()) {
      els.descEl.value = String(data.desc).trim();
      filled.push(els.descEl);
    }

    const amt = Math.round(Number(data.amount) || 0);
    if (els.amountEl && amt > 0) {
      els.amountEl.value = String(amt);
      filled.push(els.amountEl);
    }

    if (els.statusSel) {
      const nextStatus = data.status === 'Terencana' ? 'Terencana' : 'Lunas';
      els.statusSel.value = nextStatus;
      syncCustomSelect(els.statusSel);
      filled.push(els.statusSel);
    }

    if (els.methodSel && data.method) {
      const matchedMethod = matchSelectOption(state.paymentMethods, data.method);
      if (matchedMethod) {
        els.methodSel.value = matchedMethod;
        syncCustomSelect(els.methodSel);
        filled.push(els.methodSel);
      }
    }

    if (els.noteEl && String(data.note || '').trim()) {
      els.noteEl.value = String(data.note).trim();
      filled.push(els.noteEl);
    }

    filled.forEach(pulseField);
    return amt;
  }

  async function requestReceiptScan(compressed, signal) {
    const payload = {
      token: SHEETS_SECRET_TOKEN,
      action: 'scan',
      imageBase64: compressed.base64,
      mimeType: compressed.mimeType,
      today: todayISO(),
      categoriesExpense: state.categoriesExpense,
      categoriesIncome: state.categoriesIncome,
      paymentMethods: state.paymentMethods
    };

    const res = await fetch(SHEETS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal
    });

    const rawText = await res.text();
    let json;
    try {
      json = JSON.parse(rawText);
    } catch (e) {
      throw new Error('Respons server bukan JSON. Pastikan kode scan sudah dipasang dan Web App Apps Script sudah di-deploy ulang ke versi baru.');
    }

    if (!res.ok || json.status !== 'success') {
      const msg = String(json.message || '');
      if (/authoriz|permission|oauth|external_request|izin/i.test(msg)) {
        throw new Error('Izin Apps Script belum disetujui. Di editor, jalankan cekKonfigurasiScan() atau tesIzinScan(), setujui akses UrlFetchApp, lalu deploy versi baru.');
      }
      throw new Error(msg || 'Gagal membaca gambar di server.');
    }
    if (!json.data || typeof json.data !== 'object') {
      throw new Error('Server belum mengembalikan hasil scan. Cek fungsi handleScanReceipt_ di Apps Script.');
    }
    return json.data;
  }

  /* ===== BELANJA ONLINE ===== */
  let orderFilter = 'semua';
  const ORDER_STATUS = ['Belum Diterima','Diterima'];
  const PLATFORMS = ['Shopee','TikTok Shop','Tokopedia','Lazada','Lainnya'];
  function withOld(list, old) { return old && !list.includes(old) ? [...list, old] : list; }
  function optsHTML(list, sel) { return withOld(list, sel).map(v => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join(''); }
  const isActiveOrder = o => o.status !== 'Diterima';

  function updateOrderBadges() {
    const n = state.onlineOrders.filter(isActiveOrder).length;
    ['sidebar-orders-badge','menu-orders-badge'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.textContent = n; el.style.display = n ? 'inline-flex' : 'none'; }
    });
  }

  function touchTx(t, patch) {
    Object.assign(t, patch);
    if(t.type==='Pengeluaran')t.credit=t.walletId===null;
    if (t.syncStatus !== 'new') t.syncStatus = 'updated';
  }
  function newOrderTx(o, status, date) {
    const t = { id: uid('tx'), date, type: 'Pengeluaran', category: o.category, desc: `${o.platform}: ${o.item}`,
      method: o.method, walletId: o.walletId, credit:o.walletId===null, note: o.note, amount: o.total, status, cek: status === 'Lunas', syncStatus: 'new' };
    state.transactions.push(t);
    o.txId = t.id;
  }
  function commitOrders(msg, undo) { if (!saveState()) return; renderAll(); updateSyncUI(); showToast(msg, undo); }

  function renderBelanja() {
    const all = state.onlineOrders;
    const active = all.filter(isActiveOrder);
    document.getElementById('order-kpi-active').textContent = active.length;
    const sum = l => l.reduce((a, o) => a + o.total, 0);
    const cod = active.filter(o => o.scheme === 'COD');
    document.getElementById('order-kpi-total').textContent = formatRupiah(sum(active));
    const note = document.getElementById('order-kpi-cod');
    note.hidden = !cod.length;
    note.textContent = cod.length ? `Termasuk COD ${formatRupiah(sum(cod))}, siapkan uangnya` : '';
    document.querySelector('[data-order-filter="cod"]').hidden = !cod.length;
    if (orderFilter === 'cod' && !cod.length) orderFilter = 'semua';
    document.querySelectorAll('[data-order-filter]').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.orderFilter === orderFilter)));
    document.getElementById('order-kpi-done').textContent = all.filter(o => !isActiveOrder(o) && o.receivedDate.slice(0, 7) === todayISO().slice(0, 7)).length;
    const list = all.filter(o => orderFilter === 'cod' ? isActiveOrder(o) && o.scheme === 'COD' : orderFilter === 'belum' ? isActiveOrder(o) : orderFilter === 'diterima' ? !isActiveOrder(o) : true)
      .sort((a, b) => {
        const by = document.getElementById('order-sort').value;
        if (by === 'old') return a.date.localeCompare(b.date);
        if (by === 'eta') return (a.eta || '9999').localeCompare(b.eta || '9999');
        if (by === 'high') return b.total - a.total;
        if (by === 'low') return a.total - b.total;
        return b.date.localeCompare(a.date);
      });
    const box = document.getElementById('order-list');
    if (!list.length) { box.innerHTML = '<div class="empty-box" style="padding:20px">Belum ada pesanan di sini. Ketuk "Catat pesanan" untuk menambah.</div>'; return; }
    const btn = (act, o, label, cls) => `<button type="button" class="btn btn-sm ${cls}" data-act="${act}" data-id="${esc(o.id)}">${label}</button>`;
    const actions = o => (isActiveOrder(o) ? btn('arrive', o, 'Paket tiba & Lunas', 'btn-soft') : '') + btn('edit', o, 'Edit', 'btn-outline') + btn('del', o, 'Hapus', 'btn-danger-outline');
    const eta = o => o.eta ? formatDateID(o.eta) : '-';
    const badge = o => `<span class="badge ${isActiveOrder(o) ? 'badge-planned' : 'badge-income'}">${esc(o.status)}</span>`;
    const got = o => o.receivedDate ? formatDateID(o.receivedDate) : '-';
    const tone = o => isActiveOrder(o) ? 'var(--planned)' : 'var(--income)';
    box.innerHTML = `<div class="mobile-only stack-md" style="flex-direction:column">${list.map(o => `
      <div class="tx-card" style="border-left:5px solid ${tone(o)}">
        <div class="tx-card-top"><div style="min-width:0;overflow-wrap:anywhere"><strong>${esc(o.item)}</strong><div class="card-muted">${esc(o.platform)}, ${formatDateID(o.date)}</div></div><strong class="tabular money-val">${formatRupiah(o.total)}</strong></div>
        <div class="row-wrap">${badge(o)}<span class="badge badge-neutral">${o.scheme}</span></div>
        <div class="card-muted" style="overflow-wrap:anywhere">Estimasi tiba: ${eta(o)}<br>Diterima: ${got(o)}${o.note ? '<br>' + esc(o.note) : ''}</div>
        <div class="row-wrap">${actions(o)}</div>
      </div>`).join('')}</div>
      <div class="card desktop-only" style="padding:12px"><div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Status</th><th>Estimasi tiba</th><th>Diterima</th><th class="num">Total</th><th>Aksi</th></tr></thead><tbody>${list.map(o => `
        <tr><td><strong>${esc(o.item)}</strong><div class="card-muted">${esc(o.platform)}, ${formatDateID(o.date)}${o.note ? '<br>' + esc(o.note) : ''}</div></td><td>${badge(o)} ${o.scheme}</td><td>${eta(o)}</td><td>${got(o)}</td><td class="num money-val">${formatRupiah(o.total)}</td><td><div class="row-wrap">${actions(o)}</div></td></tr>`).join('')}</tbody></table></div></div>`;
  }

  function openOrderModal(id) {
    const o = state.onlineOrders.find(x => x.id === id);
    const v = k => o ? esc(o[k]) : '';
    const f = (label, fid, inner) => `<div class="field"><label for="${fid}">${label}</label>${inner}</div>`;
    const inp = (label, k, type, extra = '') => f(label, 'o-' + k, `<input type="${type}" id="o-${k}" class="input" value="${v(k)}" ${extra}>`);
    const sel = (label, k, list, def) => f(label, 'o-' + k, `<select id="o-${k}" class="select" aria-label="${label}">${optsHTML(list, o ? o[k] : def)}</select>`);
    const num = (label, k) => inp(label, k, 'number', 'min="0" step="1" placeholder="0"');
    openModal(o ? 'Edit Pesanan' : 'Catat Pesanan Online', `
      <form id="form-order" class="stack-md">
        <div class="grid-2">${sel('Platform', 'platform', PLATFORMS, 'Shopee')}${f('Tanggal pesan', 'o-date', `<input type="date" id="o-date" class="input" value="${o ? esc(o.date) : todayISO()}" required>`)}</div>
        ${inp('Nama barang', 'item', 'text', 'required')}
        <div class="grid-2">${inp('Estimasi tiba', 'eta', 'date')}${sel('Status paket', 'status', ORDER_STATUS, 'Belum Diterima')}</div>
        ${inp('Tanggal diterima (isi jika sudah tiba)', 'receivedDate', 'date')}
        ${inp('Harga total (barang + ongkir)', 'total', 'number', 'min="1" step="1" placeholder="0" required')}
        <div class="grid-2">${sel('Skema bayar', 'scheme', ['COD','Non-COD'], 'COD')}${sel('Metode bayar', 'method', state.paymentMethods, state.paymentMethods[0])}</div>
        ${walletField('o-wallet', o ? o.walletId : undefined, o ? o.method : state.paymentMethods[0])}
        ${sel('Kategori pengeluaran', 'category', state.categoriesExpense, state.categoriesExpense[0])}
        ${inp('Catatan tambahan', 'note', 'text')}
        ${o ? '' : '<label class="cek-label"><input type="checkbox" id="o-link" checked><span>Masukkan juga ke Transaksi</span></label>'}
        <div class="row-wrap" style="justify-content:flex-end"><button type="submit" class="btn btn-primary">${o ? 'Simpan perubahan' : 'Simpan pesanan'}</button></div>
      </form>`);
    const g = k => document.getElementById('o-' + k);
    if (!o) suggestOnMethod(g('method'), g('wallet'));
    document.getElementById('form-order').addEventListener('submit', async e => {
      e.preventDefault();
      const total = Math.round(Number(g('total').value) || 0);
      if (total <= 0) { showToast('Harga total harus lebih dari Rp0'); return; }
      const source = readWallet('o-wallet');
      if (source === '' && ((!o && g('link').checked) || (o?.txId && o.walletId !== ''))) { showToast('Pilih sumber dana'); return; }
      if(source===null&&/^(tunai|cash|tunai\s*\/\s*cash)$/i.test(g('method').value.trim()))return showToast('Pilih atau tambahkan nama metode kredit, bukan Tunai / Cash');
      if(ArtaLedger.creditMethod(g('method').value)&&source!==null)return showToast('Pilih sumber dana Kredit / PayLater');
      const legacy=o&&(!o.txId||state.transactions.find(t=>t.id===o.txId&&t.walletId===null&&!t.credit));if(source===null&&legacy&&!(await askConfirm('Tautkan kredit lama?','Pastikan tagihan ini belum dicatat manual di Utang & Piutang.','Buat utang terkait')))return;
      const d = o || { id: uid('ord'), txId: '', receivedDate: '' };
      d.walletId = source;
      ['platform','date','item','eta','status','scheme','method','category','note'].forEach(k => { d[k] = g(k).value.trim(); });
      d.total = total;
      d.receivedDate = d.status === 'Diterima' ? (g('receivedDate').value || todayISO()) : '';
      const paid = d.scheme !== 'COD' || d.status === 'Diterima';
      const t = state.transactions.find(x => x.id === d.txId);
      if(o&&!t&&source===null)newOrderTx(d,paid?'Lunas':'Terencana',d.date);
      if (t) {
        // Transaksi COD yang sudah Lunas tidak diturunkan lagi
        const status = paid || (d.scheme === 'COD' && t.status === 'Lunas') ? 'Lunas' : 'Terencana';
        const patch = { amount: d.total, desc: `${d.platform}: ${d.item}`, method: d.method, walletId: d.walletId, category: d.category, note: d.note, status };
        if (status === 'Lunas') patch.cek = true;
        if (Object.keys(patch).some(k => t[k] !== patch[k])||(d.walletId===null&&!t.credit)) touchTx(t, patch);
      }
      if (!o) {
        state.onlineOrders.push(d);
        if (g('link').checked||source===null) newOrderTx(d, paid ? 'Lunas' : 'Terencana', d.date);
      }
      closeModal();
      commitOrders('Pesanan disimpan');
    });
  }

  function openArriveModal(id) {
    const o = state.onlineOrders.find(x => x.id === id);
    if (!o) return;
    const t = state.transactions.find(x => x.id === o.txId);
    openModal('Paket tiba & Lunas', `
      <form id="form-arrive" class="stack-md">
        <p class="card-muted">${esc(o.platform)}: ${esc(o.item)}</p>
        <div class="field"><label for="a-amount">Nominal aktual (Rp)</label><input type="number" id="a-amount" class="input tabular" min="1" step="1" value="${o.total}" required></div>
        <div class="field"><label for="a-date">Tanggal diterima</label><input type="date" id="a-date" class="input" value="${todayISO()}" required></div>
        <div class="field"><label for="a-method">Metode bayar</label><select id="a-method" class="select" aria-label="Metode bayar">${optsHTML(state.paymentMethods, o.method)}</select></div>
        ${walletField('a-wallet', t ? t.walletId : o.walletId, o.method)}
        ${t ? '' : `<label class="cek-label"><input type="checkbox" id="a-new" ${o.scheme === 'COD' ? 'checked' : ''}><span>Catat ke Transaksi (belum tertaut)</span></label>`}
        <div class="row-wrap" style="justify-content:flex-end"><button type="submit" class="btn btn-primary">Tandai lunas</button></div>
      </form>`);
    document.getElementById('form-arrive').addEventListener('submit', async e => {
      e.preventDefault();
      const source = readWallet('a-wallet');
      if(source===null&&/^(tunai|cash|tunai\s*\/\s*cash)$/i.test(document.getElementById('a-method').value.trim()))return showToast('Pilih atau tambahkan nama metode kredit, bukan Tunai / Cash');
      if(ArtaLedger.creditMethod(document.getElementById('a-method').value)&&source!==null)return showToast('Pilih sumber dana Kredit / PayLater');
      if (source === '' && (t || document.getElementById('a-new')?.checked)) { showToast('Pilih sumber dana'); return; }
      if(source===null&&t&&t.walletId===null&&!t.credit&&!(await askConfirm('Tautkan kredit lama?','Pastikan tagihan ini belum dicatat manual di Utang & Piutang.','Buat utang terkait')))return;
      o.walletId = source;
      o.total = Math.round(Number(document.getElementById('a-amount').value) || 0);
      o.method = document.getElementById('a-method').value;
      o.status = 'Diterima';
      o.receivedDate = document.getElementById('a-date').value || todayISO();
      if (t) {
        // Tanggal bayar COD = hari paket diterima
        const patch = { amount: o.total, method: o.method, walletId: o.walletId, status: 'Lunas', cek: true };
        if (o.scheme === 'COD') patch.date = o.receivedDate;
        touchTx(t, patch);
      } else if (document.getElementById('a-new').checked||source===null) newOrderTx(o, 'Lunas', o.receivedDate);
      closeModal();
      commitOrders('Paket diterima dan lunas ✓');
    });
  }

  function initOrderEvents() {
    document.getElementById('order-sort').addEventListener('change', renderBelanja);
    document.getElementById('btn-add-order').addEventListener('click', () => openOrderModal());
    document.getElementById('view-belanja').addEventListener('click', e => {
      const chip = e.target.closest('[data-order-filter]');
      if (chip) {
        orderFilter = chip.dataset.orderFilter;
        document.querySelectorAll('[data-order-filter]').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
        renderBelanja();
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = state.onlineOrders.findIndex(o => o.id === b.dataset.id);
      if (i < 0) return;
      const o = state.onlineOrders[i];
      if (b.dataset.act === 'edit') openOrderModal(o.id);
      else if (b.dataset.act === 'arrive') openArriveModal(o.id);
      else {
        state.onlineOrders.splice(i, 1);
        commitOrders('Pesanan dihapus (transaksinya tetap ada)', () => { state.onlineOrders.splice(i, 0, o); if (!saveState()) return; renderAll(); });
      }
    });
  }

  /* ===== GLOBAL EVENT WIRING ===== */
  function getNick() { try { return localStorage.getItem(UKEY('nick')) || ''; } catch (e) { return ''; } }
  function setNick(v) {
    try { localStorage.setItem(UKEY('nick'), v.trim().slice(0, 20)); } catch (e) { showToast('Nama tidak bisa disimpan'); }
    document.getElementById('nick-input').value = getNick();
    updateGreeting();
  }

  function updateGreeting() {
    const now = new Date(), hr = now.getHours();
    const part = hr >= 4 && hr < 11 ? 'Pagi' : hr >= 11 && hr < 15 ? 'Siang' : hr >= 15 && hr < 18 ? 'Sore' : 'Malam';
    document.getElementById('greet-title').textContent = `Selamat ${part}${getNick() ? ', ' + getNick() : ''} 👋`;
    const av = document.getElementById('greet-avatar');
    if (!av.style.backgroundImage) av.textContent = (getNick()[0] || 'A').toUpperCase();
    document.getElementById('greet-date').textContent = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(now);
  }

  function initGreeting() {
    const btn = document.getElementById('greet-avatar'), input = document.getElementById('greet-avatar-input');
    const show = src => { btn.style.backgroundImage = `url(${src})`; btn.textContent = ''; };
    try { const saved = localStorage.getItem(UKEY('avatar')); if (saved) show(saved); } catch (e) {}
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const c = document.createElement('canvas'), side = Math.min(img.width, img.height);
        c.width = c.height = 160;
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
        const data = c.toDataURL('image/jpeg', 0.82);
        URL.revokeObjectURL(url);
        show(data);
        try { localStorage.setItem(UKEY('avatar'), data); showToast('Foto profil disimpan'); }
        catch (e) { showToast('Foto tidak bisa disimpan di perangkat ini'); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); showToast('Gambar tidak bisa dibaca'); };
      img.src = url;
      input.value = '';
    });
    updateGreeting();
    const nick = document.getElementById('nick-input');
    nick.value = getNick();
    nick.addEventListener('change', () => setNick(nick.value));
    if (SUB && !localStorage.getItem(UKEY('onboard'))) setTimeout(() => {
      // Never replace a form the user has already opened. Nickname is optional in Settings.
      if (document.querySelector('.modal-backdrop.open,.cpicker-backdrop.open,.ask-overlay,.menu-backdrop.open,.notification-sheet.open')) return;
      openModal('Selamat datang di Arta Baki', `<form id="form-nick" class="stack-md">
        <div class="field"><label for="first-nick">Mau dipanggil siapa?</label><input type="text" id="first-nick" value="${esc(getNick())}" class="input" maxlength="20" required></div>
        <button type="submit" class="btn btn-primary">Mulai</button></form>`);
      document.getElementById('form-nick').addEventListener('submit', e => {
        e.preventDefault();
        setNick(document.getElementById('first-nick').value);
        localStorage.setItem(UKEY('onboard'), '1');
        closeModal();
      });
    }, 600);
    setInterval(updateGreeting, 60000);
    document.addEventListener('visibilitychange', updateGreeting);
    const handleServiceWorkerNotification = payload => {
      if (!payload || payload.type !== 'debt' || !payload.targetId) return;
      if (txDraftBaseline !== null && txDraft() !== txDraftBaseline) { showToast('Selesaikan transaksi dulu, lalu buka pengingat dari Notifikasi.'); return; }
      const debt = (state.debts || []).find(d => String(d.id) === String(payload.targetId));
      if (!debt) { showToast('Catatan utang/piutang dari notifikasi sudah tidak tersedia.'); return; }
      if (payload.notificationId) markNotificationRead(payload.notificationId);
      switchView('piutang'); debtKindFilter = debt.jenis || 'piutang'; debtFilter = 'all'; renderPiutang(); openDebtNotificationDetail(debt.id); renderNotifications();
    };
    navigator.serviceWorker?.addEventListener('message', event => { if (event.data?.type === 'ARTA_BAKI_OPEN_NOTIFICATION') handleServiceWorkerNotification(event.data.payload); });
    const coldParams = new URLSearchParams(location.search);
    if (coldParams.get('ab_notif_type') === 'debt' && coldParams.get('ab_notif_target')) {
      handleServiceWorkerNotification({type:'debt',targetId:coldParams.get('ab_notif_target'),notificationId:coldParams.get('ab_notif_id')});
      coldParams.delete('ab_notif_type'); coldParams.delete('ab_notif_target'); coldParams.delete('ab_notif_id');
      history.replaceState({}, '', location.pathname + (coldParams.toString() ? '?' + coldParams.toString() : '') + location.hash);
    }
    document.getElementById('btn-bell').addEventListener('click', openNotificationSheet);
    document.getElementById('notification-close').addEventListener('click', () => { document.getElementById('notification-sheet').classList.remove('open'); notificationReturnFocus?.focus(); });
    document.getElementById('notification-sheet').addEventListener('click', e => { if (e.target.id === 'notification-sheet') e.currentTarget.classList.remove('open'); });
    document.getElementById('notification-read-all').addEventListener('click', () => { const ids=buildNotifications().map(x=>x.id); const old=JSON.parse(localStorage.getItem(UKEY('notifications_read_ids'))||'[]'); localStorage.setItem(UKEY('notifications_read_ids'),JSON.stringify([...new Set([...old,...ids])])); renderNotifications(); showToast(ids.length ? 'Semua notifikasi ditandai sudah dibaca.' : 'Tidak ada notifikasi baru.'); });
    document.getElementById('btn-about')?.addEventListener('click', openAboutSheet);
    document.getElementById('btn-about-drawer')?.addEventListener('click', () => {
      closeMenu(true);
      openAboutSheet();
    });
    const aboutEntry = document.getElementById('about-entry-card');
    const settingsStack = document.querySelector('#view-atur .stack-lg');
    if (aboutEntry && settingsStack) settingsStack.appendChild(aboutEntry);
    renderNotifications();
    {const l=document.getElementById('reminder-permission-status');const f=()=>l.parentElement.dataset.state=window.Notification?Notification.permission:'none';new MutationObserver(f).observe(l,{childList:true,characterData:true,subtree:true});f();}
    const permissionLabel=document.getElementById('reminder-permission-status');
    const refreshPermission=()=>{ if(!('Notification' in window)) permissionLabel.textContent='Notifikasi tidak didukung browser ini'; else permissionLabel.textContent=Notification.permission==='granted'?'Izin notifikasi: Aktif':Notification.permission==='denied'?'Izin notifikasi: Diblokir di Browser':'Izin notifikasi: Belum Diizinkan'; };
    refreshPermission();
    ['remind-debt','remind-order','remind-budget','remind-drive'].forEach(id=>{const el=document.getElementById(id);const savedPref=localStorage.getItem(UKEY(id));if(savedPref!==null)el.checked=savedPref==='1';el.addEventListener('change',()=>localStorage.setItem(UKEY(id),el.checked?'1':'0'));});
    document.getElementById('btn-reminder-enable').addEventListener('click', async()=>{ if(!('Notification' in window)) return showToast('Browser ini tidak mendukung notifikasi'); if(Notification.permission==='granted') return showToast('Notifikasi sudah aktif'); const ok=await askConfirm('Aktifkan notifikasi?', 'Arta Baki akan menampilkan pengingat lokal untuk jatuh tempo, pesanan, anggaran, dan sinkronisasi Drive saat aplikasi aktif.', 'Lanjutkan'); if(!ok)return; const perm=await Notification.requestPermission(); refreshPermission(); showToast(perm==='granted'?'Notifikasi diaktifkan':perm==='denied'?'Izin diblokir browser':'Izin belum diberikan'); });
    document.getElementById('btn-reminder-test').addEventListener('click', async()=>{ if(!('Notification' in window)||Notification.permission!=='granted') return showToast('Aktifkan izin notifikasi terlebih dahulu'); const reg=await navigator.serviceWorker?.ready; if(reg?.showNotification) await reg.showNotification('Arta Baki', {body:'Notifikasi berhasil diuji.',icon:'./icons/icon-192.png',badge:'./icons/icon-192.png'}); else new Notification('Arta Baki',{body:'Notifikasi berhasil diuji.',icon:'./icons/icon-192.png'}); });
    const checkLocalReminders=async()=>{
      if(!('Notification' in window)||Notification.permission!=='granted')return;
      const day=todayISO(), once=JSON.parse(localStorage.getItem(UKEY('local_notif_days'))||'{}');
      const send=async(key,title,body,data={})=>{if(once[key])return;const reg=await navigator.serviceWorker?.ready;if(reg?.showNotification)await reg.showNotification(title,{body,icon:'./icons/icon-192.png',badge:'./icons/icon-192.png',tag:key,data});else new Notification(title,{body,icon:'./icons/icon-192.png',data});once[key]=1;};
      if(document.getElementById('remind-debt').checked){
        const due=(state.debts||[]).filter(d=>d.dueDate&&!d.lunas&&Math.ceil((new Date(d.dueDate+'T23:59:59')-new Date())/86400000)<=3);
        for(const d of due) await send('due-'+d.id+'-'+day,'Pengingat Utang & Piutang',`${d.name} · ${d.jenis==='utang'?'Utang':'Piutang'} · ${formatRupiah(Math.max(0,Number(d.amount||0)-Number(d.paid||0)))} · jatuh tempo ${formatDateID(d.dueDate)}`,{type:'debt',targetId:d.id,notificationId:'due-'+d.id+'-'+day});
      }
      if(document.getElementById('remind-order').checked){
        for(const o of (state.onlineOrders||[])){if(o.status==='Diterima'||!o.eta)continue;const late=Math.round((new Date(todayISO()+'T00:00:00')-new Date(o.eta+'T00:00:00'))/86400000);if(late>=0)await send('order-'+o.id+'-'+day,'Pesanan belum diterima',`${o.item||o.platform} · ${late === 0 ? 'estimasi tiba hari ini' : `melewati estimasi ${late} hari`}`);}
      }
      if(document.getElementById('remind-budget').checked){
        const month=day.slice(0,7),spent=(state.transactions||[]).filter(t=>t.type==='Pengeluaran'&&t.status==='Lunas'&&String(t.date).startsWith(month)).reduce((a,t)=>a+Number(t.amount||0),0),limit=Number(state.spendingLimit)||0;
        if(limit>0&&spent>=limit*.8)await send('budget-'+month+'-'+day,'Pengingat Batas Anggaran',`${formatRupiah(spent)} dari batas ${formatRupiah(limit)}`);
      }
      if(document.getElementById('remind-drive').checked){
        const sub=localStorage.getItem('artabaki_sub'), stamp=sub?localStorage.getItem(`arta_baki_${sub}_stamp`):null, age=stamp?(Date.now()-new Date(stamp).getTime())/86400000:999;
        if(localStorage.getItem(UKEY('drive_scope'))!=='1'||age>7)await send('drive-'+day,'Pengingat Sinkronisasi Drive',localStorage.getItem(UKEY('drive_scope'))==='1'?'Sudah lebih dari 7 hari sejak sinkronisasi terakhir.':'Izin Google Drive belum aktif.');
      }
      localStorage.setItem(UKEY('local_notif_days'),JSON.stringify(once));
    };
    checkLocalReminders(); document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkLocalReminders();});
    // FAB menyingkir saat digulir ke bawah agar tidak menutupi teks
    let lastY = 0;
    document.addEventListener('scroll', e => {
      const t = e.target;
      if (t !== document && !(t.classList && t.classList.contains('app-main'))) return;
      const y = t === document ? window.scrollY : t.scrollTop;
      if (Math.abs(y - lastY) < 8) return;
      document.body.classList.toggle('fab-away', y > lastY && y > 60);
      lastY = y;
    }, true);
  }

  window.ArtaBaki = {
    exportData: () => JSON.parse(JSON.stringify(state)),
    importData: raw => { try { ArtaSafety.validate(raw); state = normalizeData(raw); if (!saveState()) return false; renderAll(); return true; } catch(e) { showToast('Data ditolak: '+e.message); return false; } },
    validateData: raw => ArtaSafety.validate(raw),
    localFingerprint: () => JSON.stringify(state),
    walletBalances: () => ({ ...computeWalletBalances() }),
    toast: m => showToast(m),
    confirm: (t, m, ok, opts) => askConfirm(t, m, ok, opts)
  };

  function buildNotifications() {
    const now = new Date(); const items = [];
    if (document.getElementById('remind-debt')?.checked) (state.debts || []).forEach(d => {
      if (!d.dueDate || d.lunas) return;
      const days = Math.ceil((new Date(d.dueDate + 'T23:59:59') - now) / 86400000);
      if (days > 3) return;
      const kind = d.jenis || 'piutang';
      const remain = Math.max(0, Number(d.amount || 0) - Number(d.paid || 0));
      items.push({
        id:`due-${d.id}-${todayISO()}`, title:days < 0 ? 'Jatuh tempo terlewat' : 'Jatuh tempo mendekat',
        body:`${d.name || 'Tanpa nama'} · ${kind === 'utang' ? 'Utang' : 'Piutang'} · ${formatRupiah(remain)}`,
        detail:`Jatuh tempo ${formatDateID(d.dueDate)}`, view:'piutang', targetType:'debt', targetId:d.id,
        dueDate:d.dueDate, sortDate:d.dueDate
      });
    });
    (state.onlineOrders || []).forEach(o => { if (document.getElementById('remind-order')?.checked && o.status !== 'Diterima' && o.eta) { const days = Math.round((new Date(todayISO()+'T00:00:00')-new Date(o.eta+'T00:00:00'))/86400000); if(days>=0) items.push({id:`order-${o.id}-${todayISO()}`,title:'Pesanan belum diterima',body:`${o.item || o.platform} · ${days === 0 ? 'estimasi tiba hari ini' : `melewati estimasi ${days} hari`}`,view:'belanja',targetType:'order',targetId:o.id,sortDate:o.eta}); } });
    const month = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    const spent = (state.transactions || []).filter(t=>t.type==='Pengeluaran'&&t.status==='Lunas'&&String(t.date).startsWith(month)).reduce((a,t)=>a+Number(t.amount||0),0);
    const limit = Number(state.spendingLimit)||0;
    if(document.getElementById('remind-budget')?.checked&&limit>0&&spent>=limit*.8) items.push({id:`budget-${month}`,title:spent>=limit?'Batas bulanan terlampaui':'Pengeluaran mendekati batas',body:`${formatRupiah(spent)} dari ${formatRupiah(limit)}`,view:'anggaran',targetType:'budget',targetId:month});
    if(document.getElementById('remind-drive')?.checked){const sub=localStorage.getItem('artabaki_sub'),stamp=sub?localStorage.getItem(`arta_baki_${sub}_stamp`):null,age=stamp?(Date.now()-new Date(stamp).getTime())/86400000:999;if(localStorage.getItem(UKEY('drive_scope'))!=='1'||age>7)items.push({id:`drive-${todayISO()}`,title:'Sinkronisasi Google Drive',body:localStorage.getItem(UKEY('drive_scope'))==='1'?'Lebih dari 7 hari belum disinkronkan.':'Izin Drive belum aktif.',view:'atur',targetType:'drive',targetId:'settings'});}
    const read = JSON.parse(localStorage.getItem(UKEY('notifications_read_ids')) || '[]');
    return items.sort((a,b)=>String(a.sortDate||'').localeCompare(String(b.sortDate||'')) || a.id.localeCompare(b.id)).map(x => ({...x, read:read.includes(x.id)}));
  }

  function openDebtNotificationDetail(debtId) {
    const d = (state.debts || []).find(item => String(item.id) === String(debtId));
    if (!d) { showToast('Catatan utang/piutang ini sudah tidak tersedia atau telah dihapus.'); return false; }
    const kind = d.jenis || 'piutang';
    const amount = Number(d.amount || 0), paid = Number(d.paid || 0), remain = Math.max(0, amount - paid);
    const status = d.lunas || remain <= 0 ? 'Lunas' : 'Aktif';
    openModal(kind === 'utang' ? 'Detail Utang' : 'Detail Piutang', `<div class="stack-md debt-notification-detail">
      <div class="debt-detail-kind ${kind}">${kind === 'utang' ? 'Utang · Perlu dibayar' : 'Piutang · Akan diterima'}</div>
      <div class="debt-detail-name">${esc(d.name || 'Tanpa nama')}</div>
      <div class="text-muted">${esc(d.desc || 'Tanpa keterangan')}</div>
      <div class="debt-detail-grid"><div><span>Nominal</span><strong>${formatRupiah(amount)}</strong></div><div><span>Sudah dibayar/diterima</span><strong>${formatRupiah(paid)}</strong></div><div class="full"><span>Sisa kewajiban</span><strong>${formatRupiah(remain)}</strong></div><div><span>Tanggal pinjam</span><strong>${formatDateID(d.date)}</strong></div><div><span>Jatuh tempo</span><strong>${d.dueDate ? formatDateID(d.dueDate) : 'Belum ditentukan'}</strong></div><div class="full"><span>Status</span><strong>${status}</strong></div></div>
      <div class="row-wrap"><button type="button" class="btn btn-outline" id="debt-detail-close">Tutup</button><button type="button" class="btn btn-primary" id="debt-detail-edit">Edit catatan</button></div>
    </div>`);
    document.getElementById('debt-detail-close')?.addEventListener('click', closeModal);
    document.getElementById('debt-detail-edit')?.addEventListener('click', () => openDebtModal(d.id));
    return true;
  }

  function openNotificationTarget(item) {
    if (!item) { showToast('Notifikasi tidak ditemukan.'); return; }
    if (item.targetType === 'debt') {
      const found = (state.debts || []).some(d => String(d.id) === String(item.targetId));
      if (!found) { showToast('Catatan utang/piutang ini sudah tidak tersedia atau telah dihapus.'); return; }
      switchView('piutang');
      debtKindFilter = ((state.debts || []).find(d => String(d.id) === String(item.targetId))?.jenis || 'piutang');
      debtFilter = 'all'; renderPiutang();
      openDebtNotificationDetail(item.targetId);
      return;
    }
    switchView(item.view || 'beranda');
    if (item.targetType === 'order' && !(state.onlineOrders || []).some(o => String(o.id) === String(item.targetId))) showToast('Pesanan ini sudah tidak tersedia atau telah dihapus.');
  }

  function markNotificationRead(id) {
    const read = JSON.parse(localStorage.getItem(UKEY('notifications_read_ids')) || '[]');
    if (!read.includes(id)) read.push(id);
    localStorage.setItem(UKEY('notifications_read_ids'), JSON.stringify(read));
  }

  function renderNotifications() {
    const items = buildNotifications(); const unread = items.filter(x => !x.read).length;
    const badge = document.getElementById('hamburger-badge'); if (badge) { badge.textContent = unread; badge.style.display = unread ? 'grid' : 'none'; }
    const list = document.getElementById('notification-list'); if (!list) return;
    list.innerHTML = items.length ? items.map(x => `<button type="button" class="notification-item ${x.read?'is-read':'is-unread'}" data-notification-id="${esc(x.id)}" style="width:100%;text-align:left;background:transparent;color:inherit;border:0;border-bottom:1px solid var(--border)"><span class="notification-indicator" aria-label="${x.read?'Sudah dibaca':'Belum dibaca'}">${x.read?'○':'●'}</span><span class="notification-copy"><strong>${esc(x.title)}</strong><span class="notification-body">${esc(x.body)}</span>${x.detail?`<span class="notification-detail-line">${esc(x.detail)}</span>`:''}</span></button>`).join('') : '<div class="empty-box">Semua terkendali — belum ada pengingat baru.</div>';
    list.querySelectorAll('[data-notification-id]').forEach(btn=>btn.addEventListener('click',()=>{
      const item = buildNotifications().find(x => x.id === btn.dataset.notificationId);
      if (!item) { showToast('Notifikasi sudah tidak tersedia.'); renderNotifications(); return; }
      // Resolve target first; only mark read once the selected item is still actionable.
      if (item.targetType === 'debt' && !(state.debts || []).some(d => String(d.id) === String(item.targetId))) { showToast('Catatan utang/piutang ini sudah tidak tersedia atau telah dihapus.'); return; }
      markNotificationRead(item.id);
      document.getElementById('notification-sheet').classList.remove('open');
      openNotificationTarget(item); renderNotifications();
    }));
  }

  let notificationReturnFocus = null;
  function openNotificationSheet() { notificationReturnFocus=document.activeElement; renderNotifications(); document.getElementById('notification-sheet').classList.add('open'); document.getElementById('notification-close').focus(); }
  function openAboutSheet() {
    const C = window.ARTA_BAKI_CONFIG || {};
    const ver = C.APP_VERSION || '1.0.0';
    const waBase = C.SUPPORT_WHATSAPP || '6287793885814';
    const email = C.SUPPORT_EMAIL || 'thvalfia@gmail.com';
    const helpText = `#AB_BANTUAN · Arta Baki v${ver}\nHalo, saya butuh bantuan terkait:`;
    const helpUrl = `https://wa.me/${waBase}?text=${encodeURIComponent(helpText)}`;
    openModal('Tentang Arta Baki', `<div class="about-modern stack-md">
      <section class="about-hero">
        <div class="about-hero-mark"><img src="./icons/icon-192.png" width="62" height="62" alt="Logo Arta Baki"></div>
        <div class="about-hero-copy"><h3>Arta Baki</h3><p>Catat artamu, jaga bakimu.</p></div>
        <div class="about-badges"><span>Versi ${ver} · ${esc(C.APP_CHANNEL || 'Beta')}</span></div>
      </section>
      <div class="about-action-grid"><button class="about-action" type="button" id="about-help"><span class="about-action-icon">?</span><span>Bantuan</span></button><button class="about-action" type="button" id="about-feedback"><span class="about-action-icon">✎</span><span>Masukan</span></button><button class="about-action" type="button" id="about-share"><span class="about-action-icon">↗</span><span>Bagikan</span></button></div>
      <section class="about-section"><div class="about-section-heading">Kreator</div><div class="about-creator"><div class="about-avatar">A</div><div class="about-creator-copy"><strong>Alfia</strong><span>Pencipta &amp; Pengembang</span></div><a class="about-profile-link" href="https://github.com/gizelleadrey" target="_blank" rel="noopener">Profil <span>›</span></a></div><div class="about-contact-row"><a class="btn btn-outline btn-sm" href="https://wa.me/${waBase}?text=${encodeURIComponent('#AB_UMUM · Arta Baki v'+ver)}" target="_blank" rel="noopener">Chat WA</a><button type="button" class="btn btn-outline btn-sm" id="about-copy-email">Salin Email</button><a class="btn btn-outline btn-sm" href="mailto:${email}">Kirim Email</a></div></section>
      <section class="about-section"><div class="about-section-heading">Informasi &amp; Aplikasi</div><div class="about-list-row"><button type="button" id="about-changelog"><span>Catatan Perubahan</span><small>v${ver}</small></button><span>›</span></div><div class="about-list-row"><button type="button" id="about-update"><span>Cek Pembaruan</span></button><span>›</span></div><a class="about-list-row" href="/privasi.html"><span>Kebijakan Privasi</span><span>›</span></a><a class="about-list-row" href="/syarat.html"><span>Persyaratan Layanan</span><span>›</span></a></section>
      <div class="about-footer">Data disimpan di perangkat, Drive untuk cadangan.<br>© ${new Date().getFullYear()} Arta Baki</div>
      <a class="about-help-link" href="${helpUrl}" target="_blank" rel="noopener">Butuh bantuan? Chat WhatsApp</a>
    </div>`);
    setTimeout(() => {
      document.getElementById('about-share')?.addEventListener('click', async () => {
        const url='https://arta-baki.vercel.app';
        try { if (navigator.share) await navigator.share({title:'Arta Baki',url}); else { await navigator.clipboard.writeText(url); showToast('Tautan disalin'); } } catch(e) {}
      });
      document.getElementById('about-update')?.addEventListener('click', async () => {
        try { const reg=await navigator.serviceWorker?.getRegistration(); await reg?.update(); showToast('Pemeriksaan pembaruan selesai'); } catch(e) { showToast('Tidak dapat memeriksa pembaruan'); }
      });
      document.getElementById('about-help')?.addEventListener('click', () => openModal('Bantuan & FAQ', `<div class="stack-md"><details><summary>Apakah file lain di Google Drive saya aman?</summary><p>Izin drive.file membatasi akses pada file yang dibuat atau dibuka melalui aplikasi.</p></details><details><summary>Bagaimana cara memasang Arta Baki ke layar utama HP?</summary><p>Android: menu Chrome → Tambahkan ke layar utama. iPhone: Safari → Bagikan → Add to Home Screen.</p></details><details><summary>Apa yang terjadi jika izin Drive belum dicentang?</summary><p>Data lokal tetap tersedia; sinkronisasi Drive belum aktif.</p></details><details><summary>Cara mencadangkan data &amp; pindah HP?</summary><p>Login dengan akun Google yang sama, lalu Ambil dari Drive atau pulihkan ekspor JSON.</p></details><details><summary>Kenapa data belum berubah di perangkat lain?</summary><p>Gunakan Simpan ke Drive pada perangkat sumber dan Ambil dari Drive pada perangkat tujuan.</p></details><div class="row-between"><span class="text-muted">Masih butuh bantuan?</span><a class="btn btn-outline btn-sm" href="${helpUrl}" target="_blank" rel="noopener">Chat WhatsApp</a></div></div>`));
      document.getElementById('about-copy-email')?.addEventListener('click', async()=>{try{await navigator.clipboard.writeText(email);showToast('Email disalin');}catch(e){showToast('Tidak dapat menyalin email');}});
      document.getElementById('about-changelog')?.addEventListener('click',()=>openModal('Catatan Perubahan', `<div class="stack-md"><strong>v${ver} · Rev. 18A</strong><ul><li>Transfer, alokasi target, dan kredit terhubung ke riwayat transaksi.</li><li>Batas belanja fleksibel, pilihan ikon kustom, dan tampilan Tentang yang lebih ringkas.</li><li>Penyempurnaan formulir transaksi dan perlindungan perubahan belum disimpan.</li><li>Perbaikan navigasi keyboard, keterbacaan, dan ukuran kontrol.</li><li>Mempertahankan pengamanan akun, sinkronisasi Drive, dan mesin saldo revisi sebelumnya.</li></ul></div>`));
      document.getElementById('about-feedback')?.addEventListener('click', () => {
        openModal('Kritik, Saran & Lapor Bug', `<form id="about-feedback-form" class="stack-md"><label>Kategori<select id="feedback-kind" class="select"><option value="#AB_SARAN">Saran Fitur</option><option value="#AB_BUG">Lapor Bug</option><option value="#AB_UMUM">Masukan Umum</option></select></label><label>Pesan<textarea id="feedback-message" class="input" rows="4" required></textarea></label><label><input id="feedback-info" type="checkbox"> Sertakan info aplikasi &amp; perangkat</label><button class="btn btn-primary" type="submit">Kirim via WhatsApp</button><a id="feedback-email" href="mailto:${email}">Kirim via Email</a><button type="button" class="btn btn-outline btn-sm" id="feedback-copy">Salin Pesan</button><p class="text-muted" style="font-size:11px;margin:0">Pengiriman WhatsApp akan membuka aplikasi WA agar kamu bisa meninjau pesan sebelum menekan Kirim.</p></form>`);
        document.getElementById('about-feedback-form')?.addEventListener('submit', ev => {
          ev.preventDefault();
          const tag=document.getElementById('feedback-kind').value;
          const category=document.getElementById('feedback-kind').selectedOptions[0].text;
          const message=document.getElementById('feedback-message').value.trim();
          const include=document.getElementById('feedback-info').checked;
          const info=include ? `\nInfo: ${navigator.userAgent.slice(0,100)} · Izin Drive: ${localStorage.getItem(UKEY('drive_scope'))==='1'?'Aktif':'Belum aktif'}` : '';
          const body=`${tag} · Arta Baki v${ver}\nKategori: ${category}\nPesan: ${message}${info}`;
          location.href=`https://wa.me/${waBase}?text=${encodeURIComponent(body)}`;
        });
        const kind=document.getElementById('feedback-kind'), infoBox=document.getElementById('feedback-info');
        kind.addEventListener('change',()=>{infoBox.checked=kind.value==='#AB_BUG';});
        document.getElementById('feedback-copy')?.addEventListener('click',async()=>{const tag=kind.value,category=kind.selectedOptions[0].text,message=document.getElementById('feedback-message').value.trim(),info=infoBox.checked?`\nInfo: ${navigator.userAgent.slice(0,100)} · Izin Drive: ${localStorage.getItem(UKEY('drive_scope'))==='1'?'Aktif':'Belum aktif'}`:'';const body=`${tag} · Arta Baki v${ver}\nKategori: ${category}\nPesan: ${message}${info}`;try{await navigator.clipboard.writeText(body);showToast('Pesan disalin');}catch(e){showToast('Tidak dapat menyalin pesan');}});
        document.getElementById('feedback-email')?.addEventListener('click',ev=>{const tag=kind.value,category=kind.selectedOptions[0].text,message=document.getElementById('feedback-message').value.trim(),info=infoBox.checked?`\nInfo: ${navigator.userAgent.slice(0,100)} · Izin Drive: ${localStorage.getItem(UKEY('drive_scope'))==='1'?'Aktif':'Belum aktif'}`:'',body=`${tag} · Arta Baki v${ver}\nKategori: ${category}\nPesan: ${message}${info}`;ev.currentTarget.href=`mailto:${email}?subject=${encodeURIComponent(`${tag} Arta Baki v${ver} - ${category}`)}&body=${encodeURIComponent(body)}`;});

      });
    }, 0);
  }

  function initEvents() {
    document.getElementById('btn-tx-filter').addEventListener('click', e => {
      const open = document.getElementById('btn-tx-filter').closest('.filter-bar').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
    document.getElementById('btn-hint-close').addEventListener('click', () => {
      try { localStorage.setItem(UKEY('hint'), '1'); } catch (e) {}
      document.getElementById('first-run-hint').style.display = 'none';
    });
    document.getElementById('btn-hint-drive').addEventListener('click', () => { switchView('atur'); document.getElementById('gd-load')?.click(); });
    document.getElementById('hero-limit-text').addEventListener('click', e => {
      if (e.target.closest('button')) document.getElementById('btn-menu-controls').click();
    });
    const tokenInput = document.getElementById('sheets-token');
    tokenInput.value = SHEETS_SECRET_TOKEN;
    document.getElementById('btn-token-eye').addEventListener('click', e => {
      const show = tokenInput.type === 'password';
      tokenInput.type = show ? 'text' : 'password';
      e.currentTarget.textContent = show ? 'Sembunyikan' : 'Lihat';
      e.currentTarget.setAttribute('aria-pressed', String(show));
    });
    tokenInput.addEventListener('change', () => {
      SHEETS_SECRET_TOKEN = tokenInput.value.trim();
      try { localStorage.setItem('artabaki_sheets_token', SHEETS_SECRET_TOKEN); showToast('Token disimpan'); }
      catch (e) { showToast('Token tidak bisa disimpan'); }
    });
    initGreeting();
    document.addEventListener('invalid', e => {
      e.preventDefault();
      const label = e.target.labels && e.target.labels[0] ? e.target.labels[0].textContent.trim() : 'Kolom';
      showToast(`Periksa lagi: ${label}`);
      e.target.focus();
    }, true);
    initOrderEvents();
    // Nav tabs (mobile + desktop)
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Full Menu Panel (Opsi 1)
    const menuToggle = document.getElementById('btn-menu-toggle');
    if (menuToggle) {
      menuToggle.addEventListener('click', () => {
        const isOpen = document.getElementById('menu-backdrop').classList.contains('open');
        if (isOpen) closeMenu(true); else openMenu();
      });
    }
    document.getElementById('btn-menu-close').addEventListener('click', () => closeMenu(true));
    document.getElementById('menu-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'menu-backdrop') closeMenu(true);
    });
    document.getElementById('mobile-brand-home').addEventListener('click', () => switchView('beranda'));
    document.getElementById('mobile-brand-home').addEventListener('keydown', e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();switchView('beranda');}});

    document.getElementById('btn-menu-add-tx').addEventListener('click', () => { closeMenu(false); openTxModal(); });
    document.getElementById('btn-menu-transfer').addEventListener('click', () => { closeMenu(false); openTransferModal(); });
    document.getElementById('btn-menu-split').addEventListener('click', () => { closeMenu(false); openSplitModal('wallet'); });
    document.getElementById('btn-menu-controls').addEventListener('click', () => { closeMenu(false); openControlsModal(); });
    document.getElementById('btn-menu-pull')?.addEventListener('click', () => { closeMenu(false); switchView('atur'); document.getElementById('gd-load')?.click(); });
    document.getElementById('btn-menu-push')?.addEventListener('click', () => { closeMenu(false); switchView('atur'); document.getElementById('gd-save')?.click(); });
    document.getElementById('btn-sidebar-pull')?.addEventListener('click', () => pullFromSheets());
    document.getElementById('btn-sidebar-push')?.addEventListener('click', () => pushAllToSheets());

    document.querySelectorAll('.menu-theme-btn').forEach(btn => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
    });

    if (window.matchMedia) {
      window.matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
        if (e.matches) closeMenu(false);
      });
    }

    // Header actions
    document.getElementById('btn-mobile-search').addEventListener('click', () => {
      switchView('transaksi');
      setTimeout(() => document.getElementById('tx-search').focus(), 220);
    });
    const toggleThemeQuick = () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    };
    document.getElementById('btn-theme-toggle').addEventListener('click', toggleThemeQuick);
    document.getElementById('btn-sidebar-theme').addEventListener('click', toggleThemeQuick);

    document.querySelectorAll('.theme-card').forEach(btn => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
    });

    // Privacy eye
    document.getElementById('btn-privacy-eye').addEventListener('click', () => {
      const isHidden = document.documentElement.getAttribute('data-hide-amounts') === '1';
      applyHideAmounts(!isHidden);
    });

    // Hero wallet switcher tabs
    document.getElementById('hero-wallet-tabs').addEventListener('click', (e) => {
      const t = e.target.closest('.hero-tab');
      if (!t) return;
      heroWallet = t.dataset.hw;
      renderBeranda();
    });

    // Primary buttons
    ['btn-hero-add-tx','btn-add-tx','btn-sidebar-add-tx'].forEach(id => {
      document.getElementById(id).addEventListener('click', () => openTxModal());
    });
    document.getElementById('btn-hero-transfer').addEventListener('click', openTransferModal);
    document.getElementById('btn-hero-controls').addEventListener('click', openControlsModal);
    document.getElementById('btn-dash-controls')?.addEventListener('click', openControlsModal);
    document.getElementById('btn-atur-controls').addEventListener('click', openControlsModal);
    document.getElementById('btn-dash-split').addEventListener('click', () => openSplitModal('wallet'));
    document.getElementById('btn-atur-split').addEventListener('click', () => openSplitModal('wallet'));
    document.getElementById('btn-targets-split').addEventListener('click', () => {
      if (state.targets.length < 2) { showToast('Tambahkan minimal 2 target wishlist dulu'); return; }
      openSplitModal('target');
    });
    document.getElementById('btn-dash-edit-wallet').addEventListener('click', () => switchView('atur'));
    document.getElementById('fab-add-tx').addEventListener('click', () => {
      const a = fabAction();
      if (a) a[1]();
    });
    document.getElementById('btn-add-debt').addEventListener('click', () => openDebtModal());

    // First-run onboarding buttons
    document.getElementById('btn-hint-sheets')?.addEventListener('click', () => pullFromSheets());
    document.getElementById('btn-hint-import').addEventListener('click', () => {
      switchView('atur');
      setTimeout(() => document.getElementById('input-import-json').click(), 200);
    });
    document.getElementById('btn-hint-wallet').addEventListener('click', () => {
      switchView('atur');
      setTimeout(() => document.querySelector('#form-wallets [data-opening]')?.focus(), 200);
    });

    // Period filters & KPI dot-matrix dropdowns
    ['dash-year','dash-month','kpi-inc-scope','kpi-exp-scope'].forEach(id => {
      document.getElementById(id).addEventListener('change', renderBeranda);
    });
    ['budget-year','budget-month'].forEach(id => {
      document.getElementById(id).addEventListener('change', renderAnggaran);
    });
    ['tx-filter-year','tx-filter-month','tx-filter-type','tx-filter-status','tx-sort'].forEach(id => {
      document.getElementById(id).addEventListener('change', renderTransaksi);
    });
    document.getElementById('tx-search').addEventListener('input', renderTransaksi);
    document.getElementById('tx-prev').addEventListener('click',()=>{txPage--;renderTransaksi();});
    document.getElementById('tx-next').addEventListener('click',()=>{txPage++;renderTransaksi();});
    document.getElementById('btn-tx-reset').addEventListener('click', () => {
      document.getElementById('tx-search').value = '';
      txQuickFilter = 'all';
      document.querySelectorAll('[data-tx-quick]').forEach(b => b.setAttribute('aria-pressed', b.dataset.txQuick === 'all'));
      ['tx-filter-year','tx-filter-month','tx-filter-type','tx-filter-status'].forEach(id => {
        const s = document.getElementById(id); s.value = 'all'; syncCustomSelect(s);
      });
      const sortSel = document.getElementById('tx-sort');
      if (sortSel) { sortSel.value = 'date-desc'; syncCustomSelect(sortSel); }
      renderTransaksi();
    });

    // Quick chips
    document.querySelectorAll('[data-tx-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        txQuickFilter = btn.dataset.txQuick;
        document.querySelectorAll('[data-tx-quick]').forEach(b => b.setAttribute('aria-pressed', b === btn));
        renderTransaksi();
      });
    });
    document.querySelectorAll('[data-go-debt]').forEach(b => b.addEventListener('click', () => { switchView('piutang'); debtKindFilter = b.dataset.goDebt; debtFilter = 'all'; renderPiutang(); }));
    const openWallet = e => {
      const row = e.target.closest('[data-wallet]');
      if (!row || (e.type === 'keydown' && e.key !== 'Enter')) return;
      heroWallet = row.dataset.wallet; renderBeranda();
      document.querySelector('.hero-wallet').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    ['click', 'keydown'].forEach(t => document.getElementById('dash-wallets').addEventListener(t, openWallet));
    document.querySelectorAll('[data-debt-kind]').forEach(btn => btn.addEventListener('click', () => { debtKindFilter=btn.dataset.debtKind; debtFilter='all'; renderPiutang(); }));
    document.querySelectorAll('[data-debt-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        debtFilter = btn.dataset.debtFilter;
        document.querySelectorAll('[data-debt-filter]').forEach(b => b.setAttribute('aria-pressed', b === btn));
        renderPiutang();
      });
    });

    // Anggaran subtabs
    document.getElementById('subtab-budget').addEventListener('click', () => {
      setTimeout(updateFab, 0);
      document.getElementById('subtab-budget').setAttribute('aria-selected', 'true');
      document.getElementById('subtab-targets').setAttribute('aria-selected', 'false');
      document.getElementById('panel-budget').hidden = false;
      document.getElementById('panel-targets').hidden = true;
    });
    document.getElementById('subtab-targets').addEventListener('click', () => {
      setTimeout(updateFab, 0);
      document.getElementById('subtab-targets').setAttribute('aria-selected', 'true');
      document.getElementById('subtab-budget').setAttribute('aria-selected', 'false');
      document.getElementById('panel-targets').hidden = false;
      document.getElementById('panel-budget').hidden = true;
    });

    // Wallet initial balance form
    document.getElementById('form-wallets').addEventListener('submit', (e) => {
      e.preventDefault();
      const next = window.ArtaBaki.exportData();
      for (const input of e.currentTarget.querySelectorAll('[data-opening]')) {
        const w = next.wallets.find(w => w.id === input.dataset.opening);
        if (w) w.initial = Math.max(0, Math.round(Number(input.value) || 0));
      }
      if (window.ArtaBaki.importData(next)) showToast('Saldo awal dompet diperbarui ✓');
    });

    // Add category / method
    const addRef = (inputId, arr, label) => {
      const inp = document.getElementById(inputId);
      const val = inp.value.trim();
      if (!val || Object.hasOwn(Object.prototype,val) || val==='prototype') return showToast('Nama tidak valid');
      if (arr.includes(val)) { showToast(`${label} sudah ada`); return; }
      arr.push(val); inp.value = '';
      if (arr === state.categoriesExpense && !state.budgets[val]) state.budgets[val] = { amount: 0, note: '' };
      if (!saveState()) return; renderAll(); showToast(`${label} ditambahkan`);
    };
    document.getElementById('btn-add-cat-exp').addEventListener('click', () => addRef('new-cat-exp', state.categoriesExpense, 'Kategori'));
    document.getElementById('btn-add-cat-inc').addEventListener('click', () => addRef('new-cat-inc', state.categoriesIncome, 'Kategori'));
    document.getElementById('btn-add-method').addEventListener('click', () => addRef('new-method', state.paymentMethods, 'Metode bayar'));

    // Backup & Restore
    document.getElementById('btn-sheets-pull')?.addEventListener('click', () => pullFromSheets());
    document.getElementById('btn-sheets-push')?.addEventListener('click', () => pushAllToSheets());
    const BACKUP_SCHEMA_VERSION = 2;
    const BACKUP_MODULES = ['transactions','wallets','transfers','categoriesExpense','archivedExpenseCategories','categoriesIncome','paymentMethods','budgets','monthlyBudgets','targets','debts','debtRows','onlineOrders','orderIds','pendingDeletes','lastSyncedAt','lastSyncAction'];
    const BACKUP_PREF_KEYS = [THEME_KEY,HIDE_KEY,UKEY('remind-debt'),UKEY('remind-order'),UKEY('remind-budget'),UKEY('remind-drive'),UKEY('notifications_read_ids'),UKEY('local_notif_days'),UKEY('nick'),UKEY('avatar'),UKEY('onboard'),UKEY('stamp'),UKEY('backup_last_at')];
    function updateGlobalBackupStatus() {
      const label = document.getElementById('global-backup-last');
      if (!label) return;
      const value = localStorage.getItem(UKEY('backup_last_at'));
      label.textContent = value ? new Date(value).toLocaleString('id-ID') : 'Belum ada';
    }
    updateGlobalBackupStatus();
    function makeGlobalBackup() {
      const snapshot = JSON.parse(JSON.stringify(state));
      const preferences = {};
      BACKUP_PREF_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) preferences[k] = v; });
      return {
        format: 'arta-baki-global-backup',
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: window.ARTA_BAKI_CONFIG?.APP_VERSION || 'unknown',
        ownerSub: SUB || 'guest',
        createdAt: new Date().toISOString(),
        modules: BACKUP_MODULES.slice(),
        state: snapshot,
        preferences
      };
    }
    function validateGlobalBackup(parsed) {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('File bukan objek JSON');
      const envelope = parsed.format === 'arta-baki-global-backup';
      const payload = envelope ? parsed.state : parsed; // kompatibel dengan backup JSON versi lama
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.transactions)) throw new Error('Daftar transaksi tidak ditemukan');
      if (envelope) {
        if (!Number.isInteger(parsed.schemaVersion) || parsed.schemaVersion < 1 || parsed.schemaVersion > BACKUP_SCHEMA_VERSION) throw new Error('Versi backup tidak didukung');
        if (!Array.isArray(parsed.modules) || !BACKUP_MODULES.every(k => parsed.modules.includes(k))) throw new Error('Cakupan modul backup tidak lengkap');
        if (!parsed.ownerSub || (parsed.ownerSub !== (SUB || 'guest'))) throw new Error('Backup berasal dari akun berbeda');
        for (const key of ['wallets','transfers','categoriesExpense','categoriesIncome','paymentMethods','targets','debts','onlineOrders','debtRows','pendingDeletes']) {
          if (!Array.isArray(payload[key])) throw new Error(`Data modul ${key} tidak lengkap`);
        }
        if (!payload.monthlyBudgets || typeof payload.monthlyBudgets !== 'object' || Array.isArray(payload.monthlyBudgets)) throw new Error('Struktur anggaran bulanan tidak valid');
        if (!payload.budgets || typeof payload.budgets !== 'object' || Array.isArray(payload.budgets)) throw new Error('Struktur anggaran tidak valid');
      }
      ArtaSafety.validate(payload, {complete:envelope});
      return { payload, envelope };
    }
    document.getElementById('btn-export-json').addEventListener('click', () => {
      try {
        const backup = makeGlobalBackup();
        const checked = validateGlobalBackup(backup);
        downloadFile(`backup_global_artabaki_${todayISO()}.json`, JSON.stringify(backup, null, 2), 'application/json');
        localStorage.setItem(UKEY('backup_last_at'), new Date().toISOString());
        updateGlobalBackupStatus();
        showToast(`Backup global tervalidasi · ${checked.payload.transactions.length} transaksi`);
      } catch (err) { showToast(`Backup gagal divalidasi: ${err.message}`); }
    });
    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 20*1024*1024) { showToast("Backup terlalu besar (maksimum 20 MB)"); e.target.value=""; return; }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const checked = validateGlobalBackup(parsed);
          const before = JSON.stringify(state);
          const legacyNote = checked.envelope ? '' : ' File ini merupakan backup JSON lama tanpa metadata akun dan schema global.';
          if (!(await askConfirm('Pulihkan backup global?', `File lolos validasi struktur. Preferensi perangkat tidak ditimpa.${legacyNote}\nData lokal saat ini akan dicadangkan dahulu sebagai file terpisah, lalu diganti dengan isi backup.`, 'Pulihkan Data'))) return;
          // Simpan snapshot kondisi aktif sebelum restore; tidak mengubah data aktif jika validasi/unduhan gagal.
          if (JSON.stringify(state)!==before) throw new Error("Data berubah saat konfirmasi. Ulangi restore.");
          const preRestore = makeGlobalBackup();
          if (!lsSet(UKEY("backup_before_json_restore"),before)) throw new Error("Cadangan lokal gagal disimpan. Data aktif tidak diubah.");
          downloadFile(`backup_sebelum_restore_${todayISO()}.json`, JSON.stringify(preRestore, null, 2), 'application/json');
          const restored = normalizeData(checked.payload);
          state = restored;
          if (!saveState()) throw new Error('Data aktif dipertahankan.');
          populatePeriodSelectors(false); renderAll(); updateSyncUI(); updateGlobalBackupStatus();
          showToast(`Restore selesai · ${state.transactions.length} transaksi · ${state.targets.length} target`);
        } catch (err) {
          showToast(`Restore dibatalkan: ${err.message || 'File tidak valid'}`);
        } finally { e.target.value = ''; }
      };
      reader.readAsText(file);
    });
    document.getElementById('btn-export-tx-csv').addEventListener('click', () => {
      const hdr = ['Tanggal','Tipe','Kategori','Deskripsi','Metode Bayar','Catatan Tambahan','Nominal','Status','Cek'];
      const rows = ArtaLedger.rows(state).map(t => [t.date, t.type, t.category, t.desc, t.method, t.note, t.amount, t.status, t.cek ? 'TRUE' : 'FALSE']);
      const csv = [hdr, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
      downloadFile(`transaksi_artabaki_${todayISO()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
      showToast('CSV Transaksi diunduh');
    });
    document.getElementById('btn-export-debt-csv').addEventListener('click', () => {
      const hdr = ['ID','Jenis','Nama Pihak','Keperluan & Rincian','Tanggal Pinjam','Jatuh Tempo','Nominal','Terbayar','Sisa','Status','Dompet'];
      const rows = state.debts.map(d => [d.id, d.jenis || 'piutang', d.name, d.desc, d.date, d.dueDate || '', d.amount, d.paid, d.lunas ? 0 : Math.max(0, d.amount - d.paid), d.lunas ? 'Lunas' : 'Aktif', d.wallet || '']);
      const csv = [hdr, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
      downloadFile(`utang_piutang_artabaki_${todayISO()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
      showToast('CSV Utang & Piutang diunduh');
    });
    document.getElementById('btn-reset-empty').addEventListener('click', async () => {
      if (!(await askConfirm('Kosongkan data lokal?', 'Semua data di HP ini akan dihapus. Google Sheets tidak berubah.\nPastikan sudah Cadangkan JSON dulu.', 'Kosongkan'))) return;
      state = createDefaultData();
      if (!saveState()) return; populatePeriodSelectors(false); renderAll(); updateSyncUI();
      showToast('Data lokal dikosongkan');
    });

    document.getElementById('btn-budget-add-category')?.addEventListener('click', () => openBudgetCategoryModal());
    // Delegated dynamic actions
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      const id = btn.dataset.id;
      if (act === 'mark-paid') markTxPaid(id);
      else if (act === 'edit-tx') openTxModal(id);
      else if(act==='cancel-transfer'){askConfirm('Batalkan transfer?','Saldo kedua dompet dan progres target terkait akan dikembalikan.','Batalkan transfer',{danger:true}).then(ok=>{if(!ok)return;try{ArtaLedger.cancelTransfer(state,id,computeWalletBalances());}catch(e){return showToast(e.message);}if(saveState()){renderAll();showToast('Transfer dibatalkan');}});}
      else if (act === 'del-tx') {
        const idx = state.transactions.findIndex(t => t.id === id);
        if (idx < 0) return;
        const candidate=state.transactions[idx];
        if(candidate.credit&&state.transactions.some(p=>p.creditTxId===id))return showToast('Batalkan pelunasan terkait sebelum menghapus pembelian kredit');
        if(candidate.type==='Pelunasan Kredit'){askConfirm('Batalkan pembayaran kredit?','Saldo dompet dan sisa tagihan akan dikembalikan.','Batalkan pembayaran',{danger:true}).then(ok=>{if(!ok)return;state.transactions=state.transactions.filter(t=>t.id!==id);if(saveState()){renderAll();showToast('Pembayaran dibatalkan');}});return;}
        const oldCreditDebt=candidate.credit?state.debts.find(d=>d.creditTxId===id):null;
        const removed = state.transactions.splice(idx, 1)[0];
        let pendingEntry = null;
        if (removed.rowNumber) {
          pendingEntry = {
            id: removed.id,
            rowNumber: removed.rowNumber,
            expected: removed.syncExpected || txExpectedPayload(removed)
          };
          state.pendingDeletes = (Array.isArray(state.pendingDeletes) ? state.pendingDeletes : []).filter(p => p.id !== removed.id);
          state.pendingDeletes.push(pendingEntry);
        }
        if (!saveState()) return; renderAll(); updateSyncUI();
        showToast('Transaksi dihapus (lokal)', () => {
          if (pendingEntry) {
            state.pendingDeletes = state.pendingDeletes.filter(p => p.id !== pendingEntry.id);
          }
          state.transactions.splice(Math.min(idx, state.transactions.length), 0, removed);
          if(oldCreditDebt&&!state.debts.some(d=>d.creditTxId===id))state.debts.push(oldCreditDebt);
          if (!saveState()) return; renderAll(); updateSyncUI();
        });
      }
      else if (act === 'edit-budget') openBudgetModal(btn.dataset.cat);
      else if (act === 'rename-budget-category') openBudgetCategoryModal(btn.dataset.cat);
      else if (act === 'archive-budget-category') archiveBudgetCategory(btn.dataset.cat);
      else if (act === 'edit-target') openTargetModal(id);
      else if (act === 'del-target') {
        const target = state.targets.find(t => t.id === id);
        if (!target) return;
        if(state.transfers.some(t=>t.allocations?.some(a=>a.targetId===id)))return showToast('Target memiliki alokasi dana. Batalkan transfer terkait sebelum menghapusnya.');
        askConfirm('Hapus target?', `Target "${target.name}" dan progres pencapaiannya akan dihapus dari perangkat ini. Pastikan sudah mencadangkan data jika ingin menyimpannya.`, 'Hapus Target').then(ok => {
          if (!ok) return;
          state.targets = state.targets.filter(t => t.id !== id);
          if (!saveState()) return; renderAnggaran(); showToast('Target dihapus');
        });
      }
      else if (act === 'add-target-saving') {
        const tg = state.targets.find(t => t.id === id);
        if (!tg) return;
        openTargetSaving(tg.id);
      }
      else if (act === 'pay-debt') {
        const d = state.debts.find(x => x.id === id);
        if (!d) return;
        if(d.creditTxId){openCreditPayment(d.id);return;}
        const sisa = Math.max(0, d.amount - d.paid);
        const isDebt = d.jenis === 'utang';
        askAmount(isDebt ? 'Catat Cicilan Utang' : 'Catat Cicilan Piutang', `${isDebt?'Kepada':'Dari'} ${d.name}, sisa ${formatRupiah(sisa)}`, sisa, bayar => {
          if (bayar > sisa) { showToast('Nominal melebihi sisa utang / piutang'); return; }
          d.paid = Math.min(d.amount, d.paid + bayar);
          if (d.paid >= d.amount) d.lunas = true;
          if (d.autoTransaction !== false) { const type=isDebt?'Pengeluaran':'Pemasukan'; const preferred=isDebt?'Bayar Utang':'Pelunasan Piutang'; const categories=isDebt?state.categoriesExpense:state.categoriesIncome; state.transactions.push({id:uid('tx'),date:todayISO(),type,category:categories.includes(preferred)?preferred:'Lainnya',desc:(isDebt?'Cicilan utang kepada ':'Pelunasan piutang dari ')+d.name,method:d.wallet||state.paymentMethods[0]||'Lainnya',walletId:W.exact(state.wallets,d.wallet),note:d.desc,amount:bayar,status:'Lunas',cek:true,syncStatus:'new'}); }
          if (!saveState()) return; renderAll(); updateSyncUI(); showToast('Pembayaran dicatat ✓');
        });
      }
      else if (act === 'edit-debt') {const d=state.debts.find(d=>d.id===id);if(d?.creditTxId){openModal('Jatuh tempo kredit',`<form id="credit-due-form" class="stack-md"><p class="text-muted">Nominal dan status mengikuti transaksi kredit dan pembayaran yang terkait.</p><label for="credit-due">Jatuh tempo</label><input class="input" type="date" id="credit-due" value="${esc(d.dueDate||'')}"><button class="btn btn-primary">Simpan</button></form>`);document.getElementById('credit-due-form').onsubmit=e=>{e.preventDefault();d.dueDate=document.getElementById('credit-due').value;if(saveState()){closeModal();renderAll();}};}else openDebtModal(id);}
      else if (act === 'del-debt') {
        const idx = state.debts.findIndex(x => x.id === id);
        if (idx < 0) return;
        if(state.debts[idx].creditTxId)return showToast('Utang ini terkait pembelian kredit. Kelola dari transaksi asal.');
        const removed = state.debts.splice(idx, 1)[0];
        if (!saveState()) return; renderAll();
        showToast('Piutang dihapus', () => { state.debts.splice(idx, 0, removed); if (!saveState()) return; renderAll(); });
      }
      else if (act === 'del-ref') {
        const k = btn.dataset.kind;
        const i = Number(btn.dataset.idx);
        const arr = k === 'exp' ? state.categoriesExpense : (k === 'inc' ? state.categoriesIncome : state.paymentMethods);
        if (arr.length <= 1) { showToast('Minimal sisakan 1 item'); return; }
        arr.splice(i, 1); if (!saveState()) return; renderAtur();
      }
    });

    document.addEventListener('change', (e) => {
      const inp = e.target.closest('[data-action="toggle-cek"]');
      if (!inp) return;
      const tx = state.transactions.find(t => t.id === inp.dataset.id);
      if (!tx) return;
      if (tx.rowNumber) {
        tx.syncExpected = tx.syncExpected || txExpectedPayload(tx);
        tx.syncStatus = 'updated';
      }
      tx.cek = inp.checked;
      if (tx.cek && tx.status === 'Terencana') { tx.status = 'Lunas'; receiveOrder(tx); }
      if (!saveState()) return; renderAll(); updateSyncUI();
      showToast('Status disimpan lokal');
    });

    // Modal & Custom Picker close
    document.getElementById('btn-modal-close').addEventListener('click', requestCloseModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') requestCloseModal();
    });
    document.getElementById('cpicker-close').addEventListener('click', closeCustomPicker);
    document.getElementById('cpicker-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'cpicker-backdrop') closeCustomPicker();
    });
    document.getElementById('toast-undo-btn').addEventListener('click', () => {
      if (undoAction) undoAction();
      undoAction = null;
      document.getElementById('toast').classList.remove('show');
    });

    // Keyboard shortcuts and focus containment for sheets.
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('.ask-overlay')) return;
      const picker = document.querySelector('.cpicker-backdrop.open');
      const layer = picker || document.querySelector('.notification-sheet.open') || document.querySelector('.modal-backdrop.open') || (document.querySelector('.menu-backdrop.open') && document.getElementById('menu-panel'));
      if (picker && ['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
        const options=[...picker.querySelectorAll('.cpicker-opt:not(:disabled)')];
        if(options.length){e.preventDefault();const i=options.indexOf(document.activeElement);options[e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowDown'?(i+1)%options.length:i<0?options.length-1:(i+options.length-1)%options.length].focus();} return;
      }
      if (layer && e.key==='Tab') {
        const controls=[...layer.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,[tabindex]')].filter(x=>x.tabIndex>=0 && x.getClientRects().length && getComputedStyle(x).visibility!=='hidden');
        if(controls.length){const i=controls.indexOf(document.activeElement);if(i<0 || (e.shiftKey?i===0:i===controls.length-1)){e.preventDefault();controls[e.shiftKey?controls.length-1:0].focus();}}
      }
      if (e.key === 'Escape') {
        if (document.getElementById('cpicker-backdrop').classList.contains('open')) closeCustomPicker();
        else if (document.getElementById('notification-sheet').classList.contains('open')) document.getElementById('notification-close').click();
        else if (document.getElementById('modal-backdrop').classList.contains('open')) requestCloseModal();
        else if (document.getElementById('menu-backdrop').classList.contains('open')) closeMenu(true);
      } else if ((e.key === 'n' || e.key === 'N') && e.altKey && !e.ctrlKey && !e.metaKey && !document.querySelector('.modal-backdrop.open,.cpicker-backdrop.open,.notification-sheet.open,.ask-overlay,.menu-backdrop.open') && !document.documentElement.classList.contains('locked') && !/input|textarea|select/i.test(document.activeElement?.tagName || '') && !document.activeElement?.isContentEditable) {
        e.preventDefault();
        openTxModal();
      }
    });

    setupSheetSwipe();
    setupMenuSwipe();
  }

  /* ===== BOOT ===== */
  function init() {
    const now = new Date();
    const dateStr = `${now.getDate()} ${MONTHS_SHORT[now.getMonth()].toUpperCase()} ${now.getFullYear()}`;
    headerDateStr = dateStr;
    updateHeaderSub();
    const menuDateEl = document.getElementById('menu-date-label');
    if (menuDateEl) menuDateEl.textContent = `HARI INI · ${dateStr}`;
    document.getElementById('sidebar-date-label').textContent = dateStr;

    populatePeriodSelectors(false);
    applyTheme(lsGet(THEME_KEY) || 'light');
    applyHideAmounts(lsGet(HIDE_KEY) === '1');
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if ((lsGet(THEME_KEY) || 'light') === 'system') applyTheme('system');
      });
    }

    initEvents();
    initPWA();
    renderAll();
    updateSyncUI();

    // Handle manifest shortcut query params (?action=add or ?action=split)
    try {
      const act = new URLSearchParams(window.location.search).get('action');
      if (act === 'add') setTimeout(() => openTxModal(), 250);
      else if (act === 'split') setTimeout(() => openSplitModal('wallet'), 250);
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

