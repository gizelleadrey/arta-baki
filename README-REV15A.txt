ARTA BAKI — REV 15A
Wallet Engine, Personalization & Clean Start
Baseline: Arta-Baki-Rev14-WebPush.zip
Status: Beta untuk pengujian; belum siap rilis publik.

PERUBAHAN
- Dompet memakai ID internal permanen, tidak bergantung pada nama. Nama dan
  daftar dompet tetap bebas dikelola. Metode bayar dan sumber dana terpisah.
- Dompet awal akun baru hanya Tunai / Cash, Rp0; metode awal Tunai / Cash;
  kategori pemasukan Lainnya dan pengeluaran Makan & Minum, Lainnya.
  Tidak ada transaksi, transfer, anggaran, target, utang atau pesanan bawaan.
- Dashboard dan pengaturan saldo awal mengikuti daftar dompet aktual.
- Nama bank/e-wallet tersedia sebagai saran, tidak ditambahkan otomatis.
- Dompet saldo nol dan tanpa referensi dapat dihapus. Jika memiliki riwayat,
  dompet diarsipkan dan dapat diaktifkan kembali. Dompet bersaldo tidak dapat
  dihapus sebelum saldo diselesaikan. Rename tidak mengubah metode bayar.
- Transaksi baru dan pesanan terkait memiliki pilihan sumber dana; kredit /
  PayLater dapat dicatat tanpa perubahan kas. Transfer memakai dua ID.
- Migrasi transaksi lama: cocokkan nama metode dan dompet secara unik, tanpa
  heuristik nama bank/e-wallet. Kredit/PayLater lama tetap nonkas sesuai
  perilaku versi sebelumnya. Jika tidak cocok, transaksi ditandai Belum
  ditentukan; nominalnya tetap masuk total kas sebagai bucket terpisah.
  Pengguna perlu meninjau hasil, termasuk kecocokan nama, karena Rev14 tidak
  menyimpan sumber dana eksplisit. Saldo per dompet bisa berubah.
- Transfer lama ke dompet yang sudah tidak ada: pulihkan referensi dompet
  dalam arsip dengan saldo awal nol (nilai historis asli tidak diketahui).
  Aktifkan kembali jika ingin merekonsiliasi. Kedua sisi transfer dipertahankan.
- Sebelum overwrite data lokal lama, salin JSON asli ke key per akun
  arta_baki_<sub>_backup_before_rev15a. Jika salinan gagal dibuat, saveState
  gagal. Ini bukan pengganti backup eksternal.
- Data global lama tanpa pemilik tidak lagi dipindahkan otomatis ke akun
  pertama. Key artabaki_data_v1 tetap ada; pemilik dapat memulihkan sendiri
  melalui backup JSON. Template kategori kini memakai key per akun.
- Tambahan pemeriksaan sub token Google sebelum simpan/ambil Drive, dan
  rollback untuk simpan transaksi manual / importData / transfer jika gagal.
- Tolak cicilan melebihi sisa; format tanggal tidak valid tidak lagi
  mengembalikan teks mentah. Penguatan menyeluruh tetap pada tahap berikut.
- Cache service worker diperbarui dan menyertakan wallet-engine.js.

PENGUJIAN
Jalankan `npm test` (Node.js modern, tidak memerlukan npm install untuk test).
16 test domain dan fungsi default/normalize asli lulus. Semua file JS,
file test, dan 3 blok script inline lulus pemeriksaan sintaks Node.
Browser Chromium tidak berhasil membuka alamat lokal (ERR_BLOCKED_BY_ADMINISTRATOR).
Belum ada verifikasi UI interaktif, aksesibilitas, OAuth/Drive nyata, Web Push,
service worker nyata, lintas perangkat, atau penanganan semua kegagalan storage.
Data uji di folder tests adalah data simulasi, bukan data pengguna.

CARA UJI DENGAN AMAN
1. Di Rev14, ekspor Backup Global JSON dari Pengaturan dan simpan di tempat aman.
   Simpan pula salinan proyek/deployment Rev14. Jangan hapus data browser.
2. Ekstrak ZIP ini. Gunakan folder Arta Baki sebagai project root. Buat preview
   deployment terpisah; pastikan origin preview diizinkan untuk OAuth Google.
   Jangan masukkan backup pribadi ke repo/paket. Jangan unggah private key.
3. Uji dengan akun Google pengujian yang belum memiliki backup Drive. Akun baru
   harus memiliki hanya Tunai/Cash Rp0, tanpa riwayat finansial. Jangan mengambil
   atau menyimpan ke Drive akun utama selama pengujian awal.
4. Buat dompet BCA dengan saldo awal Rp1.000.000, DANA Rp200.000. Tambah metode
   QRIS bila belum ada melalui Transaksi > Kelola Kategori & Metode Bayar.
   Buat pengeluaran QRIS Rp100.000 dari BCA, Rp50.000 dari DANA. Saldo harus
   Rp900.000 dan Rp150.000; total Rp1.050.000 (Tunai Rp0).
5. Catat pemasukan, transaksi terencana, kredit nonkas, edit nominal, ganti nama
   dompet, transfer, arsip dompet nol dengan riwayat, aktifkan kembali, coba
   hapus dompet bersaldo, serta ulangi setelah reload. Cek semua laporan.
6. Uji restore backup Rev14 secara lokal menggunakan akun pemilik yang sama
   dan preview terisolasi. Periksa jumlah/nominal transaksi, bucket Belum
   ditentukan, saldo awal, riwayat transfer, dan setiap transaksi kredit.
   Backup global ber-owner hanya dapat dipulihkan pada akun yang sama.
7. Uji dua akun dengan profil browser bersih/berbeda. Akun B tidak boleh
   mewarisi transaksi/dompet akun A. Pengaturan global lain belum sepenuhnya
   dipisahkan pada revisi ini.
8. Uji kembali tampilan mobile, desktop, dark mode, PWA, belanja/COD, target,
   utang/piutang, backup/restore JSON. Laporkan bug dengan langkah reproduksi.

BATASAN / PEKERJAAN BERIKUTNYA
- Bukan rilis final. Pengujian integrasi browser masih menjadi acceptance gate.
- Google Sheets snapshot JSON menyimpan ID baru, tetapi ringkasan spreadsheet
  dan jalur sinkronisasi Sheets legacy belum sepenuhnya selaras; backup Drive
  masih menggunakan mekanisme clear/write dari Rev14. Jangan gunakan sebagai
  satu-satunya cadangan. Hindari menimpa backup utama saat uji preview.
- Debt/receivable lifecycle dan target masih memiliki bagian berbasis nama;
  logika edit/penghapusan catatan sumber, konsistensi report, dan keamanan
  penyimpanan seluruh modul belum diselesaikan. Tidak ada klaim production-ready.
- Konfigurasi Google client ID, email/WA dukungan, kredit kreator dipertahankan
  dari baseline; periksa apakah kontak ini pantas dipublikasikan. VAPID public
  key baseline masih kosong. Private key harus tetap di environment variable.
- Paket tidak menyertakan backup pribadi, browser storage, atau data finansial
  akun asli. Data pribadi di perangkat/Drive tidak dihapus oleh revisi ini.
- Tidak ada deployment produksi yang dilakukan.
