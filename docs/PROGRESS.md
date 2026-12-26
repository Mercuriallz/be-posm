# Progress Backend POS SaaS

> File ini adalah sumber konteks progress. Update setiap selesai satu tahap atau perubahan penting, dan sebelum sesi berakhir.
> Rujukan rencana: PRD Backend bagian "Rencana kerja" (8 tahap).
> PRD lengkap ada di `docs/prd/`: `prd-mvp.md` (kode FR-xx), `prd-backend.md`, `prd-mobile.md`, `prd-web.md`.

**Terakhir diperbarui:** 2026-12-26
**Posisi saat ini:** Stok di klien, tandai habis, dan struk via wa.me sudah di-push di tiga repo (lihat Log sesi). Tahap 1-4 selesai dan di-push ke main. Tahap 5 (Pembayaran & struk + Idempotency-Key) selesai di backend, mobile-pos, dan fe-pos; semuanya di-push ke main. Tahap 6 (Laporan) selesai di backend dan fe-pos, sudah di-push (be-pos `47f56e0`, fe-pos `aca2a1c`); mobile-pos bersih dan sama dengan origin (`58da622`). Berikutnya: Tahap 7 (Langganan & admin). Ringkasan alur ada di `docs/alur-sistem-pos.pdf`.

## Stack
NestJS, Prisma, PostgreSQL (RLS multi-tenant), ESM (import relatif berakhiran `.js`), Vitest.

## Struktur repo (sengaja berbeda dari PRD)
Bukan monorepo `apps/api` + `apps/web` + `packages/*` seperti usulan PRD. Tiap sistem punya repo/folder sendiri di `/Users/aldho/work/`:

| Sistem | Lokasi | Stack |
| --- | --- | --- |
| Backend (repo ini) | `/Users/aldho/work/be-pos` | NestJS, struktur `src/modules/...` |
| Frontend web | `/Users/aldho/work/fe-pos` | Next.js (dashboard merchant & back-office) |
| Mobile | `/Users/aldho/work/mobile-pos` | Flutter (aplikasi kasir) |

Konsekuensi: tidak ada `packages/api-client` dan `packages/shared` bersama. Client API di fe-pos dan mobile-pos di-generate dari `openapi.json` backend (`src/openapi-export.ts`), jadi `openapi.json` harus selalu diperbarui setelah kontrak berubah.

## Status per tahap

| # | Tahap | Status | Catatan |
| --- | --- | --- | --- |
| 1 | Fondasi: auth (OTP, login, refresh rotasi), tenant, outlet, staf, guard tenant + RLS, OpenAPI | Selesai | |
| 2 | Katalog: kategori, produk, varian, modifier, harga/ketersediaan per outlet | Selesai | Upload gambar, pajak, impor produk belum dicek |
| 3 | Sinkron & transaksi: perangkat, login PIN, bootstrap/pull/push, order tunai, shift & kas | Selesai | Kontrak di `docs/sync-contract.md` |
| 4 | Inventori: bahan baku, resep, stock_movement, stok masuk, opname | Selesai | Lihat bagian Inventori di bawah |
| 5 | Pembayaran & struk: QRIS + webhook, refund/void PIN manajer, struk WA/email | Selesai (backend) | Lihat bagian Pembayaran (Tahap 5). Gateway masih sandbox, pengirim pesan masih log, belum ada void & refund sebagian |
| 6 | Laporan: dashboard, laporan penjualan, refund, ekspor | Selesai (backend + fe-pos) | Lihat bagian Laporan. Tanpa tabel agregat (query langsung), ekspor baru CSV, laporan void/stok/shift belum |
| 7 | Langganan & admin | Belum | |
| 8 | Pengerasan: audit log, rate limit, backup, monitoring | Belum | |

## Progress klien (dicek 2026-12-02, keduanya working tree bersih, 1 commit masing-masing)

