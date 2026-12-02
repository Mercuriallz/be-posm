# be-pos — Backend POS SaaS (NestJS)

Turunan teknis dari PRD Backend. Repo ini hanya backend; dashboard di `fe-pos`, aplikasi kasir di `mobile-pos`.

## Mulai

```bash
cp .env.example .env        # lalu isi JWT_* dengan string acak >= 32 karakter
npm install
npm run db:up               # Postgres :5433, Redis :6380
npm run db:migrate
npm run start:dev           # http://localhost:3000  ·  docs: /docs  ·  health: /health
npm run test:e2e            # butuh Postgres berjalan
npm run openapi:export      # tulis openapi.json untuk generate client web/Flutter
```

OTP di development tidak dikirim ke mana pun: kodenya tercetak di log server (`ConsoleMessageProvider`).

## Multi-tenancy (dua lapis)

1. **Aplikasi:** `tenant_id` diambil dari JWT → `TenantInterceptor` menyimpannya di AsyncLocalStorage → `PrismaService.db` menyuntikkan filter tenant, filter soft delete, dan kenaikan `version` ke setiap query. Service tidak menulis filter tenant manual.
2. **Database:** Row Level Security (`FORCE`) dengan `app.tenant_id` yang di-set per transaksi. API terhubung sebagai role `pos_app` (bukan pemilik tabel, tanpa BYPASSRLS); migrasi memakai role `pos`.

Jalur tanpa tenant (login, refresh, registrasi, OTP) memakai `PrismaService.system`, yang membuka bypass RLS secara eksplisit. Jangan dipakai di endpoint tenant-scoped.

Aturan saat menambah tabel bisnis: tambahkan `tenant_id`, daftarkan di `MODELS` pada `prisma.service.ts`, dan tambahkan policy RLS di migrasinya.

## Yang sudah ada (milestone 1 Fondasi + 2 Katalog)

`/categories`, `/products` (+ varian, harga per outlet, modifier), `/modifier-groups` (+ opsi) — katalog, uang integer rupiah, SKU/barcode unik per tenant · `/api/v1/auth` (OTP, register, login, refresh dengan rotasi + deteksi reuse, logout, me) · `/tenant` · `/outlets` (+ settings) · `/staff` (+ roles, reset-pin) · guard JWT → tenant → peran · format error `{ code, message, details }` · OpenAPI di `/docs`.

Belum: upload gambar (presigned URL), impor Excel/CSV, `change_seq` untuk sinkron, PIN login & registrasi perangkat (milestone 3), `SubscriptionGuard` (milestone 7), audit log (milestone 8), BullMQ worker, `/admin`.
