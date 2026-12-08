# PRD MVP — Aplikasi POS SaaS Multi-Vertikal

Dec 2, 2026 · @Ramanda Dio · Status: Draft v0.1

## Ringkasan

MVP ini adalah aplikasi kasir (POS) berbasis cloud dengan model langganan untuk UMKM di bidang F&B, retail, dan jasa. Fokusnya: merchant bisa mendaftar sendiri, menyiapkan produk, berjualan, mengelola stok dasar, dan melihat laporan penjualan dari mana saja.

**Masalah yang diselesaikan:**

- Banyak UMKM masih mencatat penjualan manual atau memakai kasir yang tidak terhubung ke stok dan laporan.
- Owner sulit memantau outlet dan kecurangan kasir tanpa hadir di lokasi.
- Solusi yang ada sering terlalu mahal atau terlalu spesifik untuk satu jenis usaha.

**Posisi produk:** satu aplikasi untuk tiga vertikal, dengan fitur yang aktif sesuai jenis usaha yang dipilih saat onboarding. Kompetitor rujukan: Majoo, Moka, Pawoon, ESB, Qasir.

Nama produk masih placeholder: **\[Nama Produk\]**.

## Tujuan dan metrik sukses

MVP dianggap berhasil jika merchant bisa berjualan sehari penuh tanpa kendala dan mau lanjut berlangganan setelah masa trial.

**Tujuan:**

1. Merchant bisa mendaftar sampai transaksi pertama tanpa bantuan tim (self-onboarding).
2. Kasir bisa menyelesaikan transaksi dengan cepat, termasuk saat internet putus.
3. Owner bisa melihat penjualan, stok, dan selisih kas dari HP-nya.
4. Membuktikan merchant mau membayar langganan.

**Non-tujuan (bukan fokus MVP):** akuntansi lengkap, payroll, integrasi ojol, toko online, dan aplikasi pelanggan.

| Metrik | Target awal | Catatan |
| --- | --- | --- |
| Waktu daftar sampai transaksi pertama | < 30 menit | Diukur dari log aktivitas |
| Waktu satu transaksi sederhana | < 20 detik | 3 item, bayar tunai |
| Transaksi offline yang gagal sinkron | 0% | Setelah koneksi kembali |
| Konversi trial ke berbayar | Ditentukan tim bisnis | Pertanyaan terbuka |
| Merchant aktif mingguan | Ditentukan tim bisnis | Minimal 1 transaksi per minggu |

Angka target di atas adalah usulan awal dan perlu divalidasi tim.

## Pengguna dan peran

Ada empat peran. Tiga di sisi merchant dengan hak akses berbeda, dan satu admin internal.

| Peran | Siapa | Kebutuhan utama | Perangkat |
| --- | --- | --- | --- |
| Owner | Pemilik usaha, 1 sampai 5 outlet | Pantau penjualan, stok, dan kas dari jauh; atur produk dan harga | HP, web |
| Manajer outlet | Supervisor di satu outlet | Kelola stok, setujui void/refund, cek tutup shift | Tablet, web |
| Kasir | Staf garis depan | Input transaksi cepat dan mudah, minim salah | Tablet Android, HP |
| Admin platform | Tim internal kita | Kelola merchant, langganan, dan bantuan teknis | Web (back-office) |

Akses dibatasi per peran dan per outlet. Owner bisa membuat peran khusus di fase berikutnya; di MVP cukup tiga peran bawaan.

## Scope MVP

MVP mencakup tujuh modul inti yang dipakai semua vertikal, ditambah sedikit fitur khusus per vertikal yang aktif sesuai jenis usaha.