**fe-pos** (commit `b8e89e5`) — Next.js 16 + TanStack Query + Zustand + shadcn/Base UI + openapi-fetch. Setara Tahap 1-3 backend.
- Auth: daftar (OTP), masuk, setup; token di cookie httpOnly lewat `/api/auth` dan proxy `/api/proxy`.
- Katalog: produk (+ varian, modifier, kategori, harga per outlet).
- Pengaturan: outlet, staf, perangkat, event sinkron ditolak.
- Penjualan: riwayat transaksi + detail, shift + ringkasan kas.
- Tipe API: `npm run api:gen` membaca `../be-pos/openapi.json`.
- Belum: stok/inventori, laporan/dashboard beranda, langganan, back-office admin, impor produk.

**mobile-pos** (commit `0adde9e`) — Flutter + Riverpod + go_router + Drift + Dio, offline-first. Setara Tahap 3 (milestone mobile 1-5 kurang lebih).
- Aktivasi perangkat, bootstrap + pull berhalaman, login PIN.
- Layar kasir: katalog, modifier, diskon, kalkulator transaksi (pajak eksklusif/inklusif, service).
- Bayar tunai: order + nomor struk + outbox dalam satu transaksi DB.
- Outbox + push worker (FIFO, batch 100, backoff); event ditolak tampil di Pengaturan.
- Shift: buka/tutup, kas masuk/keluar, ringkasan lokal.
- 104 unit/widget test + integration test terhadap backend sungguhan.
- **Tahap 5 di mobile (2026-12-08, commit `0e44612`):** pembayaran QRIS (toggle Tunai/QRIS di sheet bayar, `qris_panel.dart`: buat tagihan idempoten per id, QR via `qr_flutter`, polling 2,5 dtk, id tagihan dipegang sampai order tersimpan, tombol "Simpan ulang" bila penyimpanan gagal, tombol simulasi hanya flavor dev); refund penuh dari riwayat transaksi (`refund_dialog.dart`: pilih manajer + PIN + alasan, PIN diperiksa SERVER sehingga online-only dan order harus sudah tersinkron; kunci `Idempotency-Key` per aksi, diganti hanya setelah kegagalan pasti, dipakai ulang saat jaringan putus); kirim struk WA/email (`send_receipt_dialog.dart`); ringkasan kas shift mengurangi refund tunai (`shift_summary.dart`). Skema DB lokal v3 (kolom `qris_intent_id`/`reference` di payments, tabel `refunds`) dengan test migrasi v2->v3. 139 tes lulus + 9 uji kontrak opt-in (`test/contract/`, jalan terhadap backend sungguhan, lulus).
  - **Belum di mobile:** event offline `order.refunded` (butuh verifikasi PIN lokal = argon2 di Dart; sekarang refund hanya online), pemulihan QRIS yang lunas tapi aplikasi mati sebelum order tersimpan (tagihan lunas tanpa order belum terlihat di mana pun), owner sebagai penyetuju (owner belum punya PIN di backend), migrasi v1->v3 belum dites, belum dicoba di HP/emulator, printer/struk cetak/tiket dapur, open bill, void, stok & opname. Folder `features/customers`, `receipt`, `stock`, `history`, `payment` sudah ada tapi kemungkinan masih kerangka (belum diperiksa).
- Perhatian: `pubspec.yaml` punya dev dependency `floxy_flutter` dengan path lokal absolut (dari pesan commit); akan gagal di mesin lain.

- **Tahap 5 di fe-pos (2026-12-08, commit `c05b547`):** `api:gen` ulang; detail transaksi punya tombol **Refund** (hanya status COMPLETED; pilih manajer aktif di outlet + PIN + alasan, `refund-dialog.tsx`) dan **Kirim struk** (email/HP, `send-receipt-dialog.tsx`), keduanya mengirim `Idempotency-Key` lewat `src/lib/idempotency.ts` (kunci dipegang saat jaringan putus/5xx/409 sedang diproses, diganti setelah kegagalan pasti atau sukses atau isian berubah); blok info refund di detail; badge/filter status "Di-refund"; detail shift menampilkan penjualan kotor, refund, penjualan bersih, dan "Refund tunai" di ringkasan kas; kode error APPROVAL_INVALID/ORDER_NOT_REFUNDABLE/IDEMPOTENCY_* diterjemahkan. 32 tes, typecheck, lint, build lulus. Belum dicoba di browser terhadap backend. Daftar penyetuju memakai `GET /staff` (kemungkinan hanya owner; manajer yang login bisa gagal memuat daftar). Belum ada UI QRIS di fe-pos.
- Backend: `SendReceiptDto`/response diberi `@ApiProperty` supaya skema OpenAPI-nya tidak kosong; `openapi.json` diekspor ulang.

