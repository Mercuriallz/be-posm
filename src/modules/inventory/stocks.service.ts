import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { currentTenant } from '../../common/tenancy/tenant-context.js';
import { toPage } from '../../common/pagination.js';
import type { CreateStockInDto, MovementListQuery, StockListQuery } from './inventory.dto.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { movementView, num } from './inventory.view.js';

@Injectable()
export class StocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
  ) {}

  async assertOutlet(user: AuthUser, outletId: string) {
    assertOutletAccess(user, outletId);
    if (!(await this.prisma.db.outlet.findUnique({ where: { id: outletId }, select: { id: true } }))) {
      throw AppException.notFound('Outlet tidak ditemukan');
    }
  }

  /** Saldo per bahan di satu outlet; bahan yang belum pernah bergerak tampil 0. */
  async list(user: AuthUser, q: StockListQuery) {
    await this.assertOutlet(user, q.outletId);
    const tenantId = currentTenant()!.tenantId;
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, '\\$&')}%` : null;

    const rows = await this.prisma.tenantTx((tx) => tx.$queryRaw<
      { id: string; name: string; unit: string; sku: string | null; min_stock: Prisma.Decimal; qty: Prisma.Decimal; updated_at: Date | null }[]
    >`
      SELECT i.id, i.name, i.unit, i.sku, i.min_stock, COALESCE(s.qty, 0) AS qty, s.updated_at
      FROM ingredient i
      LEFT JOIN stock s ON s.ingredient_id = i.id AND s.outlet_id = ${q.outletId}::uuid
      WHERE i.tenant_id = ${tenantId}::uuid AND i.deleted_at IS NULL
        AND (${like}::text IS NULL OR i.name ILIKE ${like} OR i.sku = ${q.q ?? null})
        AND (${q.cursor ?? null}::uuid IS NULL OR i.id > ${q.cursor ?? null}::uuid)
        AND (${q.lowStock ?? false} = false OR (i.min_stock > 0 AND COALESCE(s.qty, 0) <= i.min_stock))
        AND (${q.negative ?? false} = false OR COALESCE(s.qty, 0) < 0)
      ORDER BY i.id
      LIMIT ${q.limit + 1}`);

    const page = toPage(rows, q.limit);
    return {
      data: page.data.map((r) => {
        const qty = new Prisma.Decimal(r.qty);
        const min = new Prisma.Decimal(r.min_stock);
        return {
          ingredientId: r.id, name: r.name, unit: r.unit, sku: r.sku, outletId: q.outletId,
          qty: qty.toNumber(), minStock: min.toNumber(),
          isLow: min.gt(0) && qty.lte(min), isNegative: qty.lt(0), updatedAt: r.updated_at,
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  /**
   * Status stok per produk untuk label di kasir, dihitung dari resep + saldo outlet. Hanya yang bermasalah:
   * OUT = ada bahan yang tidak cukup untuk 1 porsi, LOW = ada bahan di batas minimum. Bahan yang belum pernah
   * punya catatan stok di outlet ini diabaikan (belum dipantau). `variantId: null` = ringkasan untuk produk.
   */
  async productStatus(user: AuthUser, outletId: string) {
    await this.assertOutlet(user, outletId);
    const [recipe, stocks, variants] = await Promise.all([
      this.prisma.db.recipeItem.findMany({
        where: { ingredient: { deletedAt: null } },
        select: { productId: true, variantId: true, ingredientId: true, qty: true, ingredient: { select: { minStock: true } } },
      }),
      this.prisma.db.stock.findMany({ where: { outletId }, select: { ingredientId: true, qty: true } }),
      this.prisma.db.variant.findMany({ where: { isActive: true }, select: { id: true, productId: true } }),
    ]);
    const balance = new Map(stocks.map((s) => [s.ingredientId, new Prisma.Decimal(s.qty)]));
    const rank = (lines: typeof recipe) => {
      let worst = 0;
      for (const l of lines) {
        const qty = balance.get(l.ingredientId);
        if (!qty) continue;
        if (qty.lt(l.qty)) return 2;
        const min = new Prisma.Decimal(l.ingredient.minStock);
        if (min.gt(0) && qty.lte(min)) worst = 1;
      }
      return worst;
    };

    const data: { productId: string; variantId: string | null; status: 'OUT' | 'LOW' }[] = [];
    const add = (productId: string, variantId: string | null, level: number) => {
      if (level) data.push({ productId, variantId, status: level === 2 ? 'OUT' : 'LOW' });
    };
    for (const productId of new Set(recipe.map((r) => r.productId))) {
      const own = recipe.filter((r) => r.productId === productId);
      const general = own.filter((r) => r.variantId === null);
      const levels = variants
        .filter((v) => v.productId === productId)
        .map((v) => {
          const specific = own.filter((r) => r.variantId === v.id);
          const level = rank(specific.length ? specific : general);
          add(productId, v.id, level);
          return level;
        });
      if (!levels.length) add(productId, null, rank(general));
      // Produk bervarian: "habis" hanya bila semua varian habis; sebagian bermasalah = menipis.
      else add(productId, null, levels.every((l) => l === 2) ? 2 : levels.some((l) => l > 0) ? 1 : 0);
    }
    return { data };
  }

  /** Kartu stok: riwayat pergerakan, terbaru dulu (id UUID v7 berurutan waktu pencatatan). */
  async movements(user: AuthUser, q: MovementListQuery) {
    await this.assertOutlet(user, q.outletId);
    const rows = await this.prisma.db.stockMovement.findMany({
      where: {
        outletId: q.outletId,
        ...(q.ingredientId && { ingredientId: q.ingredientId }),
        ...(q.type && { type: q.type }),
        ...((q.from || q.to) && { occurredAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lt: new Date(q.to) }) } }),
      },
      orderBy: { id: 'desc' }, take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    return { data: page.data.map(movementView), nextCursor: page.nextCursor };
  }

  /** Stok masuk dari pembelian. Semua baris berhasil atau tidak sama sekali; `id` mengelompokkan baris di kartu stok. */
  async stockIn(user: AuthUser, dto: CreateStockInDto) {
    await this.assertOutlet(user, dto.outletId);
    const ids = [...new Set(dto.items.map((i) => i.ingredientId))];
    if (ids.length !== dto.items.length) {
      throw AppException.badRequest(ErrorCode.INGREDIENT_INVALID, 'Bahan yang sama muncul dua kali; gabungkan jumlahnya');
    }
    const found = await this.prisma.db.ingredient.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw AppException.badRequest(ErrorCode.INGREDIENT_INVALID, 'Ada bahan baku yang tidak ditemukan');

    const batchId = randomUUID();
    const occurredAt = dto.occurredAt ? new Date(dto.occurredAt) : new Date();
    const items = await this.prisma.tenantTx(async (tx) => {
      const out: { ingredientId: string; qty: number; unitCost: number; balanceAfter: number }[] = [];
      for (const it of [...dto.items].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId))) {
        const balance = await this.ledger.apply(tx, {
          outletId: dto.outletId, ingredientId: it.ingredientId, type: 'PURCHASE', delta: it.qty, unitCost: it.unitCost,
          refId: batchId, note: dto.note, userId: user.userId, occurredAt,
        });
        out.push({ ingredientId: it.ingredientId, qty: it.qty, unitCost: it.unitCost, balanceAfter: num(balance)! });
      }
      return out;
    });
    return { id: batchId, outletId: dto.outletId, occurredAt, note: dto.note ?? null, items };
  }
}
