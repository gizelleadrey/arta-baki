/* Rev17: pure transaction filtering, sorting, full summary and bounded page. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtaTransactions=api;})(globalThis,function(){
  'use strict';
  const PAGE_SIZE=60;
  function matchesPeriod(t,year,month){return !!(t.date&&t.date.length>=7&&(year==='all'||t.date.slice(0,4)===year)&&(month==='all'||t.date.slice(5,7)===month));}
  const compareName=(a,b)=>a.desc.localeCompare(b.desc,'id',{sensitivity:'base'});
  function query(transactions,{q='',year='all',month='all',type='all',status='all',quick='all',sort='date-desc'}={},walletName=()=>'',page=0){
    let income=0,expense=0;const filtered=[];
    for(const t of transactions){
      if(!matchesPeriod(t,year,month)||(quick==='cod'&&t.status!=='Terencana')||(['Pengeluaran','Pemasukan','Transfer','Pelunasan Kredit'].includes(quick)&&t.type!==quick)||(type!=='all'&&t.type!==type)||(status!=='all'&&t.status!==status))continue;
      if(q&&!`${t.desc} ${t.category} ${t.method} ${walletName(t.walletId)} ${t.note}`.toLowerCase().includes(q.toLowerCase()))continue;
      filtered.push(t);
      if(t.status==='Lunas'){if(t.type==='Pemasukan')income+=t.amount;else if(t.type==='Pengeluaran')expense+=t.amount;}
    }
    filtered.sort((a,b)=>{switch(sort){case 'date-asc':return a.date.localeCompare(b.date)||compareName(a,b);case 'alpha-asc':return compareName(a,b)||b.date.localeCompare(a.date);case 'alpha-desc':return compareName(b,a)||b.date.localeCompare(a.date);case 'amount-desc':return b.amount-a.amount||b.date.localeCompare(a.date);case 'amount-asc':return a.amount-b.amount||b.date.localeCompare(a.date);default:return b.date.localeCompare(a.date)||compareName(a,b);}});
    const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));page=Math.max(0,Math.min(pages-1,Number.isInteger(page)?page:0));
    return {items:filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE),page,pages,count:filtered.length,income,expense};
  }
  return {matchesPeriod,query,PAGE_SIZE};
});