| Area | Masuk MVP | Fase berikutnya |
| --- | --- | --- |
| Onboarding & langganan | Daftar, pilih jenis usaha, trial, bayar langganan | Referral, reseller |
| Master data | Produk, kategori, varian, modifier, harga per outlet, pajak & service charge | Harga bertingkat/grosir, bundling |
| Transaksi kasir | Order, diskon manual & promo sederhana, tunai, QRIS, EDC (input manual), split payment, struk cetak & digital, void/refund | Split bill per item, deposit/DP, cicilan |
| Shift & kas | Buka/tutup shift, kas masuk/keluar, rekonsiliasi | Multi laci kas |
| Inventori | Stok per outlet, potong stok otomatis, resep/BOM sederhana, stok masuk manual, stok opname | Purchase order, transfer antar outlet, batch/expired |
| Pelanggan | Data pelanggan di transaksi | Poin, member tier, voucher |
| Laporan | Penjualan harian, per produk, per kasir, per metode bayar, ringkasan shift, stok | Laba rugi, akuntansi, ekspor ke software akuntansi |
| Karyawan | Akun staf, 3 peran bawaan, PIN kasir | Absensi, komisi, payroll |
| Omnichannel | Tidak ada | QR order meja, toko online, GoFood/GrabFood |

**Fitur khusus per vertikal di MVP:**

- **F&B:** nomor meja, open bill (bayar belakangan), cetak ke printer dapur, resep/BOM.
- **Retail:** scan barcode, SKU per varian, peringatan stok minimum.
- **Jasa:** pilih staf yang melayani per item (dasar untuk komisi nanti), catatan pekerjaan.

## Kebutuhan fungsional

Setiap kebutuhan diberi kode agar mudah dirujuk di backlog dan pengujian. Prioritas: **P0** wajib ada saat rilis, **P1** diusahakan masuk MVP.

### 1. Onboarding & langganan

- **FR-01 (P0)** Merchant daftar dengan nomor HP/email + OTP, lalu mengisi nama usaha, jenis usaha (F&B/retail/jasa), dan outlet pertama.
  - Jenis usaha menentukan fitur vertikal yang aktif; bisa diubah di pengaturan.
- **FR-02 (P0)** Trial gratis 14 hari tanpa kartu kredit.
- **FR-03 (P0)** Merchant memilih paket dan membayar langganan via payment gateway (VA, QRIS, e-wallet).
  - Langganan habis: masa tenggang 7 hari, lalu aplikasi kasir terkunci, tetapi data dan laporan tetap bisa dilihat.
- **FR-04 (P1)** Data contoh (produk dummy) bisa dimuat agar merchant bisa langsung mencoba.

### 2. Master data

- **FR-10 (P0)** CRUD produk: nama, kategori, foto, harga jual, harga modal, SKU/barcode, status aktif.
- **FR-11 (P0)** Varian (misal ukuran S/M/L) dengan harga dan stok sendiri.
- **FR-12 (P0)** Modifier/add-on (misal topping, level pedas), wajib atau opsional, dengan tambahan harga.
- **FR-13 (P0)** Harga dan ketersediaan produk bisa berbeda per outlet.
- **FR-14 (P0)** Pengaturan pajak (persentase, termasuk/belum termasuk harga) dan service charge per outlet.
- **FR-15 (P1)** Impor produk massal dari file Excel/CSV.

### 3. Transaksi kasir

- **FR-20 (P0)** Kasir memilih produk lewat grid kategori, pencarian, atau scan barcode; mengatur jumlah, varian, modifier, dan catatan.
- **FR-21 (P0)** Diskon per item atau per transaksi (nominal/persen). Diskon di atas batas tertentu butuh PIN manajer.
- **FR-22 (P0)** Perhitungan otomatis: subtotal, diskon, service charge, pajak, pembulatan, total.
- **FR-23 (P0)** Metode bayar: tunai (dengan hitung kembalian), QRIS dinamis, EDC (input manual nomor approval), dan split payment.
  - QRIS: status lunas diperbarui otomatis dari callback payment gateway.