- **Redesign UI mobile (2026-12-08, belum di-commit):** tema global baru (`core/theme/app_theme.dart`: latar abu lembut, kartu putih berborder, radius 12/16/24, tombol/chip/input/sheet/dialog/segmented seragam, nama warna `successColor`/`warningColor`); widget bersama `core/widgets/ui.dart` (`SectionLabel`, `SectionCard`, `InfoTile`, `IconBadge`, `HeroIcon`, `EmptyState`). Layar yang dirombak: kasir (tile produk, chip kategori, bar keranjang, baris keranjang dengan stepper pil, tombol "Simpan pesanan" yang belum berfungsi dihapus), sheet pilihan produk, sheet bayar, Pengaturan (kelompok kartu), pilih kasir + keypad PIN (titik PIN), login, buka/tutup shift, riwayat transaksi + aksi, ditolak server, pilih outlet. **Bug diperbaiki:** tombol di bagian bawah sheet tertimpa bar navigasi Android (Android 15+ edge-to-edge; `useSafeArea` hanya melindungi sisi atas) - sheet dibungkus `SafeArea(top: false)` dan list memakai `viewPaddingOf.bottom`. Tes disesuaikan (`payment_flow_test` memakai `InfoTile`). 139 tes lulus, analyze bersih; dilihat di HP SM A566B. Belum dilihat di tablet landscape, mode gelap, dan dialog (refund, kirim struk, diskon, kas masuk/keluar) hanya ikut tema global.

Catatan: README di fe-pos dan mobile-pos masih bawaan generator.

## Peta modul (`src/modules`)
auth, tenant, outlets, staff, catalog, devices, sales (orders, shifts), sync (bootstrap/pull/push/karantina), inventory (bahan, resep, stok, opname). Pendukung: `src/common` (auth guard, tenancy, errors), `src/prisma`, `src/notify` (provider pesan console untuk OTP).

## Inventori (Tahap 4)
Kode di `src/modules/inventory`. Endpoint: `/ingredients`, `GET|PUT /products/:id/recipe`, `GET /stocks`, `POST /stock-ins`, `GET /stock-movements`, `/stock-opnames` (+ `/:id/finalize`).
- **Satu unit stok = bahan baku (ingredient) per outlet.** Barang retail/produk jadi tanpa bahan: beri resep satu baris (bahan = barang itu, takaran 1). Tidak ada stok langsung per produk/varian (FR-40 dipenuhi lewat cara ini).
- Semua perubahan stok lewat `StockLedgerService.apply()`: satu baris `stock_movement` + saldo `stock` diperbarui atomik di SQL. Trigger DB melarang UPDATE/DELETE `stock_movement`.
- Penjualan: `order.completed` di sync push memanggil `deductForSale` dalam transaksi yang sama dengan order. Resep khusus varian menggantikan resep produk. Stok boleh minus; `GET /stocks?negative=true` untuk menandai.
- Stok masuk: tidak ada tabel sendiri; `id` respons = `ref_id` pada movement PURCHASE (pengelompokan di kartu stok).
- Opname: draft lalu finalisasi; selisih dihitung terhadap saldo saat finalisasi (bukan saat draft), hanya bahan yang dihitung yang disesuaikan, finalisasi bersamaan hanya berlaku sekali.
- Hak akses: baca semua peran (dibatasi outlet); bahan & resep owner; stok masuk & opname owner/manajer.
- Jumlah = NUMERIC(14,3), di JSON berupa number. Harga beli = integer rupiah per satuan dasar.
- FR-44: ada flag `isLow` + filter `lowStock`; notifikasi push/WA belum ada.
- **Belum:** resep per modifier, tipe WASTE (enum ada, endpoint belum), REFUND (Tahap 5), saldo stok di sync pull/bootstrap (PRD: informasi saja), tes unit (`npm test` tidak punya file spec).

