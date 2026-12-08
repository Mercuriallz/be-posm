# PRD Backend — POS SaaS (NestJS)

Dec 2, 2026 · @Ramanda Dio

## Ringkasan dan stack

Backend adalah satu layanan NestJS (monolit modular) yang melayani tiga klien: aplikasi kasir Flutter, dashboard merchant, dan back-office admin (Next.js). Karena dikerjakan solo, prioritasnya adalah kesederhanaan: satu repo, satu database, satu deployment.

Dokumen ini adalah turunan teknis dari PRD MVP utama. Kode kebutuhan (FR-xx) merujuk ke PRD tersebut.

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| Framework | NestJS (TypeScript) | Modular, DI bawaan, cocok untuk monolit yang rapi |
| Database | PostgreSQL | Relasional, transaksi kuat, JSONB untuk data fleksibel |
| ORM | Prisma | Skema deklaratif, migrasi mudah, type-safe |
| Cache & antrean | Redis + BullMQ | Job latar belakang (WA, email, laporan, webhook) |
| Penyimpanan file | Object storage kompatibel S3 | Foto produk, logo struk, ekspor laporan |
| Dokumentasi API | OpenAPI via `@nestjs/swagger` | Sumber untuk generate client web (TypeScript) dan Flutter (Dart) |
| Validasi | `class-validator` + `class-transformer` | Standar NestJS |
| Autentikasi | JWT access token + refresh token | Dipakai web dan mobile |
| Monorepo | pnpm workspace atau Turborepo | Backend dan web dalam satu repo; Flutter di repo/folder terpisah |

**Di luar scope backend MVP:** microservices, GraphQL, real-time websocket (kecuali dibutuhkan untuk status QRIS; polling cukup di awal), integrasi ojol, dan akuntansi lengkap.

## Arsitektur

Satu aplikasi NestJS dengan modul per domain. API dan worker job dijalankan dari image yang sama dengan entrypoint berbeda.

&#91;embedded content: arsitektur backend · 8 modul NestJS, 4 dependensi\]

Modul hanya saling memanggil lewat service yang diekspor, tidak mengakses tabel modul lain secara langsung. Dengan begitu, modul bisa dipecah jadi layanan terpisah nanti jika perlu.

**Struktur repo (usulan):**

```
pos/
  apps/
    api/            # NestJS
      src/
        common/     # guard, decorator, filter error, prisma extension
        modules/
          auth/  tenant/  catalog/  inventory/
          sync/  orders/  reports/  billing/  notify/  admin/
        worker.ts   # entrypoint BullMQ
      prisma/       # schema.prisma, migrations, seed
    web/            # Next.js (lihat PRD Web)
  packages/
    api-client/     # client TypeScript hasil generate dari OpenAPI
    shared/         # konstanta, kode error, enum bersama
mobile/             # Flutter (repo/folder terpisah, lihat PRD Mobile)
```

## Data dan multi-tenancy

Semua merchant berbagi satu database dan satu skema. Isolasi dijaga dengan kolom `tenant_id` di setiap tabel bisnis, yang wajib difilter di setiap query.

**Strategi isolasi tenant (dua lapis):**

1. **Lapis aplikasi:** `tenant_id` diambil dari JWT (bukan dari body/query), lalu disuntikkan otomatis ke setiap query lewat Prisma Client Extension. Tidak ada service yang menulis filter tenant secara manual.
2. **Lapis database:** Row Level Security (RLS) PostgreSQL sebagai jaring pengaman; koneksi men-set `app.tenant_id` per request.

**Konvensi tabel:**

- Primary key **UUID v7**, boleh dibuat oleh klien (penting untuk sinkron offline).
- Kolom standar: `id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at` (soft delete), `version` (integer, naik setiap update).
- Uang disimpan sebagai **integer rupiah** (`BIGINT`), bukan float.
- Waktu disimpan dalam UTC; zona waktu outlet disimpan di tabel `outlet`.
- Tabel log (`stock_movement`, `audit_log`, `payment`) bersifat append-only: tidak pernah di-update.

**Kelompok tabel inti:**

