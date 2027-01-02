/* Rev16: shared validation, local commit and atomic Sheets request builder. */
(function(root,factory){const api=factory(); if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtaSafety=api;})(globalThis,function(){
'use strict';
const own=(o,k)=>Object.hasOwn(o,k), obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v), fail=m=>{throw new Error(m);};
const forbidden=new Set([...Object.getOwnPropertyNames(Object.prototype),'prototype']);
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;};
const money=v=>(typeof v==='number'||(typeof v==='string'&&/^-?\d+$/.test(v)))&&Number.isSafeInteger(Number(v))&&Number(v)>=0;
function walk(v,depth=0){if(depth>12)fail('Struktur data terlalu dalam');if(typeof v==='string'&&v.length>100000)fail('Teks terlalu panjang');if(typeof v==='number'&&!Number.isFinite(v))fail('Angka tidak valid');if(v&&typeof v==='object'){if(Array.isArray(v)&&v.length>100000)fail('Data terlalu banyak');for(const k of Object.keys(v)){if(forbidden.has(k))fail('Nama properti terlarang');walk(v[k],depth+1);}}}
const arrays=['wallets','transfers','categoriesExpense','archivedExpenseCategories','categoriesIncome','paymentMethods','transactions','pendingDeletes','targets','debts','onlineOrders','debtRows','orderIds'];
function validate(raw,{complete=false}={}){
 if(!obj(raw)||!Array.isArray(raw.transactions))fail('Daftar transaksi tidak ditemukan');walk(raw);
 for(const k of arrays)if((complete||own(raw,k))&&!Array.isArray(raw[k]))fail('Modul '+k+' tidak valid');
 const refs=['categoriesExpense','archivedExpenseCategories','categoriesIncome','paymentMethods','orderIds'];
 for(const k of refs)for(const x of raw[k]||[])if(typeof x!=='string'||!x.trim()||forbidden.has(x))fail('Referensi '+k+' tidak valid');
 const text=(o,keys,k)=>{for(const f of keys)if(own(o,f)&&o[f]!==undefined&&typeof o[f]!=='string')fail(k+': '+f+' tidak valid');};
 const num=(o,keys,k,required=[])=>{for(const f of keys)if((required.includes(f)||own(o,f))&&!money(o[f]))fail(k+': nominal '+f+' tidak valid');};
 const dates=(o,keys,k,required=[])=>{for(const f of keys)if(required.includes(f)||(own(o,f)&&o[f]!==''))if(!date(o[f]))fail(k+': tanggal '+f+' tidak valid');};
 const choice=(o,f,vs,k,required=false)=>{if((required||own(o,f))&&!vs.includes(o[f]))fail(k+': '+f+' tidak valid');};
 const flag=(o,keys,k)=>{for(const f of keys)if(own(o,f)&&typeof o[f]!=='boolean')fail(k+': '+f+' tidak valid');};
 const walletIds=new Set((raw.wallets||[]).map(w=>w?.id).filter(Boolean));
 const ref=(o,f,k)=>{if(!own(o,f)||o[f]===undefined)return;const x=o[f];if(x!==null&&typeof x!=='string')fail(k+': referensi dompet tidak valid');if(raw.walletSchema===1&&x!==null&&x!==''&&!walletIds.has(x))fail(k+': dompet tidak ditemukan');};
 for(const k of ['wallets','transfers','transactions','targets','debts','onlineOrders','pendingDeletes','debtRows']){
  const seen=new Set();for(const o of raw[k]||[]){if(!obj(o))fail(k+': item tidak valid');
   if(k!=='debtRows'&&(k!=='wallets'||own(o,'id'))){if(typeof o.id!=='string'||!o.id.trim()||seen.has(o.id)||forbidden.has(o.id))fail(k+': ID tidak valid/duplikat');seen.add(o.id);}
   switch(k){
    case 'wallets':text(o,['name'],k);if(!o.name?.trim())fail('Nama dompet kosong');num(o,['initial'],k,['initial']);flag(o,['archived','recovered'],k);break;
    case 'transactions':text(o,['category','desc','method','note','legacyWalletId','syncStatus','creditTxId'],k);flag(o,['credit'],k);num(o,['amount'],k,['amount']);dates(o,['date'],k,['date']);choice(o,'type',['Pemasukan','Pengeluaran','Pelunasan Kredit'],k,true);choice(o,'status',['Lunas','Terencana'],k);flag(o,['cek'],k);ref(o,'walletId',k);break;
    case 'transfers':text(o,['from','to','fromId','toId','note'],k);num(o,['amount'],k,['amount']);dates(o,['date'],k,['date']);ref(o,'fromId',k);ref(o,'toId',k);if(o.fromId&&o.fromId===o.toId)fail('Transfer ke dompet sama');break;
    case 'targets':text(o,['name','note','kind','priority','wallet','freq','icon','color'],k);num(o,['goal','saved'],k,['goal']);if(Number(o.goal)<1)fail('Target harus positif');dates(o,['deadline'],k);break;
    case 'debts':text(o,['name','desc','wallet','sync','creditTxId'],k);num(o,['amount','paid'],k,['amount']);if(Number(o.paid||0)>Number(o.amount))fail('Pembayaran melebihi utang');dates(o,['date','dueDate'],k,['date']);choice(o,'jenis',['utang','piutang'],k);flag(o,['lunas','autoTransaction'],k);break;
    case 'onlineOrders':text(o,['platform','item','courier','resi','method','category','note','txId','sync'],k);num(o,['price','shipping','fee','discount','total'],k,['total']);dates(o,['date','eta','receivedDate'],k,['date']);choice(o,'status',['Diterima','Belum Diterima'],k);choice(o,'scheme',['COD','Non-COD'],k);ref(o,'walletId',k);break;
    case 'pendingDeletes':if(!Number.isInteger(o.rowNumber)||o.rowNumber<2)fail('Baris hapus tidak valid');break;
    case 'debtRows':if(!Number.isInteger(o.row)||o.row<2||typeof o.name!=='string')fail('Baris utang tidak valid');break;
   }
  }
 }
 const bucket=b=>{if(!obj(b))fail('Struktur anggaran tidak valid');for(const v of Object.values(b)){if(!obj(v)||!money(v.amount)||(own(v,'note')&&typeof v.note!=='string'))fail('Nominal anggaran tidak valid');}};
 if(complete||own(raw,'budgets'))bucket(raw.budgets);if(complete||own(raw,'monthlyBudgets')){if(!obj(raw.monthlyBudgets))fail('Anggaran bulanan tidak valid');for(const [k,v] of Object.entries(raw.monthlyBudgets)){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(k))fail('Periode anggaran tidak valid');bucket(v);}}
 if(own(raw,'targetIcons')&&(!Array.isArray(raw.targetIcons)||raw.targetIcons.some(x=>typeof x!=='string'||x.length>40||!x.trim())))fail('Daftar ikon tidak valid');
 for(const t of raw.transfers||[]){if(own(t,'allocations')){if(!Array.isArray(t.allocations)||!t.allocations.length||new Set(t.allocations.map(a=>a?.targetId)).size!==t.allocations.length||t.allocations.some(a=>!obj(a)||typeof a.targetId!=='string'||!money(a.amount)||Number(a.amount)<=0||!(raw.targets||[]).some(x=>x.id===a.targetId))||t.allocations.reduce((n,a)=>n+Number(a.amount),0)!==Number(t.amount))fail('Alokasi target tidak valid');}}
 if(own(raw,'spendingLimitRange')&&(!money(raw.spendingLimitRange)||Number(raw.spendingLimitRange)<1))fail('Jangkauan penggaris tidak valid');
 if(own(raw,'spendingLimit')&&!money(raw.spendingLimit))fail('Batas pengeluaran tidak valid');return raw;
}
function commit(storage,key,expected,next){if(storage.getItem(key)!==expected)fail('Data di tab lain berubah. Muat ulang aplikasi sebelum melanjutkan.');storage.setItem(key,next);return next;}
function sheetRequests(meta,tables){const req=[];for(const [name,table] of Object.entries(tables)){const p=meta.find(x=>x.title===name);if(!p)fail('Sheet tidak ditemukan: '+name);const rows=Math.max(1,table.length),cols=table.reduce((m,r)=>Math.max(m,r.length),1),g=p.gridProperties;for(const [dimension,length] of [['ROWS',rows-g.rowCount],['COLUMNS',cols-g.columnCount]])if(length>0)req.push({appendDimension:{sheetId:p.sheetId,dimension,length}});req.push({updateCells:{range:{sheetId:p.sheetId},rows:table.map(r=>({values:Array.from(r,v=>v===null||v===undefined?{}:{userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v)}})})),fields:'userEnteredValue'}});}return req;}
function checkVersion(remote,base){if((remote||'')!==(base||''))fail('Data Drive berbeda. Cadangkan data lokal ke JSON, lalu periksa / ambil data Drive sebelum menyimpan.');}
return {validate,date,commit,sheetRequests,checkVersion};
});