## Pembayaran & struk (Tahap 5)
Detail kontrak di `docs/sync-contract.md` (bagian Pembayaran non-tunai, Refund, Struk digital). Kode: `src/modules/payments`, `src/modules/receipts`, `src/modules/sales/refunds.service.ts`.
- **Refund penuh** (`POST /orders/:id/refund` + event sinkron `order.refunded`): PIN manajer, alasan wajib, order jadi `REFUNDED`, stok dibalik persis dari movement SALE lewat `StockLedgerService.restoreForRefund`. Tabel `refund` append-only (trigger DB). Refund serentak hanya berlaku sekali (klaim atomik pada baris order).
- **QRIS**: `PaymentProvider` (adapter) + `SandboxPaymentProvider`. Tabel `qris_intent`. Webhook bertanda tangan HMAC (`PAYMENT_WEBHOOK_SECRET`), idempoten, tidak pernah menurunkan PAID dan menolak nominal beda. `order.completed` QRIS wajib `qrisIntentId` yang PAID, kalau tidak masuk karantina.
- **Struk**: `POST /receipts/:orderId/send` lewat BullMQ (antrean `receipts`), `GET /r/:token` HTML publik (token HMAC tanpa simpanan, teks di-escape, CSP ketat).
- **Ringkasan shift berubah**: `totalSales` kini bruto (order REFUNDED tetap dihitung di shift penjualannya); ada `refundCount`, `refundTotal`, `netSales`, `cash.refunds`; `cash.expected` mengurangi refund tunai di shift tempat refund dibayar. fe-pos/mobile perlu menyesuaikan tampilan.
- Dependensi baru: `@nestjs/bullmq`, `bullmq`, `ioredis` (**ioredis harus dipasang eksplisit**, tanpa itu app menggantung saat start). `REDIS_URL` kini wajib di env. Redis lokal: `npm run db:up`.
- **Belum / keputusan terbuka:**
  - Gateway sungguhan (Midtrans/Xendit) belum dipilih; sandbox menolak menerbitkan QRIS di `NODE_ENV=production`.
  - `MessageProvider.sendReceipt` hanya log; belum ada WhatsApp/email sungguhan dari server (mobile memakai wa.me untuk nomor HP).
  - Owner tidak bisa punya PIN (`/staff/:id/reset-pin` menolak owner), jadi hanya manajer yang bisa menyetujui refund. Perlu keputusan: izinkan owner mengatur PIN sendiri.
  - Void sebelum bayar (butuh open bill), refund sebagian, pengembalian dana QRIS otomatis lewat gateway.
  - Pemrosesan webhook dilakukan inline (PRD menyebut job `process-payment-webhook`); cukup karena hanya satu UPDATE idempoten.
  - fe-pos/mobile-pos belum memakai endpoint baru; jalankan `api:gen` ulang.