- **FR-24 (P0)** Struk cetak (printer thermal 58/80 mm) dan struk digital via WhatsApp/email.
- **FR-25 (P0)** Void (sebelum bayar) dan refund (setelah bayar) wajib alasan + PIN manajer; stok dikembalikan otomatis.
- **FR-26 (P0)** Simpan pesanan sementara (open bill), terutama untuk F&B dengan nomor meja.
- **FR-27 (P0)** Cetak tiket ke printer dapur/bar untuk F&B, dipisah per kategori.
- **FR-28 (P1)** Promo sederhana otomatis: potongan harga per produk dalam rentang tanggal/jam.

### 4. Shift & kas

- **FR-30 (P0)** Kasir wajib buka shift dengan modal awal sebelum bertransaksi.
- **FR-31 (P0)** Catat kas masuk/keluar di luar penjualan beserta alasannya.
- **FR-32 (P0)** Tutup shift: kasir menginput uang fisik, sistem menampilkan selisih dengan kas seharusnya, ringkasan dicetak dan dikirim ke owner.

### 5. Inventori

- **FR-40 (P0)** Stok tercatat per produk/varian per outlet; berkurang otomatis setiap transaksi.
- **FR-41 (P0)** Resep/BOM: produk jadi terhubung ke bahan baku dengan takaran; penjualan mengurangi stok bahan.
- **FR-42 (P0)** Stok masuk manual (dari pembelian) dengan harga beli.
- **FR-43 (P0)** Stok opname: input stok fisik, sistem mencatat selisih sebagai penyesuaian.
- **FR-44 (P1)** Notifikasi stok di bawah batas minimum.
- **FR-45 (P0)** Kartu stok: riwayat setiap pergerakan stok (penjualan, masuk, opname, refund).

### 6. Pelanggan & karyawan

- **FR-50 (P1)** Tambahkan pelanggan (nama, nomor HP) ke transaksi; riwayat belanja tersimpan.
- **FR-51 (P0)** Owner membuat akun staf, menetapkan peran dan outlet. Kasir login cepat dengan PIN 4–6 digit.
- **FR-52 (P0)** Jejak audit: setiap void, refund, diskon manual, dan perubahan harga mencatat siapa, kapan, dan siapa yang menyetujui.

### 7. Laporan & dashboard

- **FR-60 (P0)** Dashboard owner: penjualan hari ini, jumlah transaksi, rata-rata per transaksi, produk terlaris, perbandingan antar outlet.
- **FR-61 (P0)** Laporan penjualan per periode, per produk, per kategori, per kasir, per metode bayar, per jam.
- **FR-62 (P0)** Laporan shift, laporan void/refund, laporan stok dan kartu stok.
- **FR-63 (P1)** Laba kotor sederhana (penjualan dikurangi harga modal).
- **FR-64 (P0)** Ekspor laporan ke Excel/PDF.

### 8. Back-office admin platform

- **FR-70 (P0)** Daftar merchant, status langganan, perpanjangan/penangguhan manual.
- **FR-71 (P0)** Kelola paket dan harga langganan.
- **FR-72 (P1)** Akses bantuan (impersonate read-only) dengan izin merchant dan tercatat di audit.

## Alur utama

Alur kasir harian adalah jalur yang paling sering dipakai, jadi harus paling cepat dan tahan putus koneksi.

&#91;embedded content: alur kasir harian · 8 langkah, 1 loop transaksi\]

Langkah input pesanan sampai data diperbarui berulang untuk setiap transaksi. Untuk F&B, pesanan bisa disimpan sebagai open bill dan tiket dikirim ke dapur sebelum dibayar.

**Alur pendukung:**

1. **Onboarding merchant:** daftar + OTP → pilih jenis usaha → buat outlet → tambah produk (manual/impor/contoh) → atur pajak & printer → undang staf → transaksi pertama.
2. **Void/refund:** kasir pilih transaksi → isi alasan → manajer input PIN → stok dan kas dikoreksi → tercatat di log audit.
3. **Stok masuk:** manajer input barang diterima + harga beli → stok bertambah → tercatat di kartu stok.
4. **Stok opname:** cetak/lihat daftar stok → input jumlah fisik → sistem hitung selisih → manajer konfirmasi → penyesuaian tercatat.
5. **Langganan:** trial berakhir → notifikasi H-3 → bayar → aktif; tidak bayar → masa tenggang 7 hari → kasir terkunci, data tetap aman.

