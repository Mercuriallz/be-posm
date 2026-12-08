import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { PrismaService } from '../../prisma/prisma.service.js';

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const ms = (n: number) => BigInt(Math.trunc(n));

/**
 * Penyimpanan Idempotency-Key di PostgreSQL (tahan restart dan dipakai bersama semua instance API).
 * Tiap operasi satu pernyataan SQL atomik; kunci/rekaman yang lewat `expires_at` dianggap tidak ada, dan pengambilalihannya
 * memeriksa ulang kedaluwarsa di klausa WHERE, jadi dari banyak percobaan serentak hanya satu yang menang.
 * Jam yang dipakai adalah jam proses API (selisih antar-instance sebatas selisih jam server).
 */
@Injectable()
export class PostgresIdempotencyStore implements IdempotencyStore {
  private ops = 0;

  constructor(
    private readonly prisma: PrismaService,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, fingerprint: string, lockTtl: number): Promise<IdempotencyAcquireResult> {
    void this.maybePrune();
    const h = hash(key);
    // Pengambilalihan bisa kalah balapan lalu baris langsung kedaluwarsa/hilang; ulangi sebentar sebelum menyerah.
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = Date.now();
      const won = await this.prisma.system.$queryRaw<unknown[]>`
        INSERT INTO idempotency_key (key_hash, key, fingerprint, owner, response, expires_at)
        VALUES (${h}, ${key}, ${fingerprint}, ${owner}, NULL, ${ms(now + lockTtl)})
        ON CONFLICT (key_hash) DO UPDATE
          SET key = EXCLUDED.key, fingerprint = EXCLUDED.fingerprint, owner = EXCLUDED.owner,
              response = NULL, expires_at = EXCLUDED.expires_at
          WHERE idempotency_key.expires_at <= ${ms(now)}
        RETURNING 1 AS ok`;
      if (won.length) return { state: 'acquired' };

      const rows = await this.prisma.system.$queryRaw<
        { fingerprint: string; owner: string | null; response: IdempotencyStoredPayload | null }[]
      >`SELECT fingerprint, owner, response FROM idempotency_key WHERE key_hash = ${h} AND expires_at > ${ms(Date.now())}`;
      const row = rows[0];
      if (!row) continue; // kedaluwarsa/dihapus di antara dua pernyataan: coba ambil lagi
      if (row.response && row.owner === null) {
        return { state: 'completed', fingerprint: row.fingerprint, response: row.response };
      }
      return { state: 'in-flight', fingerprint: row.fingerprint };
    }
    throw new Error('Gagal mengambil kunci idempotensi setelah beberapa percobaan');
  }

  async complete(key: string, owner: string, response: IdempotencyStoredPayload, ttl: number): Promise<boolean> {
    const now = Date.now();
    const rows = await this.prisma.system.$queryRaw<unknown[]>`
      UPDATE idempotency_key SET response = ${JSON.stringify(response)}::json, owner = NULL, expires_at = ${ms(now + ttl)}
      WHERE key_hash = ${hash(key)} AND owner = ${owner} AND expires_at > ${ms(now)}
      RETURNING 1 AS ok`;
    return rows.length > 0;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const rows = await this.prisma.system.$queryRaw<unknown[]>`
      DELETE FROM idempotency_key
      WHERE key_hash = ${hash(key)} AND owner = ${owner} AND expires_at > ${ms(Date.now())}
      RETURNING 1 AS ok`;
    return rows.length > 0;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const now = Date.now();
    const rows = await this.prisma.system.$queryRaw<unknown[]>`
      UPDATE idempotency_key SET expires_at = ${ms(now + lockTtl)}
      WHERE key_hash = ${hash(key)} AND owner = ${owner} AND expires_at > ${ms(now)}
      RETURNING 1 AS ok`;
    return rows.length > 0;
  }

  /** Bersihkan baris kedaluwarsa secara berkala (tiap ~200 acquire), tanpa menahan request. Gagal bersih tidak fatal. */
  private async maybePrune() {
    if (++this.ops % 200 !== 0) return;
    await this.prisma.system.$executeRaw`DELETE FROM idempotency_key WHERE expires_at <= ${ms(Date.now())}`.catch(() => undefined);
  }
}
