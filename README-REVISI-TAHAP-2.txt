ARTA BAKI — PAKET UPDATE TAHAP 2
Versi aplikasi: 1.0.0 (Beta)

PERUBAHAN UTAMA
- Login dirapikan, menggunakan ikon resmi, dan tautan Kebijakan Privasi.
- Seleksi teks UI dinonaktifkan secara global dengan pengecualian input, nominal, dan catatan.
- Ditambahkan privasi.html dan syarat.html dengan identitas visual Arta Baki.
- Login Google tetap dapat masuk ketika scope drive.file tidak diberikan; data lokal tetap dapat dipakai dan tersedia tombol Berikan Izin Drive.
- Pengelolaan dompet dinamis: tambah, quick-add, ubah nama, hapus, dan sinkron nama dompet ke metode bayar.
- Struktur Utang & Piutang ditambah jenis, tanggal jatuh tempo, dompet, dan opsi catat transaksi; data lama otomatis dimigrasikan sebagai piutang.
- Ekspor CSV Utang & Piutang mencakup Jenis dan Jatuh Tempo.
- Kategori/metode tidak lagi dikunci; penghapusan massal menampilkan jumlah catatan yang memakai item dan menjaga riwayat lama.
- Template kategori menyimpan preset aktif dan saran kategori utang ditambahkan.
- Sinkronisasi Google Sheets menyiapkan tab Ringkasan, Transaksi, Utang & Piutang, Belanja, Data, serta format dasar melalui spreadsheets.batchUpdate.
- Ditambahkan tombol Rapikan Format Sheet.
- Ditambahkan panel notifikasi, izin notifikasi lokal, tes notifikasi, dan pemeriksaan pengingat saat aplikasi aktif.
- Ditambahkan halaman Tentang Arta Baki, Bantuan & FAQ, Masukan, Bagikan, Kreator, Catatan Perubahan, dan Cek Pembaruan.
- Logo, format tanggal, label drawer, cache Service Worker, favicon, manifest, dan ikon notifikasi diselaraskan.

CATATAN PENTING / BATASAN PENGUJIAN
- Paket ini dibuat dari ZIP yang diunggah; perubahan belum didorong langsung ke repository Git atau deployment Vercel.
- Pemeriksaan yang dilakukan adalah pemeriksaan sintaks JavaScript, JSON, dan keberadaan aset statis. OAuth Google dan Google Sheets API belum dapat diuji end-to-end karena memerlukan akun dan persetujuan pengguna.
- Notifikasi lokal hanya diperiksa ketika aplikasi dibuka/kembali aktif. Notifikasi terjadwal saat aplikasi tertutup total tetap memerlukan layanan push server.
- Tampilan kartu ringkasan spreadsheet dan format dasar diterapkan, tetapi seluruh variasi conditional formatting/kolom belum diverifikasi di Google Sheets live.
- Fitur transaksi otomatis pada pencatatan pinjaman dan cicilan sudah dibuat pada alur utama; perubahan/edit catatan lama tidak membuat transaksi koreksi otomatis agar tidak menggandakan riwayat.
- Opsi toggle terpisah “Tampilkan sebagai kantong saldo” untuk metode non-dompet seperti QRIS belum dibuat.
- Uji visual final tetap perlu dilakukan di Android, iOS, mode Terang/Gelap/Sistem, dan layar desktop.


PATCH PRIORITAS 1 — PERBAIKAN BERDASARKAN SCREENSHOT
- Login memakai tagline resmi "Catat artamu, jaga bakimu.", menghapus dua chip benefit, dan memakai tombol Masuk dengan Google bergaya outlined yang mengikuti warna tema.
- Popup saldo awal memakai grid responsif untuk mencegah kolom nominal, Nama, dan Hapus bertumpuk pada layar HP.
- Judul subbagian Pengaturan dan tombol distandarkan ukuran/tinggi/spacing-nya.
- Kartu Profil dan Sinkronisasi Google Drive dipindahkan ke bagian paling atas Pengaturan.
- Pilihan jenis pinjaman diubah menjadi "Utang — Perlu dibayar" dan "Piutang — Akan diterima".
- Subteks "Saldo awal ..." di kartu Saldo Dompet dihapus agar nominal tidak berulang.
- Label navigasi "Atur" diganti menjadi "Pengaturan".


PATCH GABUNGAN PRIORITAS 1 + PRIORITAS 2
- Perbaikan screenshot: Tentang Arta Baki dipindahkan ke bagian paling bawah Pengaturan.
- Tambah pintasan Tentang Arta Baki di drawer navigasi.
- Redesain panel Tentang Arta Baki: hero ringkas, badge, tombol aksi, kartu kreator, daftar informasi terpadu, dan footer yang selaras tema.
- Seragamkan label navigasi Anggaran & Target, Utang & Piutang, Belanja Online, dan Pengaturan.
- Perbaiki navigasi drawer agar menampilkan Utang & Piutang.
- Format spreadsheet menambahkan format tanggal dan Rupiah pada kolom Utang & Piutang.
- Cache Service Worker dinaikkan agar aset gabungan diperbarui di perangkat.
Catatan: pengujian langsung OAuth/Google Sheets membutuhkan akun Google dan deployment preview; pemeriksaan lokal tidak mengklaim koneksi layanan eksternal berhasil.


