ARTA BAKI — REV. 16 DATA SAFETY & SECURITY (BETA)
Baseline: Rev. 15A Full Configured. Konfigurasi config.js dipertahankan.

PERUBAHAN
- Kelola Kategori: satu indikator buka/tutup, tanpa template (termasuk onboarding), tanpa saran cepat kategori/metode bayar. Tambah, rename, hapus tetap tersedia. Saran dompet tetap tersedia.
- Penyimpanan: snapshot state terakhir yang berhasil disimpan; rollback pada kegagalan localStorage, blokir perubahan akun/tab lain yang terdeteksi; panggilan saveState dijaga agar tidak menampilkan sukses palsu. Pemeriksaan lintas tab bukan transaksi atomik antar-tab.
- Backup JSON: validasi bersama untuk impor dan Drive; menolak tanggal invalid, nominal tidak aman, duplikasi ID, struktur modul rusak, referensi dompet hilang pada skema baru, nama properti berbahaya. Backup lama tanpa metadata pemilik tetap didukung dengan peringatan. Restore tidak memulihkan preferensi perangkat atau metadata sinkron lokal dari file. Snapshot sebelum restore disimpan di key lokal per akun; JSON restore juga mengunduh cadangan. Jika kuota lokal tidak cukup, restore ditolak. Ekspor backup manual sebelum menguji.
- Google Drive: snapshot JSON global beridentitas akun di Drive setiap simpan, lalu satu Sheets batchUpdate untuk menghapus nilai lama dan menulis nilai baru secara atomik. Tidak ada batchClear terpisah. Teks pengguna ditulis sebagai string literal, bukan formula. Ringkasan adalah nilai saat backup, bukan rumus dinamis. Format spreadsheet dijalankan terpisah; kegagalan format tidak menghapus backup. Stamp/hash diperiksa sebelum dan sesudah penulisan; perubahan lokal saat dialog juga diperiksa. Snapshot tetap tersedia bila spreadsheet gagal diperbarui. Snapshot memakai kuota Drive; hapus manual setelah memastikan cadangan lain valid. Snapshot tidak dienkripsi oleh aplikasi.
- Konflik Drive: jika versi berbeda, ekspor JSON data lokal sebelum mengambil data Drive. Tidak ada merge otomatis. Google Sheets tidak menyediakan compare-and-swap untuk batch ini; dua perangkat bisa lolos pemeriksaan bersamaan. Snapshot tiap penyimpanan melindungi kandidat data, bukan menghilangkan race condition.
- Stored XSS: validasi tanggal kalender, nama properti berbahaya, pembatasan token warna, CSP hash untuk script inline dan pembatasan asal script. CSS inline masih diperlukan. Tidak diklaim bebas XSS tanpa audit browser/penetration test. Jika index.html atau inline script halaman lain diedit, perbarui hash CSP di vercel.json.
- Web Push: validasi URL provider dan kunci P-256/auth, perubahan zona atomik Redis Lua, verifikasi kecocokan kunci langganan saat update/hapus, rate limit per IP dan endpoint, status server lebih jujur. Bukan autentikasi akun untuk pendaftaran baru; pengiriman masih pengingat umum. IP header bergantung pada Vercel; bukan proteksi anti-DDoS lengkap. Cron menggunakan penanda harian per zona (duplikasi dicegah dengan tradeoff: kegagalan sebagian tidak dicoba ulang otomatis hari itu), batch lebih kecil, timeout, penghapusan langganan invalid hanya jika masih sama. Belum ada antrean tahan gagal/skalabilitas besar.
- Preferensi reminder/read IDs per akun. Tema/privasi nominal tetap preferensi perangkat seperti sebelumnya. Notifikasi global lama tidak otomatis dimigrasikan. Kebijakan privasi/ketentuan diperbarui untuk menjelaskan snapshot dan rate limit. Service worker cache diperbarui.

DEPLOYMENT
1. Ekspor Backup Global JSON Rev15A; jangan upload data pengguna ke GitHub.
2. Ekstrak ZIP; upload isi folder Arta Baki ke root branch preview Rev16. Pertahankan konfigurasi private di Vercel. config.js identik baseline; jika ada perubahan pribadi di GitHub, pertahankan perubahan itu.
3. Tidak perlu membuat ulang VAPID, Redis, atau Google Client ID. Cek Google OAuth allowed origins preview, izin Drive, environment variables di preview, dan pastikan Cron tidak menimbulkan pengiriman ganda pada produksi. Redis dan Sheets API belum diuji live.
4. Uji dengan akun Google uji yang berbeda dari akun pribadi. Backup lokal dan Drive lama jangan ditimpa saat uji. Vercel production baru setelah lulus.
5. Dokumentasi/tests boleh masuk repository, bukan data pribadi. Jalankan npm test untuk regresi.

UJI MANUAL WAJIB
- Mobile/desktop: buka Kelola Kategori; pastikan tidak ada gear/template/saran. Tambah/edit/hapus kategori/metode. Onboarding tanpa template. Login/logout dua akun, data akun baru kosong.
- Simulasikan penyimpanan gagal, tambah/edit/hapus transaksi, transfer, target, utang, pesanan; pastikan pesan gagal dan saldo lama utuh. Dua tab: ubah tab A lalu coba simpan tab B, harus ditolak.
- Impor JSON valid, file rusak, tanggal palsu, nominal negatif/duplikat, backup akun lain; data aktif tidak ditimpa saat gagal. Uji backup Rev14/15A milik sendiri secara terpisah. File lama yang ditolak perlu diperiksa, jangan mengedit secara sembarang.
- Drive: simpan data uji, cek spreadsheet dan snapshot JSON. Putus jaringan sebelum write, cadangan lama harus tetap. Perangkat B: ubah Drive, perangkat A coba simpan harus ditolak; ekspor lokal sebelum mengambil data. Uji snapshot melalui restore JSON pada akun yang sama. Spreadsheet bukan database multiuser real-time.
- Web Push: izin notifikasi, aktif/matikan, refresh, uji zona dan pengiriman Cron; periksa error/limit di Vercel. Jangan publikasikan secret. Uji CSP pada login Google dan halaman privasi; jangan melemahkan tanpa evaluasi.
- PWA: cek update cache, restart offline, pastikan safety.js tersedia.

HASIL DAN BATASAN
30 unit test lulus (16 wallet + 14 safety). Pemeriksaan sintaks JS dan JSON serta integritas ZIP dilakukan. Chromium mock tidak dapat navigasi: ERR_BLOCKED_BY_ADMINISTRATOR; tidak ada hasil UI runtime, OAuth, Drive, Redis, push, CSP runtime, PWA atau load testing nyata. Bukan rilis production-ready.
Tahap 1 belum seluruhnya selesai: relasi utang/transaksi, rekonsiliasi serta seluruh regresi transaksi/transfer masih perlu diperiksa. Tahap 3-5 belum dikerjakan. Tidak ada deployment otomatis.