## Laporan (Tahap 6)
- Modul `src/modules/reports`, hanya OWNER/MANAGER (manajer dibatasi ke outletnya). Endpoint: `GET /reports/dashboard` (hari ini vs kemarin, produk terlaris, perbandingan outlet, penjualan per jam), `GET /reports/sales?from&to&groupBy=day|hour|product|category|cashier|payment&outletId`, `GET /reports/sales/export` (CSV), `GET /reports/refunds`.
- Tanggal `from`/`to` = tanggal lokal outlet (YYYY-MM-DD, inklusif, maks. 366 hari). Hari dan jam mengikuti zona waktu tiap outlet (`AT TIME ZONE outlet.timezone`).
- Definisi: penjualan bruto = order COMPLETED + REFUNDED (tanggal order); refund dikurangkan pada tanggal refund terjadi; neto = bruto - refund (sama dengan ringkasan shift). Laporan per produk/kategori/kasir/metode bayar hanya menghitung order COMPLETED (yang di-refund tidak ikut), jadi refund=0 di sana.
- Penyimpangan dari PRD: tanpa tabel `daily_sales_summary`; semua dihitung langsung dari order/refund lewat raw SQL di `tenantTx` (RLS aktif) dengan indeks (tenant, outlet, occurred_at). Alasan: selalu konsisten dengan event sinkron yang telat, cukup cepat untuk skala UMKM. Bila nanti lambat, tambah agregat harian.
- Ekspor: CSV titik-koma + BOM (terbuka benar di Excel Indonesia), sel teks yang diawali `= + - @` diberi tanda petik (anti formula injection). Excel/PDF asli dan ekspor lewat job BullMQ belum.
- fe-pos: Beranda memuat ringkasan hari ini (neto, transaksi, rata-rata, perbandingan kemarin, grafik per jam, terlaris, outlet), halaman `/laporan` (preset/rentang kustom, outlet, 6 pengelompokan, grafik batang CSS, tabel refund, unduh CSV), menu Laporan di sidebar.
- Belum: laporan void (fitur void belum ada), laporan stok/kartu stok di web (data sudah ada di endpoint inventori), laporan shift gabungan, laporan di mobile (memang tidak dibutuhkan), verifikasi visual halaman di browser.
- Tes: `reports.e2e-spec.ts` (10): total, per hari (isi hari kosong), per jam, produk/kategori, kasir/metode, dashboard, refund, CSV, validasi + hak akses, isolasi tenant. Total 113 e2e; fe-pos 38 tes.

## Foto produk
- Backend: `POST /products/:id/image` (multipart field `image`, OWNER) dan `DELETE /products/:id/image`. Memakai `@nestjs/storage` (disk `photos`); tipe file dideteksi dari byte (jpeg/png/webp), maks 5 MiB, kunci file UUID acak, URL publik. File lama dihapus saat diganti; file baru dihapus bila update produk gagal. `UpdateProductDto.imageUrl` tetap ada (boleh null).
- Env: dev memakai disk lokal (`STORAGE_ROOT`, default `storage/`, di-gitignore) dan `APP_URL` untuk URL publik, disajikan di `/photos/:file`. Produksi: `STORAGE_DRIVER=s3` + `S3_PHOTOS_BUCKET` + `PHOTOS_CDN_URL` (+ `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`).
- fe-pos: kartu foto di halaman edit produk (pilih/ganti/hapus), thumbnail di daftar produk; field "Link foto" di form dihapus. Foto hanya bisa diunggah setelah produk tersimpan.
- mobile-pos: `SellableProduct.imageUrl`, `ProductPhoto` (cached_network_image, cache disk, fallback inisial) di grid kasir; tile grid lebih tinggi.
- Tes: `product-images.e2e-spec.ts` (7). Total 103 tes e2e lulus. fe-pos 34 tes, mobile 140 tes.
- Belum: diverifikasi visual di HP dengan foto sungguhan; kompres/resize sisi server belum ada.

## Idempotency-Key
Kode: `src/common/idempotency/` (modul + `PostgresIdempotencyStore`), paket `@nestjs/idempotency`. Kontrak di `docs/sync-contract.md` (bagian Idempotency-Key).
- Store di PostgreSQL (tabel `idempotency_key`, tanpa RLS karena scope tenant+user ada di dalam kunci), satu SQL atomik per operasi; lolos suite kontrak resmi `idempotencyStoreContract` (termasuk balapan serentak). Baris kedaluwarsa dibersihkan oportunistik tiap ~200 acquire. Jam = jam proses API.
- Wajib di `stock-ins`, `refund`, `receipts/send`; opsional (`@Idempotent()` di kelas) di controller katalog, staf, outlet, perangkat, bahan/resep, opname. TTL replay 48 jam.
- `AllExceptionsFilter` meneruskan kode `IDEMPOTENCY_*` apa adanya (kode stabil untuk klien).
- CORS mengekspos `Idempotent-Replayed` dan `Retry-After`.
- Antrean BullMQ punya prefix (`QUEUE_PREFIX`); tes e2e memakainya agar berkas tes paralel tidak saling mengambil job.
- **Belum:** `auth/*` dan `shifts` (shift lewat sinkron) tidak memakai header ini; klien fe-pos/mobile belum mengirim header (wajib untuk 3 endpoint di atas, jalankan `api:gen` ulang).

