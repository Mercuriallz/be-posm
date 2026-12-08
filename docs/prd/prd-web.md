# PRD Web — Dashboard Merchant & Back-office (Next.js)

Dec 2, 2026 · @Ramanda Dio

## Ringkasan dan stack

Satu aplikasi Next.js melayani dua area: **dashboard merchant** (owner dan manajer outlet) dan **back-office admin** (tim internal). Keduanya memakai backend NestJS yang sama lewat client API hasil generate OpenAPI. Kasir tidak memakai web; transaksi hanya dari aplikasi Flutter.

| Lapisan | Pilihan | Catatan |
| --- | --- | --- |
| Framework | Next.js (App Router) + React + TypeScript | Server Components untuk halaman data, Client Components untuk form dan tabel interaktif |
| Styling | Tailwind CSS | Ditambah design token (warna, radius, spacing) di konfigurasi Tailwind |
| Komponen UI | shadcn/ui (Radix UI) | Komponen disalin ke repo, mudah dikustom |
| Data fetching | TanStack Query | Cache, refetch, optimistic update untuk CRUD |
| Client API | `packages/api-client` (generate dari OpenAPI) | Tipe request/response selalu sama dengan backend |
| Form & validasi | React Hook Form + Zod | Skema Zod dipakai ulang untuk validasi |
| Tabel | TanStack Table | Sorting, filter, paginasi server-side |
| Grafik | Recharts | Grafik dashboard dan laporan |
| Tanggal & angka | date-fns + `Intl.NumberFormat('id-ID')` | Format rupiah dan zona waktu outlet |

**Bukan scope web MVP:** layar kasir/POS di browser, toko online pelanggan, aplikasi owner native, dan multi-bahasa.

## Peta halaman

&#91;embedded content: peta halaman web · 7 menu merchant, area publik, back-office\]

Manajer outlet melihat menu yang sama tanpa Pengaturan, dan datanya dibatasi pada outlet yang ditugaskan.

## Halaman dan fitur

Akses halaman mengikuti peran: **O** = owner, **M** = manajer outlet (hanya outlet yang ditugaskan), **A** = admin platform. Kode FR merujuk ke PRD MVP utama.

### Publik dan onboarding

| Halaman | Route | Isi | FR |
| --- | --- | --- | --- |
| Daftar | `/daftar` | Nomor HP/email, OTP, nama usaha, jenis usaha (F&B/retail/jasa), outlet pertama | FR-01 |
| Masuk | `/masuk` | Login email/HP + password, lupa password via OTP | — |
| Wizard setup | `/setup` | Checklist: tambah produk (manual/impor/contoh), atur pajak, undang staf, unduh aplikasi kasir, transaksi pertama | FR-04, FR-15 |
| Struk publik | `/r/[token]` | Struk digital yang dibuka pelanggan dari link WhatsApp | FR-24 |

### Dashboard merchant

| Halaman | Route | Isi | Peran | FR |
| --- | --- | --- | --- | --- |
| Beranda | `/` | Penjualan hari ini, jumlah transaksi, rata-rata per transaksi, produk terlaris, grafik per jam, perbandingan outlet, pemilih outlet & tanggal | O, M | FR-60 |
| Produk | `/produk`, `/produk/[id]` | Daftar dengan filter kategori/status; form produk dengan varian, modifier, harga per outlet, resep, SKU/barcode, foto | O, M (lihat) | FR-10 sampai FR-13, FR-41 |
| Kategori & modifier | `/produk/kategori`, `/produk/modifier` | Kelola kategori dan grup modifier | O | FR-12 |
| Impor produk | `/produk/impor` | Unggah Excel/CSV, pratinjau, laporan baris gagal | O | FR-15 |
| Stok | `/stok` | Saldo per outlet, tanda stok minus/menipis, kartu stok per item | O, M | FR-40, FR-44, FR-45 |
| Bahan baku | `/stok/bahan` | Kelola bahan baku dan satuan | O, M | FR-41 |
| Stok masuk | `/stok/masuk` | Input penerimaan barang + harga beli | O, M | FR-42 |
| Stok opname | `/stok/opname` | Buat sesi opname, input stok fisik, lihat selisih, finalisasi | O, M | FR-43 |
| Transaksi | `/transaksi`, `/transaksi/[id]` | Riwayat order, detail item & pembayaran, kirim ulang struk, refund (dengan otorisasi) | O, M | FR-25 |
| Shift | `/shift` | Daftar shift per kasir, selisih kas, detail kas masuk/keluar | O, M | FR-30 sampai FR-32 |
| Laporan | `/laporan/*` | Penjualan (per produk, kategori, kasir, metode bayar, jam), void/refund, stok, laba kotor; ekspor Excel/PDF | O, M | FR-61 sampai FR-64 |
| Pelanggan | `/pelanggan` | Daftar pelanggan dan riwayat belanja | O, M | FR-50 |
| Staf | `/pengaturan/staf` | Undang staf, atur peran & outlet, reset PIN | O | FR-51 |
| Outlet | `/pengaturan/outlet` | Data outlet, pajak, service charge, zona waktu, kustomisasi struk | O | FR-13, FR-14, FR-82 |
| Perangkat | `/pengaturan/perangkat` | Perangkat kasir terdaftar, cabut akses | O | FR-80 |
| Langganan | `/pengaturan/langganan` | Paket aktif, sisa trial, pilih/upgrade paket, bayar, riwayat tagihan | O | FR-02, FR-03 |
| Log aktivitas | `/pengaturan/audit` | Jejak void, refund, diskon manual, ubah harga | O | FR-52 |

