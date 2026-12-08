# PRD Mobile — Aplikasi Kasir (Flutter)

Dec 2, 2026 · @Ramanda Dio

## Ringkasan dan stack

Aplikasi kasir Flutter adalah satu-satunya tempat transaksi dibuat. Aplikasi ini harus **offline-first**: semua aksi kasir ditulis ke database lokal dulu, lalu disinkronkan ke backend NestJS di latar belakang. Target MVP adalah Android (tablet dan HP); iOS menyusul dengan codebase yang sama.

| Lapisan | Pilihan | Catatan |
| --- | --- | --- |
| Framework | Flutter (Dart), Android 9 ke atas | Satu codebase untuk tablet, HP, dan mesin POS Android |
| State management | Riverpod | Mudah dites, cocok untuk dependency injection |
| Database lokal | Drift (SQLite) | Query type-safe, migrasi skema, stream reaktif untuk UI |
| Networking | Dio + client hasil generate OpenAPI | Interceptor untuk token dan retry |
| Routing | go\_router | Navigasi deklaratif |
| Model | freezed + json\_serializable | Data class immutable |
| Penyimpanan rahasia | flutter\_secure\_storage | Token perangkat dan refresh token |
| Sinkron latar belakang | Timer di foreground + workmanager | Sinkron saat aplikasi terbuka dan berkala saat di latar |
| Konektivitas | connectivity\_plus | Hanya sebagai petunjuk; status sebenarnya dari hasil request |
| Printer | ESC/POS generator + plugin Bluetooth Classic, USB, socket LAN, SDK Sunmi | Detail di bagian printer |
| Scan | Scanner fisik (mode keyboard) + kamera via mobile\_scanner | Kamera untuk HP tanpa scanner |
| QR | qr\_flutter | Menampilkan QRIS dinamis |

Nama package di atas adalah pilihan awal yang umum dipakai; versi dan alternatifnya dicek ulang saat mulai implementasi.

**Bukan scope mobile MVP:** aplikasi owner, mode pelayan (order dari meja via HP terpisah), layar kedua pelanggan, EDC terintegrasi, dan iOS.

## Layar dan fitur

Aplikasi dipakai oleh kasir dan manajer outlet. Layar dibuat untuk tablet landscape terlebih dulu, lalu disesuaikan untuk HP portrait. Kode FR merujuk ke PRD MVP utama.

| Layar | Isi | Offline? | FR |
| --- | --- | --- | --- |
| Aktivasi perangkat | Owner/manajer login sekali (email/HP + password), pilih outlet, beri nama perangkat; lalu bootstrap data | Tidak (sekali saja) | FR-51, FR-80 |
| Login PIN | Pilih nama staf, input PIN 4–6 digit; kunci otomatis setelah tidak aktif | Ya | FR-51 |
| Buka shift | Input modal awal; wajib sebelum transaksi | Ya | FR-30 |
| Kasir (utama) | Grid produk per kategori, pencarian, scan barcode; keranjang di panel kanan (tablet) atau lembar bawah (HP); varian, modifier, catatan, qty; diskon item/transaksi | Ya | FR-20, FR-21, FR-22 |
| Pilih pesanan F&B | Nomor meja / nama pelanggan, simpan sebagai open bill, cetak tiket dapur, daftar open bill aktif | Ya | FR-26, FR-27 |
| Pembayaran | Tunai (tombol nominal cepat + kembalian), QRIS (tampilkan QR, tunggu lunas), EDC (input nomor approval), split payment | Tunai & EDC ya; QRIS butuh internet | FR-23 |
| Sukses & struk | Cetak struk, kirim via WhatsApp, transaksi baru | Cetak ya; kirim WA diantrekan | FR-24 |
| Riwayat transaksi | Transaksi shift ini dan sebelumnya di perangkat, cetak ulang, void/refund dengan PIN manajer | Ya | FR-25 |
| Kas masuk/keluar | Input nominal + alasan | Ya | FR-31 |
| Tutup shift | Ringkasan penjualan per metode bayar, input uang fisik, tampilkan selisih, cetak laporan shift | Ya | FR-32 |
| Pelanggan | Cari/tambah pelanggan dan tautkan ke transaksi | Ya | FR-50 |
| Stok (baca + opname) | Lihat stok item, input stok opname sederhana (manajer) | Lihat ya; opname dikirim saat online | FR-40, FR-43 |
| Pengaturan perangkat | Printer struk & dapur, ukuran kertas, tes cetak, status sinkron, sinkron manual, keluar perangkat | Ya | FR-80 sampai FR-84 |