| Kelompok | Tabel |
| --- | --- |
| Tenant & akses | `tenant`, `outlet`, `user`, `user_outlet_role`, `device`, `refresh_token` |
| Langganan | `plan`, `subscription`, `invoice`, `feature_flag` |
| Katalog | `category`, `product`, `variant`, `modifier_group`, `modifier_option`, `product_modifier_group`, `outlet_price`, `tax_setting` |
| Inventori | `ingredient`, `recipe_item`, `stock`, `stock_movement`, `stock_opname`, `stock_opname_item` |
| Penjualan | `shift`, `cash_movement`, `order`, `order_item`, `order_item_modifier`, `payment`, `refund` |
| Pelanggan & audit | `customer`, `audit_log` |
| Sinkron | `sync_cursor` (per perangkat), `idempotency_key` |

**Aturan stok:** stok tidak pernah ditulis langsung. Setiap perubahan membuat baris `stock_movement` (tipe: sale, refund, purchase, opname\_adjust, waste), lalu saldo `stock` diperbarui dalam transaksi database yang sama.

## Daftar API

Semua endpoint memakai REST di bawah prefix `/api/v1`, dengan respons JSON dan paginasi berbasis cursor untuk daftar panjang. Endpoint `/admin/*` hanya untuk peran admin platform.

| Modul | Endpoint utama | Dipakai oleh | FR |
| --- | --- | --- | --- |
| Auth | `POST /auth/register`, `/auth/otp/send`, `/auth/otp/verify`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `POST /auth/pin-login` (kasir di perangkat terdaftar) | Web, mobile | FR-01, FR-51 |
| Tenant & outlet | `GET/PATCH /tenant`, `CRUD /outlets`, `PATCH /outlets/:id/settings` (pajak, service, struk) | Web | FR-13, FR-14, FR-82 |
| Staf & peran | `CRUD /staff`, `PUT /staff/:id/roles`, `POST /staff/:id/reset-pin` | Web | FR-51 |
| Perangkat | `POST /devices/register`, `GET /devices`, `DELETE /devices/:id` | Mobile, web | FR-80 |
| Katalog | `CRUD /categories`, `/products`, `/products/:id/variants`, `/modifier-groups`, `PUT /products/:id/outlet-prices`, `POST /products/import` | Web | FR-10 sampai FR-15 |
| Inventori | `CRUD /ingredients`, `PUT /products/:id/recipe`, `GET /stocks`, `POST /stock-ins`, `CRUD /stock-opnames`, `POST /stock-opnames/:id/finalize`, `GET /stock-movements` | Web, mobile (baca) | FR-40 sampai FR-45 |
| Sinkron | `GET /sync/bootstrap`, `GET /sync/pull?cursor=`, `POST /sync/push` | Mobile | Bagian sinkron |
| Order & pembayaran | `GET /orders`, `GET /orders/:id`, `POST /orders/:id/refund`, `POST /payments/qris` (buat QR), `GET /payments/:id/status` | Mobile, web | FR-20 sampai FR-28 |
| Shift & kas | `GET /shifts`, `GET /shifts/:id/summary` (buka/tutup shift lewat sinkron) | Web, mobile | FR-30 sampai FR-32 |
| Pelanggan | `CRUD /customers`, `GET /customers/:id/orders` | Web, mobile | FR-50 |
| Struk digital | `POST /receipts/:orderId/send` (WhatsApp/email), `GET /r/:token` (struk publik) | Mobile, publik | FR-24 |
| Laporan | `GET /reports/dashboard`, `/reports/sales?groupBy=product\|category\|cashier\|payment\|hour`, `/reports/shifts`, `/reports/voids`, `/reports/stock`, `POST /reports/export` | Web | FR-60 sampai FR-64 |
| Langganan | `GET /billing/plans`, `GET /billing/subscription`, `POST /billing/checkout`, `GET /billing/invoices` | Web | FR-02, FR-03 |
| Webhook | `POST /webhooks/payment-gateway` | Payment gateway | FR-03, FR-23 |
| Admin platform | `GET /admin/tenants`, `PATCH /admin/tenants/:id/subscription`, `CRUD /admin/plans`, `GET /admin/audit` | Back-office | FR-70 sampai FR-72 |

**Konvensi umum:**