## Kebutuhan non-fungsional

Mode offline dan isolasi data antar merchant adalah dua hal yang paling berisiko secara teknis dan harus dirancang sejak awal.

| Area | Kebutuhan |
| --- | --- |
| Mode offline | Aplikasi kasir tetap bisa transaksi tunai, cetak struk, buka/tutup shift tanpa internet minimal 24 jam. Data disinkron otomatis saat online. Nomor transaksi unik per perangkat agar tidak bentrok. QRIS butuh koneksi. |
| Performa | Buka aplikasi < 3 detik; tambah item ke keranjang < 200 ms; laporan harian tampil < 3 detik untuk 1.000 transaksi. |
| Multi-tenant | Data setiap merchant terisolasi (tenant\_id di setiap tabel dan query). Tidak boleh ada kebocoran data antar merchant. |
| Keamanan | HTTPS, password di-hash, PIN kasir per outlet, token sesi bisa dicabut, tidak menyimpan data kartu (EDC di luar sistem). |
| Ketersediaan | Uptime backend 99,5% per bulan; kegagalan server tidak menghentikan kasir karena mode offline. |
| Backup & data | Backup harian, retensi minimal 30 hari. Merchant bisa ekspor data miliknya. |
| Platform | Aplikasi kasir: Android tablet/HP (Android 9 ke atas). Dashboard owner: web responsif. iOS di fase berikutnya. |
| Bahasa & format | Bahasa Indonesia, mata uang Rupiah, zona waktu per outlet (WIB/WITA/WIT). |
| Kepatuhan | Kebijakan privasi sesuai UU Pelindungan Data Pribadi; pajak mengikuti aturan daerah masing-masing outlet (dikonfigurasi merchant). |

## Model langganan

Usulan MVP: dua paket per outlet per bulan, dengan diskon untuk pembayaran tahunan. Harga belum ditetapkan dan perlu riset pasar terhadap kompetitor.

| Paket | Untuk siapa | Fitur | Harga |
| --- | --- | --- | --- |
| Starter | Usaha kecil, 1 outlet | Kasir, master data, shift, laporan dasar, maks. 2 perangkat kasir | TBD per outlet/bulan |
| Pro | Usaha berkembang, multi-outlet | Semua fitur Starter + inventori & resep, multi-outlet, laporan lengkap, peran manajer, perangkat tidak dibatasi | TBD per outlet/bulan |

- Trial 14 hari dengan fitur Pro.
- Pendapatan tambahan di fase berikutnya: margin QRIS/MDR lewat kerja sama payment gateway, penjualan bundel hardware, add-on (toko online, integrasi ojol, payroll).
- Pembatasan fitur per paket diatur lewat *feature flag* agar paket bisa diubah tanpa rilis aplikasi baru.

**Siklus langganan:**

&#91;embedded content: siklus status langganan merchant · 5 status\]

Trial yang tidak dibayar dan langganan yang tidak diperpanjang sama-sama masuk masa tenggang 7 hari. Notifikasi dikirim H-3 sebelum trial atau langganan berakhir.

## Integrasi, data model, dan hardware

MVP hanya butuh dua integrasi eksternal: payment gateway dan pengiriman pesan (OTP/struk digital).

**Arsitektur sistem:**

&#91;embedded content: arsitektur sistem · 3 aplikasi, 1 backend, 3 layanan\]

Aplikasi kasir menyimpan transaksi di database lokal dulu, lalu menyinkronkannya ke backend. Dashboard dan back-office selalu membaca data dari backend.

**Integrasi:**