### Back-office admin

| Halaman | Route | Isi | FR |
| --- | --- | --- | --- |
| Merchant | `/admin/merchant`, `/admin/merchant/[id]` | Cari merchant, status langganan, outlet, perangkat, perpanjang/tangguhkan manual | FR-70 |
| Paket | `/admin/paket` | Kelola paket, harga, dan feature flag | FR-71 |
| Audit | `/admin/audit` | Log aksi admin, termasuk akses bantuan | FR-72 |

**Saat langganan terkunci:** semua halaman tetap bisa dibuka dalam mode baca, dengan banner di atas dan tombol menuju halaman langganan. Form tulis dinonaktifkan.

## Arsitektur frontend

Next.js berperan sebagai lapisan tampilan saja. Semua logika bisnis ada di backend, jadi web tidak mengakses database langsung.

**Routing (App Router, route groups):**

- `(auth)` — daftar, masuk, lupa password; layout tanpa sidebar.
- `(merchant)` — semua halaman dashboard; layout dengan sidebar, pemilih outlet, dan banner status langganan.
- `admin` — back-office; layout terpisah, hanya untuk peran admin.
- `r/[token]` — struk publik, tanpa login.

**Autentikasi:**

- Login lewat Route Handler Next.js (`/api/auth/*`) yang meneruskan ke backend. Access token dan refresh token disimpan di **cookie httpOnly**, tidak di localStorage.
- `middleware.ts` mengecek cookie: tanpa sesi diarahkan ke `/masuk`; peran non-admin yang membuka `/admin` diarahkan ke beranda.
- Request dari browser ke backend lewat proxy Next.js (BFF tipis), sehingga token tidak pernah terbaca JavaScript.
- Pengecekan peran di UI hanya untuk menyembunyikan menu; keputusan akses tetap di backend.

**Data dan state:**

- Halaman daftar & laporan: Server Component memuat data awal, lalu TanStack Query mengambil alih untuk filter, paginasi, dan refetch.
- Form: React Hook Form + Zod; setelah simpan, invalidasi query terkait.
- State global minimal: outlet aktif dan rentang tanggal disimpan di URL query (`?outlet=&from=&to=`) agar bisa dibagikan dan di-bookmark.
- Error backend (`{ code, message }`) dipetakan ke pesan Bahasa Indonesia di satu tempat.

**Struktur folder (usulan):**

```
apps/web/
  app/
    (auth)/masuk  daftar  lupa-password
    (merchant)/page.tsx  produk/  stok/  transaksi/  shift/
               laporan/  pelanggan/  pengaturan/
    admin/merchant  paket  audit
    r/[token]/
    api/auth/[...]/route.ts   # login, refresh, logout, proxy
  components/
    ui/          # shadcn/ui
    data-table/  charts/  forms/  layout/
  features/      # hooks & komponen per modul (produk, stok, laporan, ...)
  lib/           # api client, format rupiah, tanggal, mapping error
  middleware.ts
```