- Error memakai format seragam: `{ code, message, details }`, dengan `code` stabil (misal `STOCK_NOT_ENOUGH`, `SUBSCRIPTION_LOCKED`).
- Setiap request tulis dari klien menerima header `Idempotency-Key`.
- Otorisasi per endpoint lewat decorator `@Roles()` dan `@Feature()` (cek paket langganan).

## Sinkron offline

Prinsipnya: **server adalah sumber kebenaran untuk master data, perangkat kasir adalah sumber kebenaran untuk transaksi yang dibuatnya.** Dengan begitu, konflik hampir tidak terjadi.

**Arah data:**

| Arah | Data | Endpoint |
| --- | --- | --- |
| Server → perangkat (pull) | Produk, varian, modifier, harga outlet, kategori, pajak, staf & PIN hash, pelanggan, saldo stok (informasi), pengaturan struk | `GET /sync/bootstrap` (pertama kali), lalu `GET /sync/pull?cursor=` |
| Perangkat → server (push) | Shift, kas masuk/keluar, order + item + pembayaran, void/refund, pelanggan baru | `POST /sync/push` |

**Kontrak pull:**

- Server menyimpan nomor urut perubahan global per tenant (`change_seq`), naik setiap kali master data berubah.
- Perangkat mengirim `cursor` terakhir; server mengembalikan semua baris yang berubah sesudahnya (termasuk yang dihapus/`deleted_at`), maksimal 500 baris per halaman, plus `next_cursor` dan `has_more`.

**Kontrak push:**

- Perangkat mengirim batch event (maksimal 100), masing-masing berisi `id` (UUID v7 dari perangkat), `type` (misal `order.completed`, `shift.closed`), `payload`, `device_id`, dan `occurred_at`.
- Server memproses setiap event dalam transaksi database: simpan order, buat `stock_movement`, perbarui saldo stok.
- **Idempoten:** event dengan `id` yang sudah pernah diproses dibalas `already_processed`, tidak diproses ulang. Ini mencegah order dobel saat perangkat mengirim ulang.
- Respons per event: `accepted`, `already_processed`, atau `rejected` + alasan.

**Aturan konflik dan kasus khusus:**

- Harga di order memakai harga saat transaksi di perangkat (snapshot), bukan harga server terbaru.
- Stok **boleh minus** jika penjualan offline melebihi stok server; ditandai di laporan agar manajer mengecek.
- Nomor struk dibuat di perangkat dengan format `{kode_outlet}-{kode_perangkat}-{urutan}`, sehingga unik tanpa koordinasi server.
- Event yang `rejected` (misal produk sudah dihapus) tetap disimpan di tabel karantina agar tidak ada transaksi yang hilang, lalu ditampilkan ke owner.
- Perangkat yang offline lebih dari batas waktu tertentu (usulan: 72 jam) diminta melakukan bootstrap ulang setelah push selesai.

**QRIS:** membutuhkan koneksi. Perangkat memanggil `POST /payments/qris`, lalu melakukan polling `GET /payments/:id/status` setiap 2–3 detik sampai lunas atau kedaluwarsa. Status lunas juga dikonfirmasi lewat webhook payment gateway.

## Integrasi, job, dan keamanan

Semua integrasi eksternal dibungkus di balik interface (adapter), sehingga penyedia bisa diganti tanpa mengubah logika bisnis.

**Integrasi:**

| Integrasi | Interface | Catatan |
| --- | --- | --- |
| Payment gateway (Midtrans/Xendit, pilih satu) | `PaymentProvider`: `createQris()`, `getStatus()`, `createInvoice()`, `verifyWebhook()` | Verifikasi signature webhook wajib; webhook diproses idempoten |
| WhatsApp/SMS | `MessageProvider`: `sendOtp()`, `sendReceipt()` | Untuk development pakai provider "console" yang hanya mencetak ke log |
| Email | `MailProvider` | Struk, tagihan, ringkasan shift |
| Object storage | `StorageProvider` | Upload via presigned URL langsung dari klien |

**Background job (BullMQ):**

- `send-otp`, `send-receipt`, `send-shift-summary`
- `process-payment-webhook`
- `export-report` (buat file Excel/PDF, simpan di storage, kirim link)
- `subscription-check` (cron harian: kirim notifikasi H-3, pindahkan status ke masa tenggang atau terkunci)
- `low-stock-alert` (P1)