**Indikator status** selalu terlihat di header: online/offline, jumlah transaksi yang belum tersinkron, dan status printer.

## Arsitektur aplikasi

UI tidak pernah memanggil API secara langsung. UI hanya membaca dan menulis ke database lokal lewat repository, dan mesin sinkron yang mengurus komunikasi dengan server.

**Lapisan:**

1. **Presentation:** widget + Riverpod provider/notifier per layar. Daftar produk dan keranjang membaca stream dari Drift agar otomatis terbarui.
2. **Domain:** logika murni Dart tanpa Flutter, terutama **kalkulator transaksi** (subtotal, diskon, service charge, pajak, pembulatan, kembalian). Logika ini harus identik dengan backend dan diuji dengan kasus yang sama.
3. **Data:** repository di atas Drift (master data, order, shift) dan `SyncEngine` yang memakai API client.
4. **Platform:** layanan printer, scanner, secure storage, konektivitas.

**Tabel lokal (Drift):**

- Master data (salinan dari server, read-only di perangkat): `products`, `variants`, `modifier_groups`, `modifier_options`, `categories`, `outlet_prices`, `tax_settings`, `staff`, `customers`, `stock_levels`.
- Data milik perangkat: `shifts`, `cash_movements`, `orders`, `order_items`, `order_item_modifiers`, `payments`, `refunds`.
- Sinkron: `outbox` (event yang menunggu dikirim), `sync_state` (cursor pull terakhir, waktu sinkron terakhir), `print_queue`.

**Aturan penting:**

- Semua ID dibuat di perangkat (UUID v7); nomor struk `{kode_outlet}-{kode_perangkat}-{urutan}`.
- Menyimpan order dan menambah event ke `outbox` dilakukan dalam **satu transaksi SQLite**, sehingga tidak ada order yang tercatat tanpa event sinkron.
- Uang disimpan sebagai integer rupiah, sama seperti backend.

**Struktur folder (usulan):**

```
lib/
  app/            # router, tema, bootstrap
  core/           # api client, db (drift), error, util uang & tanggal
  domain/         # kalkulator transaksi, model, aturan bisnis
  features/
    activation/  auth_pin/  shift/  pos/  payment/
    receipt/  history/  customers/  stock/  settings/
  sync/           # SyncEngine, outbox, pull, push
  hardware/       # printer (escpos, bluetooth, usb, lan, sunmi), scanner
```

## Offline dan sinkron

Transaksi selalu disimpan di perangkat dulu. Server baru dihubungi di latar belakang, dan kasir tidak pernah menunggu server untuk transaksi tunai.

&#91;embedded content: alur sinkron offline · 6 langkah perangkat, 4 langkah server\]

Kontrak API lengkap (format event, cursor, aturan konflik) ada di PRD Backend bagian Sinkron offline.

**Perilaku SyncEngine:**

- **Pemicu sinkron:** setiap ada event baru di outbox, setiap 30 detik saat aplikasi terbuka, saat koneksi kembali, dan berkala lewat workmanager saat aplikasi di latar.
- **Urutan:** push dulu, baru pull, agar data perangkat tidak tertimpa sebelum terkirim.
- **Retry:** exponential backoff (5 detik sampai maks. 5 menit) jika server tidak bisa dihubungi.
- **Event `rejected`:** tidak dikirim ulang; ditandai dan ditampilkan di Pengaturan > Status sinkron.
- **Logout perangkat:** diblokir selama outbox belum kosong, agar transaksi tidak hilang.
- **QRIS:** pengecualian yang butuh online. Jika koneksi putus saat menunggu, kasir bisa memilih metode lain atau mengecek status lagi.

## Printer dan hardware

Semua printer diakses lewat satu interface, sehingga layar kasir tidak perlu tahu jenis koneksinya. Struk dibuat sekali sebagai perintah ESC/POS, lalu dikirim ke transport yang sesuai.