| Kebutuhan | Opsi penyedia | Dipakai untuk |
| --- | --- | --- |
| Payment gateway | Midtrans, Xendit, DOKU (pilih satu) | QRIS dinamis di kasir; pembayaran langganan merchant |
| OTP & struk digital | Penyedia WhatsApp Business API atau SMS | Verifikasi daftar/login, kirim struk |
| Email | Layanan email transaksional | Struk, ringkasan shift, tagihan langganan |

**Entitas data inti:**

```mermaid
erDiagram
  TENANT ||--o{ OUTLET : memiliki
  TENANT ||--o{ USER_STAF : memiliki
  TENANT ||--o{ LANGGANAN : membayar
  TENANT ||--o{ PRODUK : memiliki
  PRODUK ||--o{ VARIAN : punya
  PRODUK }o--o{ GRUP_MODIFIER : memakai
  GRUP_MODIFIER ||--o{ OPSI_MODIFIER : berisi
  PRODUK ||--o{ RESEP : terdiri_dari
  BAHAN_BAKU ||--o{ RESEP : dipakai_di
  OUTLET ||--o{ HARGA_OUTLET : menetapkan
  OUTLET ||--o{ STOK : menyimpan
  STOK ||--o{ PERGERAKAN_STOK : dicatat_di
  OUTLET ||--o{ SHIFT : membuka
  USER_STAF ||--o{ SHIFT : menjalankan
  SHIFT ||--o{ TRANSAKSI : mencatat
  SHIFT ||--o{ KAS_MASUK_KELUAR : mencatat
  TRANSAKSI ||--|{ ITEM_TRANSAKSI : berisi
  TRANSAKSI ||--|{ PEMBAYARAN : dibayar_dengan
  PELANGGAN ||--o{ TRANSAKSI : melakukan
  USER_STAF ||--o{ LOG_AUDIT : tercatat_di
```

Setiap tabel memuat `tenant_id`; transaksi dan pergerakan stok memakai ID yang dibuat di perangkat (misal UUID) agar aman saat sinkron offline.

## Hardware dan perangkat

MVP mendukung tablet/HP Android sebagai mesin kasir dan printer thermal standar ESC/POS, sehingga merchant bisa memakai perangkat yang sudah dimiliki.

&#91;embedded content: setup perangkat di satu outlet · 8 perangkat\]

Printer struk, scanner, dan laci kas terhubung langsung ke tablet. Printer dapur dan sinkron ke server lewat WiFi outlet; kasir tetap jalan jika internet putus, selama jaringan lokal hidup.

**Setup yang umum dipakai merchant:**

| Setup | Cocok untuk | Perangkat | Kelebihan | Kekurangan |
| --- | --- | --- | --- | --- |
| Tablet + printer terpisah | Kafe, resto, toko, salon | Tablet Android 8–10 inci, stand, printer thermal Bluetooth/USB, laci kas | Fleksibel, bisa pakai tablet yang sudah ada | Bluetooth kadang putus, perilaku printer beda per merek |
| Mesin POS all-in-one | Resto ramai, minimarket | Android dengan printer bawaan, misal Sunmi atau iMin (versi meja atau genggam) | Rapi dan stabil, ada versi dua layar | Lebih mahal, printer diakses lewat SDK pabrikan |
| HP + printer mini | Warung, booth, jasa keliling | HP Android + printer Bluetooth 58 mm | Paling murah dan portabel | Layar kecil, kurang cocok untuk transaksi ramai |
| Tambahan F&B | Resto dengan dapur/bar terpisah | Printer 80 mm LAN di dapur/bar | Tiket pesanan langsung ke dapur | Butuh jaringan WiFi/LAN yang stabil |

**Dukungan perangkat di MVP:**

