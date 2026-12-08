import { Injectable } from '@nestjs/common';
import { Prisma, type StockMovementType } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { currentTenant } from '../../common/tenancy/tenant-context.js';

export type Tx = Parameters<Parameters<PrismaService['tenantTx']>[0]>[0];
const D = Prisma.Decimal;
export type Dec = Prisma.Decimal;

export interface MovementInput {
  outletId: string;
  ingredientId: string;
  type: StockMovementType;
  /** Bertanda: + menambah, - mengurangi. */
  delta: Dec | number | string;
  occurredAt: Date;
  refId?: string | null;
  unitCost?: number | null;
  note?: string | null;
  userId?: string | null;
}

/**
 * Satu-satunya pintu perubahan stok: setiap perubahan = satu baris `stock_movement` + pembaruan saldo `stock`
 * dalam transaksi pemanggil. Saldo diperbarui atomik di SQL (`qty = qty + delta`), jadi dua transaksi bersamaan
 * tidak saling menimpa. Saldo boleh minus.
 */
@Injectable()
export class StockLedgerService {
  async apply(tx: Tx, m: MovementInput): Promise<Dec> {
    const tenantId = currentTenant()!.tenantId;
    const delta = new D(m.delta);
    const rows = await tx.$queryRaw<{ qty: Dec }[]>`
      INSERT INTO stock (tenant_id, outlet_id, ingredient_id, qty, updated_at)
      VALUES (${tenantId}::uuid, ${m.outletId}::uuid, ${m.ingredientId}::uuid, ${delta.toString()}::numeric, now())
      ON CONFLICT (outlet_id, ingredient_id)
      DO UPDATE SET qty = stock.qty + EXCLUDED.qty, updated_at = now()
      RETURNING qty`;
    const balance = new D(rows[0]!.qty);
    await tx.stockMovement.create({
      data: {
        outletId: m.outletId, ingredientId: m.ingredientId, type: m.type, qty: delta, balanceAfter: balance,
        unitCost: m.unitCost == null ? null : BigInt(m.unitCost), refId: m.refId ?? null, note: m.note ?? null,
        userId: m.userId ?? null, occurredAt: m.occurredAt,
      } as never,
    });
    return balance;
  }

  /** Kunci baris saldo (dibuat 0 bila belum ada) dan kembalikan saldo terkini; urut id supaya tidak deadlock. */
  async lockBalances(tx: Tx, outletId: string, ingredientIds: string[]): Promise<Map<string, Dec>> {
    const tenantId = currentTenant()!.tenantId;
    const ids = [...new Set(ingredientIds)].sort();
    const out = new Map<string, Dec>();
    for (const id of ids) {
      await tx.$executeRaw`
        INSERT INTO stock (tenant_id, outlet_id, ingredient_id, qty, updated_at)
        VALUES (${tenantId}::uuid, ${outletId}::uuid, ${id}::uuid, 0, now())
        ON CONFLICT (outlet_id, ingredient_id) DO NOTHING`;
      const r = await tx.$queryRaw<{ qty: Dec }[]>`
        SELECT qty FROM stock WHERE outlet_id = ${outletId}::uuid AND ingredient_id = ${id}::uuid FOR UPDATE`;
      out.set(id, new D(r[0]!.qty));
    }
    return out;
  }

  /**
   * Kurangi stok bahan untuk baris order menurut resep. Resep khusus varian menggantikan resep produk.
   * Produk tanpa resep tidak memengaruhi stok. Idempotensi dijaga event sinkron + indeks unik `stock_movement_sale_once`.
   */
  async deductForSale(
    tx: Tx,
    outletId: string,
    occurredAt: Date,
    items: { id: string; productId: string; variantId?: string | null; qty: number }[],
  ): Promise<void> {
    const productIds = [...new Set(items.map((i) => i.productId))];
    const recipe = await tx.recipeItem.findMany({
      where: { productId: { in: productIds }, ingredient: { deletedAt: null } },
      select: { productId: true, variantId: true, ingredientId: true, qty: true },
    });
    if (!recipe.length) return;

    const lines: { ingredientId: string; refId: string; delta: Dec }[] = [];
    for (const it of items) {
      const own = recipe.filter((r) => r.productId === it.productId);
      const specific = it.variantId ? own.filter((r) => r.variantId === it.variantId) : [];
      const use = specific.length ? specific : own.filter((r) => r.variantId === null);
      for (const r of use) lines.push({ ingredientId: r.ingredientId, refId: it.id, delta: new D(r.qty).mul(it.qty).neg() });
    }
    // Urutan tetap (bahan, lalu baris) agar transaksi bersamaan mengunci baris saldo dalam urutan yang sama.
    lines.sort((a, b) => a.ingredientId.localeCompare(b.ingredientId) || a.refId.localeCompare(b.refId));
    for (const l of lines) {
      await this.apply(tx, { outletId, ingredientId: l.ingredientId, type: 'SALE', delta: l.delta, refId: l.refId, occurredAt });
    }
  }

  /**
   * Kembalikan stok sebuah order yang di-refund: membalik persis pergerakan SALE tiap baris (bukan menghitung ulang dari
   * resep), jadi tetap benar walau resep sudah berubah sesudah penjualan. Idempoten lewat indeks `stock_movement_refund_once`.
   */
  async restoreForRefund(tx: Tx, outletId: string, occurredAt: Date, orderItemIds: string[], userId: string): Promise<void> {
    if (!orderItemIds.length) return;
    const sold = await tx.stockMovement.findMany({
      where: { type: 'SALE', refId: { in: orderItemIds } },
      select: { ingredientId: true, refId: true, qty: true },
    });
    sold.sort((a, b) => a.ingredientId.localeCompare(b.ingredientId) || String(a.refId).localeCompare(String(b.refId)));
    for (const m of sold) {
      await this.apply(tx, {
        outletId, ingredientId: m.ingredientId, type: 'REFUND', delta: new D(m.qty).neg(), refId: m.refId,
        occurredAt, userId,
      });
    }
  }
}
