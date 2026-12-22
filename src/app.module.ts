import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.js';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard.js';
import { TenantGuard } from './common/auth/tenant.guard.js';
import { RolesGuard } from './common/auth/roles.guard.js';
import { TenantInterceptor } from './common/tenancy/tenant.interceptor.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { NotifyModule } from './notify/notify.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { TenantModule } from './modules/tenant/tenant.module.js';
import { OutletsModule } from './modules/outlets/outlets.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { SyncModule } from './modules/sync/sync.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { AppIdempotencyModule } from './common/idempotency/idempotency.module.js';
import { ReceiptsModule } from './modules/receipts/receipts.module.js';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { StorageModule } from '@nestjs/storage';
import { createStorageOptions } from './storage/storage.config.js';
import { HealthController } from './health.controller.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    StorageModule.forRoot(createStorageOptions()),
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'be-pos',
    }),
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot({
      throttlers: [{ limit: 120, ttl: 60_000 }],
      // Hanya dipakai tes e2e (lihat vitest.config.e2e.ts); tidak pernah diset di produksi.
      skipIf: () => process.env.THROTTLE_DISABLED === 'true',
    }),
    // Antrean job latar belakang (struk digital; nanti laporan/langganan). Butuh Redis.
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: { url: config.getOrThrow<string>('REDIS_URL') },
        // Tes e2e paralel berbagi satu Redis: tanpa prefix sendiri, worker proses lain bisa mengambil job kita.
        prefix: config.get<string>('QUEUE_PREFIX') ?? 'bull',
      }),
    }),
    PrismaModule,
    AppIdempotencyModule,
    NotifyModule,
    AuthModule,
    TenantModule,
    OutletsModule,
    StaffModule,
    CatalogModule,
    DevicesModule,
    SyncModule,
    SalesModule,
    ReportsModule,
    InventoryModule,
    PaymentsModule,
    ReceiptsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Urutan guard: rate limit → JWT → tenant → peran. (SubscriptionGuard menyusul di milestone langganan.)
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
})
export class AppModule {}