| Perangkat | Koneksi | Prioritas |
| --- | --- | --- |
| Tablet/HP Android 9 ke atas | — | P0 |
| Printer thermal 58 mm & 80 mm (ESC/POS) | Bluetooth, USB | P0 |
| Barcode scanner (mode keyboard) | USB, Bluetooth | P0 |
| Laci kas lewat printer | Kabel RJ11 ke printer | P0 |
| Printer dapur/bar 80 mm | LAN/WiFi | P0 untuk F&B |
| Printer bawaan Sunmi/iMin | SDK pabrikan | P1 |
| Layar kedua untuk pelanggan | Bawaan mesin dua layar | Fase berikutnya |
| EDC terintegrasi (nominal terkirim otomatis) | Kerja sama bank | Fase berikutnya |

**Kebutuhan produk terkait hardware:**

- **FR-80 (P0)** Halaman pengaturan perangkat: cari dan pasangkan printer Bluetooth, atur printer USB/LAN, pilih ukuran kertas, dan tombol **tes cetak**.
- **FR-81 (P0)** Atur printer per fungsi: struk, dapur, bar; tiket dapur dikirim berdasarkan kategori produk.
- **FR-82 (P0)** Kustomisasi struk: logo, nama dan alamat outlet, catatan kaki, info Wi-Fi atau media sosial.
- **FR-83 (P0)** Antrean cetak: jika printer mati atau Bluetooth putus, struk tidak hilang dan bisa dicetak ulang.
- **FR-84 (P1)** Deteksi otomatis kertas habis atau printer tidak terhubung, dengan peringatan ke kasir.

**Rekomendasi bisnis:** sebelum rilis, siapkan daftar perangkat yang sudah diuji tim QA. Daftar ini bisa dikembangkan menjadi paket bundel hardware + langganan, seperti yang dilakukan Majoo dan Moka.

## Risiko, pertanyaan terbuka, dan tahapan

Risiko terbesar adalah scope melebar karena tiga vertikal sekaligus; mitigasinya adalah memilih satu vertikal sebagai pilot.

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Scope tiga vertikal terlalu luas | Rilis molor | Bangun inti bersama, pilot dengan satu vertikal dulu (usulan: F&B) |
| Sinkron offline menimbulkan data ganda/hilang | Laporan dan stok salah | ID dari perangkat, antrean sinkron idempoten, uji skenario putus koneksi sejak sprint awal |
| Kompatibilitas printer dan perangkat Android murah | Keluhan merchant | Daftar hardware yang diuji dan direkomendasikan |
| Persaingan harga dengan pemain besar | Konversi rendah | Fokus pada segmen tertentu dan onboarding yang sangat mudah |
| Kecurangan kasir lewat void/diskon | Merchant kehilangan kepercayaan | PIN manajer, jejak audit, laporan void ke owner |

**Pertanyaan terbuka:**

- [ ] Vertikal mana yang jadi pilot pertama?
- [ ] Harga paket Starter dan Pro, serta target konversi trial.
- [ ] Payment gateway mana yang dipilih?
- [ ] Apakah kasir perlu jalan di iOS/web saat MVP, atau cukup Android?
- [ ] Siapa merchant pilot (berapa outlet) untuk uji lapangan?
- [ ] Ukuran dan komposisi tim pengembang.

**Tahapan usulan (durasi menyesuaikan kapasitas tim):**

&#91;embedded content: roadmap MVP · 6 fase, 2 syarat lanjut\]

Durasi tiap fase menyesuaikan kapasitas tim. Pilot baru dimulai setelah semua fitur P0 selesai, dan rilis publik menunggu metrik sukses pilot tercapai.

## Dokumen teknis turunan

MVP dikerjakan oleh satu developer, dengan pembagian sistem dan stack berikut:

- **Backend (NestJS + PostgreSQL + Prisma):** Doc
- **Dashboard merchant & back-office (Next.js + Tailwind):** Doc
- **Aplikasi kasir (Flutter, Android):** Doc

Urutan pengerjaan gabungan ketiganya ada di PRD Mobile, bagian Rencana kerja.
