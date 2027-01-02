/* Rev 15A: pure wallet domain. Browser and Node tests share this implementation. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArtaWallet = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const CASH_ID = 'wallet-cash';
  const UNASSIGNED = '__unassigned__';
  const key = s => String(s ?? '').trim().toLowerCase();
  const money = n => Number.isSafeInteger(Number(n)) ? Number(n) : 0;
  const validId = s => typeof s === 'string' && /^wallet-[a-zA-Z0-9_-]+$/.test(s);
  const newId = () => 'wallet-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  function exact(wallets, name) {
    const k = key(name);
    const hits = k ? wallets.filter(w => key(w.name) === k) : [];
    return hits.length === 1 ? hits[0].id : '';
  }
  function suggest(wallets, method) {
    if (/pay\s*later|kartu\s*kredit|\bkredit\b|credit\s*card/i.test(method || '')) return null;
    return exact(wallets, method);
  }
  function migrate(data) {
    const used = new Set();
    data.wallets = data.wallets.map((w,i) => {
      let id = validId(w.id) && !used.has(w.id) ? w.id : (key(w.name) === 'tunai / cash' && !used.has(CASH_ID) ? CASH_ID : 'wallet-legacy-' + i);
      while (used.has(id)) id += '-x';
      used.add(id);
      return { ...w, id, initial: money(w.initial), archived: Boolean(w.archived) };
    });
    const known = id => data.wallets.some(w => w.id === id);
    const recover = (id, name) => {
      if (known(id)) return id;
      const found = exact(data.wallets, name);
      if (found && !validId(id)) return found;
      let next = validId(id) ? id : 'wallet-recovered-' + data.wallets.length;
      while (used.has(next)) next += '-x';
      used.add(next);
      data.wallets.push({ id: next, name: String(name || 'Dompet lama (tidak diketahui)'), initial: 0, archived: true, recovered: true });
      return next;
    };
    data.transfers.forEach(t => {
      t.fromId = recover(t.fromId, t.from);
      t.toId = recover(t.toId, t.to);
    });
    data.transactions.forEach(t => {
      if (t.walletId === undefined) t.walletId = suggest(data.wallets, t.method);
      else if (t.walletId !== null && !known(t.walletId)) {
        if (validId(t.walletId)) t.legacyWalletId = t.walletId;
        t.walletId = '';
      }
    });
    data.onlineOrders?.forEach(o => {
      const t = data.transactions.find(t => t.id === o.txId);
      if (t) o.walletId = t.walletId;
      else if (o.walletId === undefined) o.walletId = suggest(data.wallets, o.method);
      else if (o.walletId !== null && !known(o.walletId)) o.walletId = '';
    });
    data.walletSchema = 1;
    return data;
  }
  function balances(data) {
    const result = Object.create(null);
    for (const w of data.wallets) result[w.id] = money(w.initial);
    for (const t of data.transactions) {
      if (t.status !== 'Lunas' || t.walletId === null) continue;
      const id = Object.hasOwn(result,t.walletId) ? t.walletId : UNASSIGNED;
      result[id] = (result[id] || 0) + (t.type === 'Pemasukan' ? 1 : -1) * money(t.amount);
    }
    for (const t of data.transfers) {
      if (!Object.hasOwn(result,t.fromId) || !Object.hasOwn(result,t.toId)) continue; // migrated data always has both endpoints
      result[t.fromId] -= money(t.amount);
      result[t.toId] += money(t.amount);
    }
    return result;
  }
  function referenced(data,id) {
    const w = data.wallets.find(w => w.id === id);
    return !!w && (data.transactions.some(t => t.walletId === id) || data.transfers.some(t => t.fromId === id || t.toId === id) || data.onlineOrders?.some(o => o.walletId === id) || data.debts?.some(d => key(d.wallet) === key(w.name)) || data.targets?.some(t => key(t.wallet) === key(w.name)));
  }
  return { CASH_ID, UNASSIGNED, newId, exact, suggest, migrate, balances, referenced };
});
