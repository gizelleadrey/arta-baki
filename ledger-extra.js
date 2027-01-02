/* Rev18A: internal transfers and linked credit liabilities. No duplicate cash postings. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtaLedger=api;})(globalThis,function(){
'use strict';
const creditMethod=s=>/pay\s*later|kartu\s*kredit|\bkredit\b|credit\s*card/i.test(s||'');
const positive=n=>Number.isSafeInteger(n)&&n>0;
const fail=s=>{throw Error(s);};
function rows(data){const names=new Map(data.wallets.map(w=>[w.id,w.name]));return [...data.transactions,...data.transfers.map(t=>({id:t.id,date:t.date,type:'Transfer',category:t.allocations?.length?'Alokasi target':'Antar dompet',desc:`${names.get(t.fromId)||t.from} → ${names.get(t.toId)||t.to}`,method:'Transfer internal',walletId:t.fromId,note:t.note||'',amount:t.amount,status:'Lunas',cek:true,transfer:true}))];}
function transfer(data,{id,date,fromId,toId,amount,note='',allocations},balances){
 if(!positive(amount)||fromId===toId||![fromId,toId].every(id=>data.wallets.some(w=>w.id===id&&!w.archived)))fail('Pilih dua dompet aktif berbeda dan nominal valid');
 if((balances[fromId]||0)<amount)fail('Saldo dompet asal tidak mencukupi');
 if(allocations){if(!allocations.length||new Set(allocations.map(a=>a.targetId)).size!==allocations.length||allocations.some(a=>!positive(a.amount)||!data.targets.some(t=>t.id===a.targetId&&Number.isSafeInteger(t.saved+a.amount)))||allocations.reduce((s,a)=>s+a.amount,0)!==amount)fail('Alokasi target tidak valid');}
 const from=data.wallets.find(w=>w.id===fromId).name,to=data.wallets.find(w=>w.id===toId).name;
 const t={id,date,fromId,toId,from,to,amount,note};if(allocations){t.allocations=allocations.map(a=>({...a}));for(const a of allocations)data.targets.find(t=>t.id===a.targetId).saved+=a.amount;}
 data.transfers.push(t);return t;
}
function cancelTransfer(data,id,balances){const t=data.transfers.find(t=>t.id===id);if(!t)fail('Transfer tidak ditemukan');if((balances[t.toId]||0)<t.amount)fail('Saldo tujuan tidak cukup untuk membatalkan transfer');for(const a of t.allocations||[]){const target=data.targets.find(x=>x.id===a.targetId);if(!target||target.saved<a.amount)fail('Progres target tidak cukup untuk membatalkan alokasi');}for(const a of t.allocations||[])data.targets.find(x=>x.id===a.targetId).saved-=a.amount;data.transfers=data.transfers.filter(x=>x.id!==id);}
function reconcileCredit(data){
 const purchases=data.transactions.filter(t=>t.credit===true&&t.type==='Pengeluaran'&&t.walletId===null&&t.status==='Lunas');
 const active=new Set(purchases.map(t=>t.id));
 const links=new Set();for(const d of data.debts){if(d.creditTxId){if(links.has(d.creditTxId))fail('Utang kredit tertaut ganda');links.add(d.creditTxId);}}
 const payments=data.transactions.filter(t=>t.type==='Pelunasan Kredit');
 for(const p of payments){if(!active.has(p.creditTxId)||!positive(p.amount)||p.status!=='Lunas'||!data.wallets.some(w=>w.id===p.walletId))fail('Pelunasan kredit tidak memiliki transaksi atau dompet yang valid');}
 data.debts=data.debts.filter(d=>!d.creditTxId||active.has(d.creditTxId));
 for(const t of purchases){if(!positive(t.amount))fail('Nominal kredit tidak valid');const paid=payments.filter(p=>p.creditTxId===t.id).reduce((s,p)=>s+p.amount,0);if(paid>t.amount)fail('Nominal kredit tidak boleh kurang dari pembayaran yang sudah tercatat');let d=data.debts.find(d=>d.creditTxId===t.id);if(!d){d={id:'credit-'+t.id,creditTxId:t.id,dueDate:'',wallet:'',autoTransaction:true};data.debts.push(d);}Object.assign(d,{name:t.method||'Kredit / PayLater',desc:t.desc,jenis:'utang',date:t.date,amount:t.amount,paid,lunas:paid===t.amount});}
 return data;
}
function payCredit(data,{id,debtId,date,walletId,amount},balances){const d=data.debts.find(d=>d.id===debtId&&d.creditTxId);if(!d||!positive(amount)||amount>d.amount-d.paid)fail('Nominal melebihi sisa tagihan atau tidak valid');if(!data.wallets.some(w=>w.id===walletId&&!w.archived)||(balances[walletId]||0)<amount)fail('Pilih dompet aktif dengan saldo mencukupi');data.transactions.push({id,date,type:'Pelunasan Kredit',category:'Pelunasan kredit',desc:'Bayar '+d.name,method:d.name,walletId,creditTxId:d.creditTxId,note:d.desc,amount,status:'Lunas',cek:true,syncStatus:'new'});reconcileCredit(data);}
return {rows,transfer,cancelTransfer,reconcileCredit,payCredit,creditMethod};
});
