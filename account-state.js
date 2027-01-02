/* Rev17: pure account/Drive status policy, shared with automated tests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtaAccount=api;})(globalThis,function(){
  'use strict';
  function hasDrive(token,sub,now=Date.now()) { return !!(sub&&token&&token.sub===sub&&token.drive===true&&typeof token.t==='string'&&token.t&&Number.isFinite(token.exp)&&token.exp>now); }
  function backupMatches(current,last,stamp) { return !!(current&&last&&current===last&&stamp&&Number.isFinite(Date.parse(stamp))); }
  function driveState({online=true,phase='',error='',verified=false,valid=false,hadPermission=false,hasFile=false}={}) {
    if(phase) return {kind:'busy',label:phase,detail:'Proses Google Drive sedang berlangsung. Jangan tutup aplikasi.'};
    if(!online) return {kind:'offline',label:'Offline',detail:'Data lokal tetap tersedia. Sambungkan internet untuk menggunakan Drive.'};
    if(error) return {kind:'error',label:'Perlu perhatian',detail:error};
    if(valid&&verified) return {kind:'connected',label:'✓ Terhubung',detail:hasFile?'Akses Drive terverifikasi.':'Izin aktif. Belum ada spreadsheet cadangan.'};
    if(valid) return {kind:'pending',label:'Perlu verifikasi',detail:'Ketuk untuk memeriksa akses Google Drive.'};
    if(hadPermission) return {kind:'pending',label:'Sambungkan ulang',detail:'Sesi Google Drive belum aktif. Ketuk untuk menyambungkan kembali.'};
    return {kind:'off',label:'Belum terhubung',detail:'Masuk dengan Google tidak otomatis memberi izin Drive. Ketuk untuk menghubungkan.'};
  }
  return {hasDrive,backupMatches,driveState};
});