**Keamanan:**

- Password di-hash dengan argon2; PIN kasir 4–6 digit di-hash dan hanya berlaku di perangkat yang sudah terdaftar.
- Access token berumur pendek (15 menit), refresh token panjang dan dirotasi setiap dipakai; bisa dicabut per perangkat.
- Rate limit di endpoint auth dan OTP (`@nestjs/throttler`).
- Semua aksi sensitif (void, refund, diskon manual, ubah harga, ubah peran) masuk `audit_log`, termasuk user yang menyetujui.
- Guard global: `JwtAuthGuard` → `TenantGuard` → `RolesGuard` → `SubscriptionGuard` (blokir tulis jika langganan terkunci, kecuali endpoint billing).
- CORS hanya untuk domain dashboard; secret disimpan di environment variable, tidak di repo.

## Non-fungsional, deployment, dan testing

Untuk solo developer, pilih infrastruktur terkelola (managed) agar waktu tidak habis untuk mengurus server.

| Area | Target / pilihan |
| --- | --- |
| Performa | P95 < 300 ms untuk endpoint baca biasa; `POST /sync/push` 100 event < 2 detik |
| Laporan | Dashboard harian < 3 detik; laporan berat dihitung dari tabel agregat harian (`daily_sales_summary`) yang diperbarui saat event masuk |
| Ketersediaan | 99,5% per bulan; kasir tetap jalan saat server down berkat mode offline |
| Deployment | Docker image; layanan app (API + worker) di platform container terkelola, PostgreSQL & Redis terkelola |
| Lingkungan | `local` (Docker Compose), `staging`, `production` |
| CI/CD | GitHub Actions: lint, test, build image, migrasi Prisma, deploy otomatis ke staging; production lewat tag rilis |
| Backup | Backup database otomatis harian, retensi 30 hari; uji restore minimal sekali sebelum rilis |
| Observabilitas | Log terstruktur (pino), error tracking (misal Sentry), health check `/health` |

**Strategi testing (fokus pada yang paling berisiko):**

- **Unit test** untuk kalkulasi transaksi: subtotal, diskon, pajak, service charge, pembulatan, split payment, refund. Ini wajib, karena kesalahan uang paling merusak kepercayaan.
- **Integration test** (dengan database PostgreSQL sungguhan via Testcontainers) untuk sinkron push: event dobel, urutan acak, stok minus, produk terhapus.
- **Test isolasi tenant:** setiap endpoint diuji bahwa tenant A tidak bisa membaca data tenant B.
- **E2E** untuk alur utama: daftar → buat produk → push order → laporan muncul.
- Data seed untuk tiga vertikal (kafe, toko, salon) agar mudah demo dan testing.

## Rencana kerja

Backend dikerjakan bertahap, berselang-seling dengan mobile dan web: setiap milestone backend langsung dipakai oleh klien agar kontrak API teruji sejak awal.

1. **Fondasi:** setup monorepo, NestJS, Prisma, Docker Compose, CI; modul auth (register, OTP, login, refresh); tenant, outlet, staf; guard tenant + RLS; OpenAPI + generate client.
2. **Katalog:** kategori, produk, varian, modifier, harga outlet, pajak; upload gambar.
3. **Sinkron & transaksi:** registrasi perangkat, PIN login, bootstrap/pull/push, order, pembayaran tunai, shift & kas. *Di titik ini aplikasi kasir Flutter sudah bisa dipakai end-to-end.*
4. **Inventori:** bahan baku, resep, stock movement, stok masuk, opname.
5. **Pembayaran & struk:** QRIS via payment gateway + webhook, refund/void dengan PIN manajer, struk digital WhatsApp/email.
6. **Laporan:** tabel agregat, endpoint dashboard dan laporan, ekspor Excel/PDF.
7. **Langganan & admin:** paket, checkout, webhook tagihan, cron status langganan, feature flag, endpoint `/admin`.
8. **Pengerasan:** audit log lengkap, rate limit, test isolasi tenant, backup & monitoring, staging untuk pilot.

**Definisi selesai per milestone:** endpoint terdokumentasi di OpenAPI, ada test untuk logika uang/stok, dan sudah dipakai oleh minimal satu klien (web atau mobile).
