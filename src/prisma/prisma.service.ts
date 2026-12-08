import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { currentTenant } from '../common/tenancy/tenant-context.js';
import { AppException, ErrorCode } from '../common/errors/app.exception.js';

type ModelCfg = { tenantField: 'id' | 'tenantId'; softDelete: boolean; versioned: boolean };

/** Model bisnis yang wajib terfilter tenant. Model tanpa tenant (OtpCode) tidak ada di sini. */
const MODELS: Record<string, ModelCfg> = {
  Tenant: { tenantField: 'id', softDelete: true, versioned: true },
  Outlet: { tenantField: 'tenantId', softDelete: true, versioned: true },
  User: { tenantField: 'tenantId', softDelete: true, versioned: true },
  UserOutletRole: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Device: { tenantField: 'tenantId', softDelete: true, versioned: true },
  RefreshToken: { tenantField: 'tenantId', softDelete: false, versioned: false },
  Category: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Product: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Variant: { tenantField: 'tenantId', softDelete: true, versioned: true },
  ModifierGroup: { tenantField: 'tenantId', softDelete: true, versioned: true },
  ModifierOption: { tenantField: 'tenantId', softDelete: true, versioned: true },
  ProductModifierGroup: { tenantField: 'tenantId', softDelete: true, versioned: true },
  OutletPrice: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Shift: { tenantField: 'tenantId', softDelete: true, versioned: true },
  CashMovement: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Order: { tenantField: 'tenantId', softDelete: true, versioned: true },
  OrderItem: { tenantField: 'tenantId', softDelete: true, versioned: true },
  OrderItemModifier: { tenantField: 'tenantId', softDelete: true, versioned: true },
  Ingredient: { tenantField: 'tenantId', softDelete: true, versioned: true },
  RecipeItem: { tenantField: 'tenantId', softDelete: true, versioned: true },
  StockOpname: { tenantField: 'tenantId', softDelete: true, versioned: true },
  // Append-only / log: tanpa soft delete dan tanpa version.
  Payment: { tenantField: 'tenantId', softDelete: false, versioned: false },
  Refund: { tenantField: 'tenantId', softDelete: false, versioned: false },
  QrisIntent: { tenantField: 'tenantId', softDelete: false, versioned: false },
  SyncEvent: { tenantField: 'tenantId', softDelete: false, versioned: false },
  Stock: { tenantField: 'tenantId', softDelete: false, versioned: false },
  StockMovement: { tenantField: 'tenantId', softDelete: false, versioned: false },
  StockOpnameItem: { tenantField: 'tenantId', softDelete: false, versioned: false },
  TenantChangeSeq: { tenantField: 'tenantId', softDelete: false, versioned: false },
};

const READ_OPS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy']);
const UNIQUE_OPS = new Set(['findUnique', 'findUniqueOrThrow', 'update', 'delete', 'upsert']);
const BULK_WRITE_OPS = new Set(['updateMany', 'deleteMany']);

/**
 * Lapis aplikasi: menyuntik tenant_id (dan filter soft delete + kenaikan `version`) ke setiap query.
 * Service tidak pernah menulis filter tenant manual.
 */
function injectTenant(tenantId: string, model: string, operation: string, args: any): any {
  const cfg = MODELS[model];
  if (!cfg) return args;
  const a = { ...args };
  const scope = { [cfg.tenantField]: tenantId };

  if (READ_OPS.has(operation) || BULK_WRITE_OPS.has(operation)) {
    const w = { ...(a.where ?? {}), ...scope };
    if (cfg.softDelete && !('deletedAt' in w) && operation !== 'deleteMany') w.deletedAt = null;
    a.where = w;
  } else if (UNIQUE_OPS.has(operation)) {
    a.where = { ...(a.where ?? {}), ...scope };
    if (cfg.softDelete && operation.startsWith('find')) a.where.deletedAt = null;
  }

  if (operation === 'create') a.data = { ...a.data, [cfg.tenantField]: tenantId };
  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = Array.isArray(a.data) ? a.data : [a.data];
    a.data = rows.map((r: any) => ({ ...r, [cfg.tenantField]: tenantId }));
  }
  if (operation === 'upsert') a.create = { ...a.create, [cfg.tenantField]: tenantId };

  if (cfg.versioned && ['update', 'updateMany', 'upsert'].includes(operation)) {
    if (operation === 'upsert') a.update = { ...a.update, version: { increment: 1 } };
    else a.data = { ...a.data, version: { increment: 1 } };
  }
  return a;
}

@Injectable()
export class PrismaService implements OnModuleDestroy {
  private readonly base: PrismaClient;

  /** Client tenant-scoped (RLS + filter otomatis). Wajib dipanggil di dalam request terautentikasi. */
  readonly db;
  /** Client untuk jalur tanpa tenant (login, refresh, registrasi, admin). RLS di-bypass eksplisit. */
  readonly system;

  private readonly scoped;

  constructor(config: ConfigService) {
    const adapter = new PrismaPg({ connectionString: config.getOrThrow<string>('DATABASE_URL') });
    this.base = new PrismaClient({ adapter });
    const base = this.base;

    const requireTenant = () => {
      const ctx = currentTenant();
      if (!ctx) {
        throw new AppException(ErrorCode.INTERNAL, 'Konteks tenant tidak ada', 500);
      }
      return ctx.tenantId;
    };

    // Tanpa $transaction interaktif: injeksi saja (dipakai di dalam tenantTx).
    this.scoped = base.$extends({
      query: {
        $allModels: {
          $allOperations: ({ model, operation, args, query }) =>
            query(injectTenant(requireTenant(), model, operation, args)),
        },
      },
    });

    // Query biasa: injeksi + set_config dalam satu batch agar RLS memakai koneksi yang sama.
    this.db = base.$extends({
      query: {
        $allModels: {
          $allOperations: ({ model, operation, args, query }) => {
            const tenantId = requireTenant();
            return base
              .$transaction([
                base.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`,
                query(injectTenant(tenantId, model, operation, args)),
              ])
              .then(([, result]) => result);
          },
        },
      },
    });

    this.system = base.$extends({
      query: {
        $allModels: {
          $allOperations: ({ args, query }) =>
            base
              .$transaction([base.$executeRaw`SELECT set_config('app.bypass', 'on', true)`, query(args)])
              .then(([, result]) => result),
        },
      },
    });
  }

  /** Transaksi multi-langkah dalam konteks tenant aktif (RLS aktif, filter otomatis). */
  tenantTx<T>(fn: (tx: Parameters<Parameters<PrismaService['scoped']['$transaction']>[0]>[0]) => Promise<T>): Promise<T> {
    const tenantId = requireTenantId();
    return this.scoped.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx);
    });
  }

  /** Transaksi multi-langkah tanpa tenant (RLS bypass), mis. registrasi. */
  systemTx<T>(fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>): Promise<T> {
    return this.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass', 'on', true)`;
      return fn(tx);
    });
  }

  ping() {
    return this.base.$queryRaw`SELECT 1`;
  }

  onModuleDestroy() {
    return this.base.$disconnect();
  }
}

function requireTenantId(): string {
  const ctx = currentTenant();
  if (!ctx) throw new AppException(ErrorCode.INTERNAL, 'Konteks tenant tidak ada', 500);
  return ctx.tenantId;
}
