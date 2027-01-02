/* Rev17: default state and legacy normalization, independent from DOM. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./wallet-engine.js'));else root.ArtaData=factory(root.ArtaWallet);})(globalThis,function(W){
'use strict';
function todayISO(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  function createDefaultData() {
    // Akun baru: tanpa data keuangan, hanya referensi umum minimal.
    const expCats = ['Makan & Minum', 'Lainnya'];
    const budgets = {};
    return {
      appVersion: '3.0-pwa',
      spendingLimit: 0,
      spendingLimitRange: 5000000,
      limitV2: true,
      wallets: [
        { id: W.CASH_ID, name: 'Tunai / Cash', initial: 0, archived: false }
      ],
      transfers: [],
      categoriesExpense: expCats,
      archivedExpenseCategories: [],
      categoriesIncome: ['Lainnya'],
      paymentMethods: ['Tunai / Cash'],
      walletSchema: 1,
      transactions: [],
      pendingDeletes: [],
      lastSyncedAt: '',
      lastSyncAction: '',
      budgets: budgets,
      monthlyBudgets: {},
      targets: [],
      targetIcons: [],
      debts: [],
      onlineOrders: [],
      debtRows: [],
      orderIds: []
    };
  }

  function normalizeData(raw) {
    const base = createDefaultData();
    if (!raw || typeof raw !== 'object') return base;
    const d = {
      appVersion: '3.0-pwa',
      // 500.000 bawaan versi lama dianggap belum diatur
      spendingLimit: !raw.limitV2 && Number(raw.spendingLimit) === 500000 ? 0 : Math.max(0, Number(raw.spendingLimit) || 0),
      spendingLimitRange: Number.isSafeInteger(Number(raw.spendingLimitRange))&&Number(raw.spendingLimitRange)>0?Number(raw.spendingLimitRange):5000000,
      limitV2: true,
      wallets: Array.isArray(raw.wallets)
        ? raw.wallets.filter(w => w && typeof w === 'object').map(w => ({ id: w.id, name: String(w.name || '').trim(), initial: Number(w.initial) || 0, archived: Boolean(w.archived), recovered: Boolean(w.recovered) })).filter(w => w.name)
        : base.wallets,
      transfers: Array.isArray(raw.transfers) ? raw.transfers.map((tr, i) => ({
        id: tr.id || ('tr-' + (i + 1) + '-' + Date.now()),
        date: String(tr.date || todayISO()),
        from: String(tr.from || 'Tunai / Cash'), fromId: tr.fromId, toId: tr.toId,
        to: String(tr.to || 'Rekening Bank'),
        amount: Math.max(0, Math.round(Number(tr.amount) || 0)),
        note: String(tr.note || ''), ...(Array.isArray(tr.allocations)?{allocations:tr.allocations.map(a=>({targetId:String(a.targetId),amount:Number(a.amount)}))}:{})
      })) : [],
      categoriesExpense: Array.isArray(raw.categoriesExpense) ? [...new Set(raw.categoriesExpense.map(String).map(x => x.trim()).filter(Boolean))] : [...new Set([
        ...(Array.isArray(raw.transactions) ? raw.transactions.filter(t => t && t.type === 'Pengeluaran').map(t => String(t.category || '').trim()) : []),
        ...Object.keys(raw.budgets && typeof raw.budgets === 'object' ? raw.budgets : {}),
        ...Object.values(raw.monthlyBudgets && typeof raw.monthlyBudgets === 'object' ? raw.monthlyBudgets : {}).flatMap(bucket => bucket && typeof bucket === 'object' ? Object.keys(bucket) : [])
      ].filter(Boolean))],
      archivedExpenseCategories: Array.isArray(raw.archivedExpenseCategories) ? [...new Set(raw.archivedExpenseCategories.map(String).map(x => x.trim()).filter(Boolean))] : [],
      categoriesIncome: Array.isArray(raw.categoriesIncome) ? raw.categoriesIncome.map(String) : base.categoriesIncome,
      paymentMethods: Array.isArray(raw.paymentMethods) ? raw.paymentMethods.map(String) : base.paymentMethods,
      transactions: Array.isArray(raw.transactions) ? raw.transactions.map((t, i) => {
        const rn = Number(t.rowNumber);
        const item = {
          id: String(t.id || ('tx-' + (i + 1) + '-' + Date.now())),
          date: String(t.date || todayISO()),
          type: ['Pemasukan','Pelunasan Kredit'].includes(t.type)?t.type:'Pengeluaran',
          ...(typeof t.credit==='boolean'?{credit:t.credit}:{}), ...(typeof t.creditTxId==='string'?{creditTxId:t.creditTxId}:{}),
          category: String(t.category || 'Pengeluaran Lainnya'),
          desc: String(t.desc || ''),
          method: String(t.method ?? ''),
          walletId: t.walletId, legacyWalletId: t.legacyWalletId,
          note: String(t.note || ''),
          amount: Math.max(0, Math.round(Number(t.amount) || 0)),
          status: t.status === 'Terencana' ? 'Terencana' : 'Lunas',
          cek: Boolean(t.cek)
        };
        if (Number.isInteger(rn) && rn >= 2) {
          item.rowNumber = rn;
          item.syncStatus = (t.syncStatus === 'updated' || t.syncStatus === 'new') ? t.syncStatus : 'synced';
          if (t.syncExpected && typeof t.syncExpected === 'object') {
            item.syncExpected = {
              tanggal: String(t.syncExpected.tanggal || '').trim().slice(0, 10),
              deskripsi: String(t.syncExpected.deskripsi || '').trim(),
              nominal: Math.round(Number(t.syncExpected.nominal) || 0)
            };
          }
        } else {
          item.syncStatus = 'new';
        }
        return item;
      }) : [],
      pendingDeletes: Array.isArray(raw.pendingDeletes) ? raw.pendingDeletes.map((pd) => {
        const rn = Number(pd && pd.rowNumber);
        if (!Number.isInteger(rn) || rn < 2) return null;
        return {
          id: String(pd.id || ('del-' + rn)),
          rowNumber: rn,
          expected: (pd.expected && typeof pd.expected === 'object') ? {
            tanggal: String(pd.expected.tanggal || '').trim().slice(0, 10),
            deskripsi: String(pd.expected.deskripsi || '').trim(),
            nominal: Math.round(Number(pd.expected.nominal) || 0)
          } : null
        };
      }).filter(Boolean) : [],
      lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : '',
      lastSyncAction: (raw.lastSyncAction === 'tarik' || raw.lastSyncAction === 'kirim') ? raw.lastSyncAction : '',
      // Batas lama (tanpa periode) dipindahkan sekali ke Desember 2026
      monthlyBudgets: (raw.monthlyBudgets && typeof raw.monthlyBudgets === 'object') ? raw.monthlyBudgets : {
        [todayISO().slice(0, 7)]: Object.fromEntries(Object.entries(raw.budgets || {}).filter(([, v]) => v && Number(v.amount) > 0))
      },
      budgets: (raw.budgets && typeof raw.budgets === 'object') ? { ...raw.budgets } : {},
      targetIcons: Array.isArray(raw.targetIcons)?[...new Set(raw.targetIcons.filter(x=>typeof x==='string'&&x.length<=40))]:[],
      targets: Array.isArray(raw.targets) ? raw.targets.map((tg, i) => ({
        id: String(tg.id || ('tg-' + (i + 1))),
        name: String(tg.name || 'Target'),
        goal: Math.max(1, Math.round(Number(tg.goal) || 100000)),
        saved: Math.max(0, Math.round(Number(tg.saved) || 0)),
        note: String(tg.note || ''),
        deadline: String(tg.deadline || ''), kind: String(tg.kind || 'Wishlist'), priority: String(tg.priority || 'Sedang'),
        wallet: String(tg.wallet || ''), freq: String(tg.freq || 'Bulanan'), icon: String(tg.icon || '🎯'), color: String(tg.color || 'primary')
      })) : [],
      orderIds: Array.isArray(raw.orderIds) ? raw.orderIds.map(String) : [],
      debtRows: Array.isArray(raw.debtRows) ? raw.debtRows : [],
      onlineOrders: Array.isArray(raw.onlineOrders) ? raw.onlineOrders.filter(o => o && typeof o === 'object').map((o, i) => {
        const n = v => Math.max(0, Math.round(Number(v) || 0));
        const s = v => String(v || '');
        return {
          sync: s(o.sync), id: s(o.id) || 'ord-' + i, platform: s(o.platform) || 'Lainnya', date: s(o.date) || todayISO(),
          item: s(o.item), eta: s(o.eta), status: o.status === 'Diterima' ? 'Diterima' : 'Belum Diterima', courier: s(o.courier), resi: s(o.resi),
          price: n(o.price), shipping: n(o.shipping), fee: n(o.fee), discount: n(o.discount), total: n(o.total),
          scheme: o.scheme === 'COD' ? 'COD' : 'Non-COD', method: s(o.method), category: s(o.category), walletId: o.walletId,
          note: s(o.note), txId: s(o.txId), receivedDate: s(o.receivedDate)
        };
      }) : [],
      debts: Array.isArray(raw.debts) ? raw.debts.map((db, i) => {
        const amt = Math.max(0, Math.round(Number(db.amount) || 0));
        const paid = Math.max(0, Math.round(Number(db.paid) || 0));
        return {
          id: String(db.id || ('d-' + (i + 1))),
          ...(typeof db.creditTxId==='string'?{creditTxId:db.creditTxId}:{}),
          rowNumber: Number(db.rowNumber) || 0,
          sync: String(db.sync || ''),
          name: String(db.name || ''),
          desc: String(db.desc || ''),
          jenis: db.jenis === 'utang' ? 'utang' : 'piutang',
          date: String(db.date || todayISO()),
          dueDate: String(db.dueDate || ''),
          wallet: String(db.wallet || ''),
          autoTransaction: db.autoTransaction !== false,
          amount: amt,
          paid: Math.min(amt, paid),
          lunas: Boolean(db.lunas || (amt > 0 && paid >= amt))
        };
      }) : []
    };
    return W.migrate(d);
  }


return {createDefaultData,normalizeData};
});
