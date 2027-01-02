ARTA BAKI — Rev. 18A (Tahap 4: penyempurnaan UI/UX + integritas arus dana)
Baseline: Rev. 18 Premium UI/UX, config.js dipertahankan byte-for-byte.

PERUBAHAN
1. Kelola dompet: input nominal satu baris penuh, quick actions terpisah, Nama/Hapus sejajar.
2. Batas belanja: nominal presisi tanpa batas bisnis Rp5 juta; penggaris menyesuaikan angka atau jangkauan kustom. Batas 0 = nonaktif. Jangkauan disimpan. Input nominal umum masih memiliki batas teknis 13 digit rupiah seperti sebelumnya.
3. Kontrol duplikat di kartu Utang & Piutang Beranda dihapus.
4. Transfer: satu sumber data state.transfers; riwayat Transaksi, filter Transfer, CSV dan tabel Google Sheets menampilkan proyeksi tanpa menduplikasi pengaruh saldo. Saldo asal turun, tujuan naik, total kas tetap. Validasi saldo cukup, dompet berbeda, nominal positif. Batalkan melalui Transaksi; saldo tujuan harus masih cukup.
5. Warna target mengikuti prioritas: tinggi merah, sedang emas, rendah hijau; target selesai hijau.
6. Ikon bawaan target: 🎯 💰 ⭐; ikon kustom ditambahkan di popup (emoji keyboard). Ikon lama pada target yang ada tetap dipertahankan.
7. Bagi Dua Kantong: kosong awal, penjelasan mode berbeda, tampilan porsi, pilih asal dan tujuan. Mode dompet: hanya porsi kedua dipindah. Mode target: pilih satu dompet sumber dan satu dompet penyimpanan yang berbeda; total dana dipindahkan dan dialokasikan ke kedua target. + Tabung satu target memakai mekanisme yang sama. Progres adalah catatan alokasi, bukan dana yang dikunci bank atau escrow. Batal transfer mengembalikan progres terkait jika saldo tujuan dan progres masih cukup. Tidak menciptakan transfer fiktif untuk progres lama. Riwayat tidak ditampilkan bercampur di popup, melainkan Transaksi. Target dengan alokasi tidak bisa dihapus sebelum alokasi dibatalkan.
8. Tambah metode bayar, kategori, dompet, atau ikon dari popup yang relevan. Referensi langsung tersimpan pada akun, walaupun formulir utama kemudian dibatalkan. Nama kustom tetap dapat dikelola di pengaturan.
9. Tentang: hero terpusat, versi ringkas, kartu tindakan rapi, informasi penyimpanan diperjelas. Fitur bantuan, masukan, bagikan, profil kreator, kontak, changelog, update, privasi dan syarat dipertahankan.
10. Kredit / PayLater: pilih metode kredit yang sesuai dan sumber dana Kredit / PayLater; pembelian selesai menjadi pengeluaran dan utang terkait, tidak mengurangi kas. Catat Bayar pada Utang memilih dompet, mengurangi kas dan sisa utang, tidak dihitung sebagai pengeluaran kedua. Jatuh tempo diatur dengan Edit utang terkait. Pelunasan dapat dibatalkan dari Transaksi. Pembelian dengan pembayaran terkait tidak boleh dihapus sebelum pembayaran dibatalkan. Pesanan kredit baru wajib tertaut ke Transaksi, termasuk bila checkbox pencatatan tidak dicentang. Pembelian terencana belum membuat tagihan aktif hingga diselesaikan. Kredit lama yang belum tertaut perlu diperiksa manual; edit transaksi lama akan meminta konfirmasi agar tidak menggandakan utang manual. Data yang memang tidak pernah dicatat tidak dapat direkonstruksi otomatis.

UPDATE
- Backup Global JSON versi lama secara pribadi, jangan unggah backup ke GitHub.
- Upload seluruh isi folder Arta Baki ke branch preview GitHub; jangan menimpa perubahan config.js yang Anda buat setelah Rev.18. Config dalam paket sama dengan Rev.18. Environment Variables Vercel tidak berubah.
- Periksa versi di Tentang > Catatan Perubahan; cache PWA sudah diperbarui. Jangan menghapus data browser untuk menyegarkan cache tanpa backup valid.
- Uji akun baru, data lama, transfer, alokasi target, kredit, pelunasan, pembatalan, CSV, ekspor/impor, dan Drive pada data uji. Pembelian kredit termasuk pengeluaran di aplikasi; Ringkasan Sheets membedakan pengeluaran dan arus kas. Transaksi Transfer bukan pemasukan/pengeluaran. JSON adalah sumber backup penuh.

BATASAN
- Uji menggunakan Node dan DOM Chromium terisolasi, data sintetis. Integrasi Google OAuth/Drive/Sheets, VAPID, Web Push dan perangkat nyata belum diuji. Tidak ada deployment dilakukan.
- Kredit manual lama dan utang/piutang non-kredit biasa masih memerlukan pekerjaan Tahap 1 lanjutan. Biaya/bunga dan jadwal cicilan kredit kompleks belum diotomatisasi. Penggunaan uang di dompet tujuan setelah dialokasikan tidak otomatis mengurangi progres target.
- IndexedDB, penyempurnaan konflik lintas perangkat, dan audit produksi menyeluruh masih tertunda.