## Menjalankan lokal dan data uji (dicoba 2026-12-08)
- Backend: `npm run db:up` lalu `npm run start:dev` (port 3000). fe-pos: `npm run dev` (port 3001, `BACKEND_URL` di `.env.local`).
- HP Android lewat USB: `adb reverse tcp:3000 tcp:3000`, lalu di mobile-pos `flutter run -d <id> --flavor dev -t lib/main_dev.dart --dart-define=API_BASE_URL=http://localhost:3000`. **`--flavor dev` wajib**, tanpa itu Gradle membuat 3 APK dan Flutter gagal ("failed to produce an .apk"). Default `API_BASE_URL` Android = `10.0.2.2` (hanya emulator).
- Aktivasi perangkat di mobile memakai akun owner (bukan kasir); kasir login PIN sesudahnya. Perangkat didaftarkan oleh aplikasi sendiri, tidak perlu lewat web.
- Data uji di DB lokal: tenant "Kopi Demo", outlet "Kedai Demo", owner `owner@demo.pos.test`, kasir "Kasir Demo" (PIN login). 6 kategori, 12 produk (3 dengan varian Regular/Large), 6 grup modifier (19 opsi), 16 bahan beserta stok awal dan resep, pajak 11% eksklusif + service 5%, satu override harga outlet (Cappuccino Large 29.000). Dibuat lewat skrip API sementara (tidak ada di repo); jalankan ulang dari awal bila DB di-reset.
- Belum diuji di HP: tampilan modifier wajib dan nilai negatif (Porsi Nasi: Tanpa Nasi -3.000), serta pengurangan stok dari order asli HP.

## Tes
`test/*.e2e-spec.ts`: foundation, catalog, sync, inventory, payments, idempotency, product-images, reports. Dijalankan 2026-12-08: 113 tes lulus (`npm run test:e2e`, butuh `npm run db:up` untuk Postgres dan Redis). `payments` (18 tes) mencakup: refund (stok, kas shift, PIN salah, serentak, sinkron, resep berubah), QRIS (idempoten, webhook palsu/berulang/beda nominal, order QRIS diterima/ditolak), struk (antrean, token palsu, escape HTML). `inventory` mencakup: saldo, kartu stok, stok masuk bersamaan, penjualan + kirim ulang, resep varian, stok minus, order ditolak tidak mengurangi stok, opname (selisih, kunci, finalisasi balapan), isolasi tenant.

## Catatan keputusan dan penyimpangan dari PRD
- Tiga repo terpisah (be-pos, fe-pos, mobile-pos), bukan monorepo; lihat bagian Struktur repo.
- BullMQ/Redis dipasang di Tahap 5 (hanya antrean struk untuk saat ini).
- Migrasi terakhir: `idempotency` (20261209010000).
- `openapi.json` sudah diperbarui sampai Tahap 6 (laporan); fe-pos sudah `api:gen`, mobile-pos belum perlu (tidak memakai laporan).

