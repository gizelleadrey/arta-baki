(() => {
  const btn = document.getElementById('btn-webpush-setup');
  const note = btn && btn.parentElement.querySelector('p');
  const key = (window.ARTA_BAKI_CONFIG || {}).VAPID_PUBLIC_KEY;
  if (!btn || !key) return;
  const say = t => { if (note) note.textContent = t; };
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return say('Perangkat ini belum mendukung Web Push. Di iPhone, pasang dulu Arta Baki ke layar utama.');
  const bytes = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const save = async (method, sub) => {
    const r = await fetch('/api/push-subscribe', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub, offset: -new Date().getTimezoneOffset() }) });
    if (!r.ok) throw new Error();
  };
  const show = on => {
    btn.textContent = on ? 'Matikan pengingat harian' : 'Aktifkan pengingat harian';
    say(on ? 'Aktif. Pengingat dikirim sekitar pukul 08.00 waktu setempat.' : 'Terima pengingat sekitar pukul 08.00 walau aplikasi tertutup.');
  };
  navigator.serviceWorker.ready.then(async reg => {
    let sub = await reg.pushManager.getSubscription();
    show(!!sub);
    btn.disabled = false;
    btn.removeAttribute('aria-disabled');
    if (sub) { btn.disabled=true; try { await save('POST', sub); show(true); } catch(e) { say('Langganan perangkat ada, tetapi pendaftaran server belum terkonfirmasi. Matikan dan aktifkan kembali.'); } finally { btn.disabled=false; } }
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        sub = await reg.pushManager.getSubscription();
        if (sub) { await save('DELETE', sub); await sub.unsubscribe(); show(false); }
        else if (await Notification.requestPermission() !== 'granted') say('Izin notifikasi belum diberikan. Aktifkan lewat pengaturan browser.');
        else {
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
          try { await save('POST', sub); } catch (e) { await sub.unsubscribe(); throw e; }
          show(true);
        }
      } catch (e) { say('Gagal memproses. Periksa internet lalu coba lagi.'); }
      btn.disabled = false;
    });
  });
})();