REVISI 01 — PENYEMPURNAAN LOGIN (P1)
- Layout login diperhalus untuk viewport mobile/desktop, termasuk svh/dvh dan safe-area.
- Jarak logo, nama aplikasi, tagline, tombol Google, dan informasi privasi dibuat lebih seimbang.
- Logo Google menggunakan SVG multiwarna inline; mekanisme autentikasi tidak diubah.
- Tombol login mendapat hover, active, focus-visible, dan indikator loading.
- Status login dibuat tersembunyi pada pemuatan awal dan baru muncul setelah percobaan login/error.
- Pesan popup_closed tetap dipetakan sebagai pembatalan hanya setelah proses login dimulai.
- CSS responsif untuk layar pendek dan preferensi reduced-motion.
- Floating bubble hijau tidak ditemukan pada markup/script/style source paket ini; kemungkinan elemen dari browser/extension/toolbar eksternal, sehingga tidak diubah.


REVISI 02 — PANEL NOTIFIKASI INTERNAL
- Notifikasi jatuh tempo kini menampilkan nama pihak, jenis Utang/Piutang, nominal sisa, dan tanggal jatuh tempo dari data aktual.
- Setiap notifikasi jatuh tempo membawa targetType dan ID catatan; ketukan membuka detail catatan yang tepat, bukan hanya halaman umum.
- Detail menampilkan nama pihak, nominal, dibayar/diterima, sisa, tanggal pinjam, jatuh tempo, dan status.
- Notifikasi dari catatan berbeda memiliki ID terpisah berdasarkan ID catatan dan tanggal; daftar diurutkan konsisten.
- Status dibaca disimpan sebelum navigasi setelah target divalidasi; Tandai semua dibaca memberi feedback.
- Push lokal jatuh tempo membawa data target; Service Worker meneruskan target ke tab aktif atau membuka deep link ketika aplikasi belum terbuka.
- Panel dibuat lebih rapi, scrollable, dan indikator belum dibaca memakai aksen marun.


REVISI 03 — KATEGORI ANGGARAN FLEKSIBEL & BACKUP GLOBAL
Tanggal paket: 1 Januari 2027

Audit struktur data:
- Data utama disimpan pada localStorage dengan key per akun: arta_baki_<Google-sub>_data.
- State utama memuat transaksi, dompet, transfer, kategori pemasukan/pengeluaran, metode bayar, anggaran bulanan/legacy, target, utang/piutang, cicilan/riwayat, pesanan online, pending delete dan metadata sinkronisasi.
- Preferensi terpisah yang relevan: tema, sembunyikan nominal, pengingat, status notifikasi dibaca, nama panggilan, avatar, status onboarding, template kategori, dan timestamp sinkronisasi.
- Token OAuth, token Drive, dan secret autentikasi sengaja tidak dimasukkan ke backup.

Perubahan:
- Akun baru dimulai tanpa kategori anggaran pengeluaran; pilihan template onboarding bersifat opsional dan default-nya kosong.
- Akun lama mempertahankan kategori yang sudah tersimpan. Bila field kategori lama tidak tersedia, nama kategori direkonstruksi dari transaksi dan key anggaran yang ada.
- Tambah, edit, dan arsip kategori anggaran tersedia di halaman Anggaran.
- Rename kategori ikut memperbarui label transaksi pengeluaran, pesanan yang memakai kategori tersebut, serta key anggaran lama/bulanan.
- Arsip kategori menghapusnya hanya dari pilihan aktif; transaksi dan riwayat anggaran lama tetap disimpan.
- Target kosong menampilkan empty state; penghapusan target meminta konfirmasi.
- Backup JSON menggunakan envelope global schemaVersion 2, daftar cakupan modul, ownerSub, waktu backup, state, dan preferensi terpilih.
- Restore memvalidasi JSON, versi, cakupan modul, akun pemilik, struktur array/objek, nominal, dan duplikasi ID. Sebelum restore, sistem mengunduh snapshot data aktif.
- Jika penyimpanan lokal gagal saat restore, state aktif dipertahankan dan restore dilaporkan gagal.
- Cache Service Worker dinaikkan untuk memuat revisi 03.

Modul backup:
transactions, wallets, transfers, categoriesExpense, archivedExpenseCategories, categoriesIncome, paymentMethods, budgets, monthlyBudgets, targets, debts, debtRows, onlineOrders, orderIds, pendingDeletes, lastSyncedAt, lastSyncAction, serta preferensi relevan.

Batas pengujian:
- Pemeriksaan sintaks seluruh JavaScript eksternal dan inline berhasil.
- Belum dilakukan uji runtime browser multi-akun, restore file besar, kuota localStorage, Google Sheets, maupun login ulang menggunakan akun lama/baru.
- Belum ada backup otomatis berkala ke server/cloud. Backup global manual tersedia; snapshot otomatis dilakukan sebelum proses restore. Tidak ada server backup baru yang ditambahkan.
- Migrasi akun lama tidak dijalankan secara massal. Perubahan normalisasi bersifat non-destruktif dan kategori lama dipertahankan/direkonstruksi dari data lokal.
