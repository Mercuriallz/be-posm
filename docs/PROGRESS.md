# Progress Backend POS SaaS

> File ini adalah sumber konteks progress. Update setiap selesai satu tahap atau perubahan penting, dan sebelum sesi berakhir.
> Rujukan rencana: PRD Backend bagian "Rencana kerja" (8 tahap).
> PRD lengkap ada di `docs/prd/`: `prd-mvp.md` (kode FR-xx), `prd-backend.md`, `prd-mobile.md`, `prd-web.md`.

**Terakhir diperbarui:** 2026-12-08
**Posisi saat ini:** Tahap 1-4 selesai dan di-push ke main. Berikutnya: Tahap 5 (Pembayaran & struk). Ringkasan alur ada di `docs/alur-sistem-pos.pdf`.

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
| 5 | Pembayaran & struk: QRIS + webhook, refund/void PIN manajer, struk WA/email | Belum | Berikutnya. Butuh BullMQ/Redis. Refund harus memakai `StockLedgerService` (tipe REFUND) |
| 6 | Laporan: tabel agregat, dashboard, ekspor | Belum | |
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
- Belum: printer/struk/tiket dapur (milestone 6), open bill, riwayat/void/refund, QRIS, WA, stok & opname. Folder `features/customers`, `receipt`, `stock`, `history`, `payment` sudah ada tapi kemungkinan masih kerangka (belum diperiksa).
- Perhatian: `pubspec.yaml` punya dev dependency `floxy_flutter` dengan path lokal absolut (dari pesan commit); akan gagal di mesin lain.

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
- **Belum:** resep per modifier, tipe WASTE (enum ada, endpoint belum), REFUND (Tahap 5), saldo stok di sync pull/bootstrap (PRD: informasi saja), `Idempotency-Key` pada stok masuk (belum ada di seluruh backend), tes unit (`npm test` tidak punya file spec).

## Menjalankan lokal dan data uji (dicoba 2026-12-08)
- Backend: `npm run db:up` lalu `npm run start:dev` (port 3000). fe-pos: `npm run dev` (port 3001, `BACKEND_URL` di `.env.local`).
- HP Android lewat USB: `adb reverse tcp:3000 tcp:3000`, lalu di mobile-pos `flutter run -d <id> --flavor dev -t lib/main_dev.dart --dart-define=API_BASE_URL=http://localhost:3000`. **`--flavor dev` wajib**, tanpa itu Gradle membuat 3 APK dan Flutter gagal ("failed to produce an .apk"). Default `API_BASE_URL` Android = `10.0.2.2` (hanya emulator).
- Aktivasi perangkat di mobile memakai akun owner (bukan kasir); kasir login PIN sesudahnya. Perangkat didaftarkan oleh aplikasi sendiri, tidak perlu lewat web.
- Data uji di DB lokal: tenant "Kopi Demo", outlet "Kedai Demo", owner `owner@demo.pos.test`, kasir "Kasir Demo" (PIN login). 6 kategori, 12 produk (3 dengan varian Regular/Large), 6 grup modifier (19 opsi), 16 bahan beserta stok awal dan resep, pajak 11% eksklusif + service 5%, satu override harga outlet (Cappuccino Large 29.000). Dibuat lewat skrip API sementara (tidak ada di repo); jalankan ulang dari awal bila DB di-reset.
- Belum diuji di HP: tampilan modifier wajib dan nilai negatif (Porsi Nasi: Tanpa Nasi -3.000), serta pengurangan stok dari order asli HP.

## Tes
`test/*.e2e-spec.ts`: foundation, catalog, sync, inventory. Dijalankan 2026-12-08: 51 tes lulus (`npm run test:e2e`, butuh `npm run db:up`). `inventory` mencakup: saldo, kartu stok, stok masuk bersamaan, penjualan + kirim ulang, resep varian, stok minus, order ditolak tidak mengurangi stok, opname (selisih, kunci, finalisasi balapan), isolasi tenant.

## Catatan keputusan dan penyimpangan dari PRD
- Tiga repo terpisah (be-pos, fe-pos, mobile-pos), bukan monorepo; lihat bagian Struktur repo.
- BullMQ/Redis belum dipasang; ditunda sampai Tahap 5.
- Migrasi terakhir: `inventory` (20261208075139).
- `openapi.json` sudah diperbarui untuk Tahap 4; fe-pos/mobile-pos perlu `api:gen` ulang.

## Log sesi
- 2026-12-02: Sesi sebelumnya hilang; progress dipulihkan dari git. Dibuat file ini.
- 2026-12-08: Tahap 4 Inventori dikerjakan (skema + migrasi + RLS, modul inventory, pengurangan stok di sync push, 13 tes e2e). Semua tes e2e lulus. Belum di-commit.
- 2026-12-08: Data uji diperluas (katalog, modifier, bahan, pajak). Mobile dijalankan di HP (flavor dev) dan fe-pos di port 3001. Dibuat `docs/alur-sistem-pos.pdf`. Tahap 1-4 di-push ke main.