```
abstract class PrinterTransport {
  Future<void> connect();
  Future<void> write(List<int> bytes);
  Future<PrinterStatus> status();
}
// Implementasi: BluetoothClassicTransport, UsbTransport,
// LanTransport (socket TCP port 9100), SunmiTransport (SDK bawaan)
```

| Koneksi | Cara | Prioritas | Catatan |
| --- | --- | --- | --- |
| Bluetooth Classic | Pairing di pengaturan Android, lalu pilih di aplikasi | P0 | Kebanyakan printer thermal murah memakai Bluetooth Classic (SPP), bukan BLE |
| USB | Plugin USB host Android | P0 | Perlu izin USB dari pengguna saat pertama kali |
| LAN/WiFi | Socket TCP ke IP printer, port 9100 | P0 untuk F&B | Untuk printer dapur/bar; IP diatur manual |
| Sunmi/iMin bawaan | SDK pabrikan via plugin | P1 | Deteksi otomatis jika berjalan di mesin Sunmi |

**Antrean cetak (`print_queue`):** setiap pekerjaan cetak disimpan dulu, lalu dicoba kirim. Jika gagal (printer mati, Bluetooth putus, kertas habis), status ditampilkan ke kasir dengan tombol coba lagi. Struk tidak boleh hilang hanya karena printer bermasalah.

**Isi struk:** logo (gambar raster), nama & alamat outlet, nomor struk, tanggal & jam, kasir, item + varian + modifier, subtotal, diskon, service, pajak, total, metode bayar, kembalian, catatan kaki, dan QR link struk digital (opsional).

**Tiket dapur:** dikelompokkan per printer berdasarkan kategori produk; berisi nomor meja/nama, item, modifier, catatan, jam pesan. Tanpa harga.

**Scanner:** scanner fisik bekerja sebagai keyboard, jadi layar kasir menangkap input cepat yang diakhiri Enter sebagai barcode. Kamera (mobile\_scanner) dipakai jika tidak ada scanner.

**Laci kas:** dibuka dengan perintah ESC/POS "kick drawer" setelah pembayaran tunai.

**Pengujian hardware:** siapkan minimal satu printer Bluetooth 58 mm, satu printer 80 mm USB/LAN, dan satu scanner. Catat model yang lolos uji di daftar perangkat yang direkomendasikan.

## Panduan UX kasir

Kasir bekerja cepat dan di bawah tekanan antrean, jadi setiap ketukan yang bisa dihilangkan harus dihilangkan. Target: transaksi 3 item tunai selesai dalam kurang dari 20 detik.

- **Ukuran sentuh besar:** tombol produk minimal 64 px, tombol bayar dan angka minimal 56 px.
- **Satu layar utama:** produk dan keranjang terlihat bersamaan di tablet; tidak ada perpindahan layar untuk menambah item.
- **Default yang cepat:** produk tanpa varian/modifier wajib langsung masuk keranjang dengan satu ketukan; tombol nominal tunai cepat (uang pas, 50.000, 100.000).
- **Tidak pernah memblokir:** kasir tetap bisa lanjut walau offline, printer mati, atau sinkron gagal; masalah ditampilkan sebagai indikator, bukan dialog yang menghalangi.
- **Aksi berbahaya jelas:** void, refund, dan diskon besar meminta PIN manajer dengan penjelasan singkat.
- **Teks dan angka:** angka total besar dan kontras; format rupiah tanpa desimal.
- **Mode HP:** keranjang menjadi lembar bawah yang bisa ditarik, tombol bayar selalu terlihat di bawah.
- **Bahasa:** Bahasa Indonesia, istilah kasir sehari-hari ("Bayar", "Simpan pesanan", "Uang pas").

## Non-fungsional, testing, dan distribusi

Aplikasi harus tetap lancar di tablet Android kelas menengah ke bawah, karena itulah perangkat yang paling banyak dipakai UMKM.