## Log sesi
- 2026-12-02: Sesi sebelumnya hilang; progress dipulihkan dari git. Dibuat file ini.
- 2026-12-08: Tahap 4 Inventori dikerjakan (skema + migrasi + RLS, modul inventory, pengurangan stok di sync push, 13 tes e2e). Semua tes e2e lulus. Di-commit.
- 2026-12-08: Data uji diperluas (katalog, modifier, bahan, pajak). Mobile dijalankan di HP (flavor dev) dan fe-pos di port 3001. Dibuat `docs/alur-sistem-pos.pdf`. Tahap 1-4 di-push ke main.
- 2026-12-08: Tahap 5 dikerjakan: refund penuh + PIN manajer, QRIS (provider sandbox) + webhook, struk digital via BullMQ + halaman publik. 69 tes e2e lulus. Di-commit `d4c50fc`.
- 2026-12-08: Idempotency-Key diterapkan (store Postgres, wajib di stock-ins/refund/receipts send, opsional di endpoint tulis lain). 96 tes e2e lulus. Di-commit `d4c50fc`.
- 2026-12-08: Tahap 5 di mobile-pos: QRIS, refund (PIN manajer, online), kirim struk, kas shift memperhitungkan refund. Diuji terhadap backend lokal sungguhan lewat uji kontrak. Di-commit `0e44612` dan di-push.
- 2026-12-08: Tahap 5 di fe-pos: refund, kirim struk (Idempotency-Key), status Di-refund, ringkasan shift dengan refund. Typecheck/lint/32 tes/build lulus. Di-commit `c05b547` dan di-push.
- 2026-12-08: Redesign UI mobile-pos (tema, widget bersama, semua layar) + perbaikan tombol bawah tertimpa bar navigasi Android. 139 tes lulus. Belum di-commit.
- 2026-12-08: Bug mobile: tombol back Android saat dialog Kas masuk terbuka memicu 'TextEditingController was used after being disposed' dan merusak header (cari + gear hilang). Penyebab: controller dibuang pemanggil begitu showDialog selesai, padahal dialog masih beranimasi tutup. Diperbaiki dengan dialog stateful yang memegang controllernya (kas masuk/keluar dan edit baris keranjang) + tes regresi `cash_movement_dialog_test`. 140 tes lulus; diulang di HP tanpa error. Belum di-commit.
- 2026-12-08: Foto produk (backend upload via @nestjs/storage, fe-pos kartu foto, mobile grid dengan cache). 103 e2e / 34 fe / 140 mobile lulus. Belum di-commit.
- 2026-12-08: Tahap 6 Laporan: backend (dashboard, penjualan 6 pengelompokan, refund, CSV; 10 tes e2e, total 113) dan fe-pos (dashboard di Beranda, halaman /laporan, 38 tes, build lulus). Belum di-commit.
- 2026-12-26: Tahap 6 di-commit dan di-push (be-pos `47f56e0`, fe-pos `aca2a1c`). Catatan "belum di-commit" pada redesign mobile, perbaikan dialog, dan foto produk sudah usang: semuanya sudah di-push (mobile `232f773`, `58da622`; be/fe `f117c98`, `fb799d9`). Backend dan fe-pos dijalankan lokal (perlu Docker aktif). Halaman `/laporan` belum dilihat di browser. Berikutnya: verifikasi visual Laporan, lalu Tahap 7.
- 2026-12-26: Mobile: kirim struk ke nomor HP kini membuka WhatsApp lewat wa.me (`url_launcher`), teks struk disusun dari DB lokal (`lib/features/receipt/receipt_text.dart`), bisa tanpa sinkron; email tetap lewat server (masih hanya log). analyze bersih, semua tes lulus, dipasang ke HP. Di-push (mobile `7a15cfe`). Web (fe-pos) masih lewat server.
- 2026-12-26: Stok di klien. be-pos: `GET /stocks/product-status`, `PUT /products/:id/availability` (semua peran), perbaikan `setOutletPrices` (hapus lunak agar penghapusan sampai ke perangkat); 115 e2e lulus, `openapi.json` diekspor. fe-pos: halaman `/stok` (saldo, saringan menipis/minus, stok masuk); typecheck/lint/40 tes/build lulus, belum dilihat di browser. mobile-pos: label Menipis/Stok habis (hanya peringatan, di memori, butuh online), tekan lama produk = tandai habis / tersedia lagi (butuh online); perbaikan bug lama tiga stream drift berbagi `SELECT 1` sehingga grid tidak diperbarui; analyze bersih, 145 tes lulus. Di-push (mobile `7a15cfe`, fe-pos `7d40c8c`, be-pos commit "Status stok produk & tandai habis"). Belum ada: UI bahan baku & resep, opname, kartu stok di web.
- 2026-12-26: Data demo diturunkan lewat opname untuk menguji label (Croissant 0, Roti Tawar 8, Matcha Bubuk 10 gram); kembalikan dengan stok masuk +20, +32, +490.
