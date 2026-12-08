import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import type { AuthUser } from '../auth/auth-user.js';
import { PostgresIdempotencyStore } from './postgres-idempotency.store.js';

/**
 * Header `Idempotency-Key` untuk request tulis. Kunci dibatasi per tenant + pengguna, jadi dua klien yang kebetulan
 * memakai kunci sama tidak saling membaca respons. Hanya handler bertanda `@Idempotent()` yang terpengaruh.
 */
@Module({
  imports: [
    IdempotencyModule.forRoot({
      scope: (req: { user?: AuthUser }) => (req.user ? `${req.user.tenantId}:${req.user.userId}` : undefined),
      ttl: '48h',
    }),
  ],
  providers: [PostgresIdempotencyStore],
  exports: [PostgresIdempotencyStore],
})
export class AppIdempotencyModule {}