## Panduan UI/UX

Pengguna utamanya owner UMKM yang sering membuka dari HP dan tidak selalu melek teknologi. Jadi tampilan harus sederhana, berbahasa Indonesia sehari-hari, dan nyaman di layar kecil.

- **Mobile-first:** sidebar berubah jadi menu bawah atau drawer di layar kecil; tabel lebar berubah jadi daftar kartu.
- **Bahasa:** Bahasa Indonesia yang santai tapi jelas ("Tambah produk", bukan "Create product"). Istilah teknis dihindari.
- **Angka:** format `Rp 1.250.000`, tanggal `2 Des 2026`, jam sesuai zona waktu outlet.
- **Status kosong:** setiap halaman kosong memberi langkah berikutnya, misalnya "Belum ada produk — Tambah produk atau Impor dari Excel".
- **Konfirmasi aksi berbahaya:** hapus produk, refund, dan cabut perangkat memakai dialog konfirmasi dengan penjelasan dampaknya.
- **Umpan balik:** toast setelah simpan, skeleton saat memuat, pesan error yang menjelaskan apa yang harus dilakukan.
- **Aksesibilitas:** kontras cukup, navigasi keyboard di form dan tabel (komponen Radix sudah membantu), ukuran sentuh minimal 44 px.
- **Tema:** satu warna utama brand, mode terang dulu; mode gelap di fase berikutnya.

**Komponen bersama yang dibuat sekali, dipakai di banyak halaman:** `DataTable` (filter, sort, paginasi server-side), `MoneyInput`, `OutletPicker`, `DateRangePicker`, `StatCard`, `ChartCard`, `ConfirmDialog`, `EmptyState`, `PageHeader`, `SubscriptionBanner`.

## Non-fungsional dan testing

Target utamanya: dashboard tetap cepat saat dibuka dari HP dengan koneksi seluler biasa.

| Area | Target |
| --- | --- |
| Performa | LCP < 2,5 detik di 4G untuk beranda; JavaScript halaman awal sekecil mungkin (grafik dan editor dimuat dinamis) |
| Browser | Chrome, Safari, Edge, Firefox versi terbaru; Chrome Android dan Safari iOS |
| Responsif | Layak dipakai dari lebar 360 px |
| Keamanan | Token hanya di cookie httpOnly + `Secure` + `SameSite`; header keamanan (CSP, X-Frame-Options); tidak ada secret di bundle |
| Deployment | Vercel atau container yang sama dengan backend; preview deployment untuk setiap branch |
| Monitoring | Error tracking (Sentry) dan web analytics sederhana |

**Testing (secukupnya untuk solo developer):**

- **Unit test** (Vitest) untuk util: format rupiah, mapping error, skema Zod.
- **Komponen** (Testing Library) untuk `DataTable`, form produk dengan varian/modifier, dan `MoneyInput`.
- **E2E** (Playwright) untuk alur utama: daftar → setup → tambah produk → lihat laporan; login sebagai manajer tidak bisa buka halaman owner; langganan terkunci menampilkan mode baca.
- Tipe dari `api-client` menjadi pengaman utama: jika kontrak backend berubah, build web gagal.

## Rencana kerja

Web dibangun mengikuti milestone backend. Bagian katalog harus selesai lebih dulu, karena aplikasi kasir butuh produk untuk diuji.

1. **Kerangka:** setup Next.js + Tailwind + shadcn/ui di monorepo, layout merchant & admin, auth via cookie, middleware, `api-client`. *(Setelah backend milestone Fondasi.)*
2. **Onboarding & pengaturan:** daftar, wizard setup, outlet, staf, perangkat.
3. **Katalog:** produk, varian, modifier, kategori, harga per outlet, impor Excel. *(Bersamaan dengan backend Katalog; setelah ini mulai kerjakan aplikasi kasir.)*
4. **Transaksi & shift:** riwayat order, detail, kirim ulang struk, daftar shift.
5. **Inventori:** stok, bahan baku, resep di form produk, stok masuk, opname.
6. **Dashboard & laporan:** beranda, laporan penjualan, void/refund, stok, ekspor.
7. **Langganan & admin:** halaman langganan + checkout, banner status, back-office admin.
8. **Polesan:** status kosong, tampilan mobile, aksesibilitas, E2E test, siap pilot.
