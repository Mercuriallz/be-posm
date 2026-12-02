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
`shift.opened`, `shift.closed`, `cash.moved`, `order.completed`. Tiap event: `{id (UUID v7 dari perangkat), type, payload, occurredAt}`.

Respons per event, urutan sama dengan permintaan: `accepted` | `already_processed` | `rejected` + `reason`, `message`.
- Kirim ulang event yang sama selalu aman (`already_processed`). Hapus dari outbox untuk ketiga status;
  `rejected` sudah tersimpan di server (karantina) dan tampil ke owner lewat `GET /sync/rejected`.
- Kode `reason`: PAYLOAD_INVALID, TOTAL_MISMATCH, PAYMENT_MISMATCH, PRODUCT_UNKNOWN, DUPLICATE_RECEIPT,
  SHIFT_NOT_FOUND, SHIFT_ALREADY_CLOSED, DUPLICATE, INTERNAL_ERROR.
- Dalam satu batch server mengurutkan: `shift.opened` dulu, `shift.closed` terakhir. Antar-batch tetap kirim FIFO.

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

## Belum ada (tahap berikutnya)
Stok/inventori (Tahap 4), void/refund & QRIS (Tahap 5), pelanggan, struk digital.
