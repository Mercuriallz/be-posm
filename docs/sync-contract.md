# Kontrak sinkron & transaksi (Tahap 3)

Sumber kebenaran skema: `openapi.json` (`npm run openapi:export`). Dokumen ini hanya merangkum aturan yang tidak
terbaca dari skema. Uang selalu integer rupiah. Waktu ISO-8601 UTC.

## Alur perangkat
1. Owner/manajer login (`POST /auth/login`), pilih outlet, `POST /devices/register {outletId, name}` -> `device.id`, `device.code`.
2. `GET /sync/bootstrap?outletId=` -> snapshot + `cursor`. Simpan staf (dengan `pinHash` argon2id) untuk login PIN.
3. Kasir login: `POST /auth/pin-login {deviceId, userId, pin}` -> token (terikat perangkat). 5 percobaan/menit/IP.
4. Berkala: `GET /sync/pull?outletId=&cursor=` -> `{changes, nextCursor, hasMore}`; ulangi selama `hasMore`.
   - `changes[]`: `{entity, op: upsert|delete, seq, data}`. `delete` hanya berisi `{id}`. Terapkan sesuai urutan `seq`.
   - Entitas: outlet, staff, category, product, variant, modifierGroup, modifierOption, productModifierGroup, outletPrice.
   - Upsert idempoten (boleh menerima baris yang sama dua kali, mis. bootstrap lalu pull).
5. Transaksi disimpan lokal dulu (outbox), lalu `POST /sync/push {deviceId, events[<=100]}`.

## Event push (`type` -> payload `...Payload` di OpenAPI)
`shift.opened`, `shift.closed`, `cash.moved`, `order.completed`, `order.refunded`. Tiap event: `{id (UUID v7 dari perangkat), type, payload, occurredAt}`.

Respons per event, urutan sama dengan permintaan: `accepted` | `already_processed` | `rejected` + `reason`, `message`.
- Kirim ulang event yang sama selalu aman (`already_processed`). Hapus dari outbox untuk ketiga status;
  `rejected` sudah tersimpan di server (karantina) dan tampil ke owner lewat `GET /sync/rejected`.
- Kode `reason`: PAYLOAD_INVALID, TOTAL_MISMATCH, PAYMENT_MISMATCH, PRODUCT_UNKNOWN, DUPLICATE_RECEIPT,
  SHIFT_NOT_FOUND, SHIFT_ALREADY_CLOSED, DUPLICATE, INTERNAL_ERROR, QRIS_NOT_CONFIRMED, QRIS_ALREADY_USED,
  ORDER_NOT_FOUND, ORDER_NOT_REFUNDABLE, OUTLET_MISMATCH, APPROVER_INVALID.
- Dalam satu batch server mengurutkan: `shift.opened` dulu, `shift.closed` terakhir; `order.refunded` ikut urutan waktu setelah `order.completed`-nya. Antar-batch tetap kirim FIFO.

## Aturan angka `order.completed` (server memeriksa konsistensi, tidak menghitung ulang pajak/service)
- `item.unitPrice` = harga satuan akhir (varian + modifier). `item.lineTotal = unitPrice*qty - discount`.
- `subtotal = sum(unitPrice*qty)` (bruto). `discountTotal` = diskon baris + diskon transaksi (>= jumlah diskon baris).
- `total = subtotal - discountTotal + serviceTotal + (taxInclusive ? 0 : taxTotal) + roundingTotal`.
- `sum(payments.amount) = total`. `amount` = bagian yang menutup tagihan (tanpa kembalian);
  tunai: `cashReceived >= amount`, `changeGiven = cashReceived - amount`.
- Harga/nama di order adalah snapshot perangkat. Produk yang sudah dihapus di server tetap diterima.
- `receiptNo` unik per usaha, format `{kodeOutlet}-{kodePerangkat}-{urutan}` dibuat di perangkat.

## Shift & kas
- Shift dibuka/ditutup lewat event. `closingCash` = uang yang dihitung kasir.
- `GET /shifts/:id/summary` menghitung dari order/kas yang masuk: `cash.expected = opening + penjualan tunai + kas masuk - kas keluar`,
  `cash.difference = counted - expected`.

