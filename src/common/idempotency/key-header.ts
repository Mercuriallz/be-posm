/** Dokumentasi OpenAPI untuk header wajib pada endpoint yang memindahkan uang/stok atau mengirim pesan. */
export const KEY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  description:
    'Kunci unik per aksi (UUID, 1-255 karakter ASCII). Kirim ulang dengan kunci dan isi yang sama mengembalikan respons pertama ' +
    '(header `Idempotent-Replayed: true`) tanpa menjalankan ulang. Kunci sama dengan isi berbeda = 422; sedang diproses = 409 + Retry-After.',
} as const;