| Area | Target |
| --- | --- |
| Performa | Buka aplikasi < 3 detik; tambah item ke keranjang < 200 ms; scroll grid produk tetap halus untuk 1.000 produk |
| Offline | Bisa bertransaksi minimal 24 jam tanpa internet; data lokal tidak hilang saat aplikasi ditutup paksa atau baterai habis |
| Perangkat minimum | Android 9, RAM 2 GB, layar 7 inci (tablet) atau 5,5 inci (HP) |
| Ukuran aplikasi | Usahakan di bawah 30 MB (split APK per arsitektur) |
| Keamanan | Token di secure storage; PIN di-hash lokal; logout perangkat menghapus data lokal |
| Crash | Crashlytics atau Sentry; target sesi tanpa crash > 99,5% |

**Testing:**

- **Unit test** kalkulator transaksi dengan tabel kasus yang sama seperti backend (diskon, pajak termasuk/belum, service, pembulatan, split, refund).
- **Test SyncEngine:** push gagal di tengah, kirim ulang, event dobel, pull dengan banyak halaman, aplikasi ditutup saat sinkron.
- **Widget test** layar kasir dan pembayaran.
- **Integration test** di perangkat sungguhan dengan printer: cetak struk, tiket dapur, laci kas.
- **Uji lapangan:** jalankan simulasi satu hari penuh di satu outlet sebelum pilot.

**Distribusi:**

- Pilot: APK lewat Firebase App Distribution atau Google Play internal testing.
- Rilis: Google Play Store; siapkan APK langsung untuk mesin POS tanpa Play Store.
- Versi minimum ditentukan backend: jika versi aplikasi terlalu lama, aplikasi meminta update (tanpa memblokir transaksi offline yang sedang berjalan).
- Flavor `dev`, `staging`, `prod` dengan URL backend berbeda.

## Rencana kerja

Karena dikerjakan sendiri, jangan menyelesaikan satu platform penuh baru pindah ke platform lain. Kerjakan **irisan vertikal**: satu fitur dari backend sampai layar, lalu fitur berikutnya.

**Urutan gabungan backend, web, dan mobile:**

| Tahap | Backend (NestJS) | Web (Next.js) | Mobile (Flutter) | Hasil yang bisa didemokan |
| --- | --- | --- | --- | --- |
| 1 | Fondasi: auth, tenant, outlet, staf, OpenAPI | Kerangka, login, onboarding | Kerangka proyek, Drift, API client | Merchant bisa daftar dan login di web |
| 2 | Katalog | Halaman produk, varian, modifier | Aktivasi perangkat, bootstrap, login PIN | Produk dibuat di web muncul di tablet |
| 3 | Sinkron push, order, shift | Riwayat transaksi, shift | Layar kasir, pembayaran tunai, shift, outbox | **Transaksi offline pertama tersinkron** |
| 4 | — | — | Printer Bluetooth/USB/LAN, struk, tiket dapur, laci kas | Struk tercetak, tiket ke dapur |
| 5 | Inventori | Stok, resep, opname | Lihat stok, opname sederhana | Stok berkurang otomatis dari penjualan |
| 6 | QRIS, refund, struk WA | Refund di web | QRIS, void/refund PIN manajer, kirim WA | Bayar QRIS end-to-end |
| 7 | Laporan | Dashboard dan laporan | — | Owner melihat laporan harian |
| 8 | Langganan, admin | Langganan, back-office | Pesan update versi, layar terkunci | Siklus trial sampai bayar berjalan |
| 9 | Pengerasan | Polesan, E2E | Uji lapangan, rilis APK pilot | **Siap pilot** |

**Milestone khusus mobile:**

1. Kerangka proyek, tema, router, Drift, API client hasil generate.
2. Aktivasi perangkat, bootstrap & pull, login PIN.
3. Layar kasir + kalkulator transaksi (dengan unit test) + pembayaran tunai.
4. Shift, kas masuk/keluar, tutup shift.
5. Outbox + SyncEngine push, indikator status sinkron.
6. Printer: ESC/POS, Bluetooth, USB, LAN, antrean cetak, tiket dapur.
7. Open bill F&B, pelanggan, riwayat, void/refund.
8. QRIS, struk WhatsApp, stok & opname.
9. Polesan UX HP, uji lapangan, rilis pilot.

**Tips solo developer:** tetapkan tahap 3 sebagai target pertama yang harus jalan. Setelah satu transaksi offline berhasil sampai ke server, fondasi tersulit sudah terbukti, dan sisanya kebanyakan fitur biasa.