## Pembayaran non-tunai (Tahap 5)
- **QRIS** butuh koneksi. `POST /payments/qris {id, outletId, amount}` (id = UUID v7 dari perangkat; kirim ulang id yang sama
  mengembalikan tagihan yang sama) -> `{id, status, qrString, expiresAt}`. Render `qrString` sebagai QR, lalu polling
  `GET /payments/:id/status` tiap 2-3 detik sampai `PAID` atau `EXPIRED` (kedaluwarsa 15 menit). Status `PAID` datang dari webhook gateway
  (`POST /webhooks/payment-gateway`, bertanda tangan, idempoten), bukan dari klaim perangkat.
- Di `order.completed`, pembayaran QRIS wajib membawa `qrisIntentId` (tagihan `PAID`, nominal = `amount`, belum dipakai order lain);
  jika tidak, event `rejected` (`QRIS_NOT_CONFIRMED` / `QRIS_ALREADY_USED`) dan masuk karantina. Uang tetap tercatat untuk ditelusuri owner.
- CARD (EDC) / OTHER: isi `reference` dengan nomor approval. Tidak ada verifikasi server.
- Provider saat ini **sandbox** (tanpa uang sungguhan): `POST /payments/:id/sandbox-pay` melunasi tagihan untuk pengembangan
  (404 di produksi). Gateway sungguhan (Midtrans/Xendit) tinggal menambah satu implementasi `PaymentProvider`.

## Refund (Tahap 5)
- Refund **penuh** satu order; refund sebagian belum ada. Wajib alasan dan penyetuju owner/manajer.
- Online: `POST /orders/:id/refund {approverId, pin, reason, shiftId?}` (kasir/manajer/owner boleh meminta; PIN penyetuju diperiksa server,
  10 percobaan/menit). Offline: event `order.refunded {refundId, orderId, shiftId?, approvedById, reason, occurredAt}`; PIN diverifikasi
  di perangkat (hash PIN dari bootstrap), server hanya memeriksa bahwa `approvedById` owner/manajer outlet.
- Hasil: `order.status = REFUNDED`, stok dikembalikan persis sebesar yang dulu dipotong (movement `REFUND`), `refund` tercatat.
- Kas: uang tunai yang dikembalikan = jumlah pembayaran CASH order asal, dikurangkan dari `cash.expected` shift tempat refund
  dibayarkan (`shiftId` di refund), bukan shift penjualan. QRIS/kartu **tidak** dikembalikan otomatis lewat gateway; pengembalian dana
  dilakukan manual oleh merchant.
- Saat ini hanya manajer yang bisa menjadi penyetuju: owner tidak bisa diberi PIN lewat `/staff/:id/reset-pin`.

## Struk digital (Tahap 5)
- `POST /receipts/:orderId/send {target}`: email atau nomor HP (-> WhatsApp). Diantrekan (BullMQ, 5 percobaan, backoff eksponensial); respons `202`
  berisi `url` struk publik. `GET /r/:token` (di luar `/api/v1`) menampilkan struk sebagai HTML tanpa login.
- Penyedia pesan saat ini hanya mencatat ke log (`ConsoleMessageProvider`); belum terhubung ke WhatsApp/email sungguhan.

## Idempotency-Key (request REST)
- Header `Idempotency-Key` (1-255 karakter ASCII, disarankan UUID). **Wajib** pada `POST /stock-ins`, `POST /orders/:id/refund`,
  `POST /receipts/:orderId/send` (tanpa itu `400 IDEMPOTENCY_KEY_REQUIRED`). **Opsional** pada endpoint tulis katalog, outlet, staf,
  perangkat, bahan/resep, dan opname.
- Kunci dibatasi per tenant + pengguna. Perilaku untuk kunci yang sama:
  - sudah selesai dan isi sama: respons pertama (status + body) diputar ulang dengan header `Idempotent-Replayed: true`, handler tidak jalan lagi;
  - isi atau URL berbeda: `422 IDEMPOTENCY_KEY_REUSED`;
  - masih diproses: `409 IDEMPOTENCY_KEY_IN_USE` + `Retry-After` (coba lagi dengan kunci yang sama);
  - error 5xx tidak disimpan (kunci dilepas, boleh diulang); respons sukses dan error 4xx disimpan 48 jam.
- Kirim ulang karena timeout **harus memakai kunci yang sama**; aksi baru memakai kunci baru. Jangan pakai satu kunci untuk dua aksi.
- Jalur yang sudah idempoten dengan cara lain dan tidak butuh header: `POST /sync/push` (id event), `POST /payments/qris` (id dari perangkat),
  webhook gateway.

## Belum ada (tahap berikutnya)
Void sebelum bayar (butuh open bill), refund sebagian, pelanggan, cetak struk fisik/tiket dapur.
