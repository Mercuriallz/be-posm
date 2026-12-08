import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess, outletScope } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { toPage } from '../../common/pagination.js';
import type { CreateOpnameDto, OpnameItemDto, OpnameListQuery, UpdateOpnameDto } from './inventory.dto.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { num } from './inventory.view.js';

@Injectable()
export class OpnamesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
  ) {}

  async list(user: AuthUser, q: OpnameListQuery) {
    if (q.outletId) assertOutletAccess(user, q.outletId);
    const scope = outletScope(user);
    const rows = await this.prisma.db.stockOpname.findMany({
      where: { ...(q.outletId ? { outletId: q.outletId } : scope ? { outletId: scope } : {}), ...(q.status && { status: q.status }) },
      include: { _count: { select: { items: true } } },
      orderBy: { id: 'desc' }, take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    return { data: page.data.map(({ _count, ...o }) => ({ ...o, itemCount: _count.items })), nextCursor: page.nextCursor };
  }

  async get(user: AuthUser, id: string) {
    const o = await this.prisma.db.stockOpname.findUnique({ where: { id }, include: { items: { orderBy: { id: 'asc' } } } });
    if (!o) throw AppException.notFound('Stok opname tidak ditemukan');
    assertOutletAccess(user, o.outletId);
    const ing = await this.prisma.db.ingredient.findMany({
      where: { id: { in: o.items.map((i) => i.ingredientId) }, deletedAt: undefined }, select: { id: true, name: true, unit: true },
    });
    const byId = new Map(ing.map((i) => [i.id, i]));
    // Draft: tampilkan saldo sistem saat ini sebagai pembanding; final: pakai snapshot saat finalisasi.
    const live = o.status === 'DRAFT' ? await this.liveBalances(o.outletId, o.items.map((i) => i.ingredientId)) : null;
    return {
      ...o,
      items: o.items.map((i) => {
        const system = i.systemQty ?? live?.get(i.ingredientId) ?? new Prisma.Decimal(0);
        const counted = new Prisma.Decimal(i.countedQty);
        return {
          id: i.id, ingredientId: i.ingredientId, ingredientName: byId.get(i.ingredientId)?.name ?? null, unit: byId.get(i.ingredientId)?.unit ?? null,
          countedQty: num(counted)!, systemQty: num(system)!, diffQty: num(i.diffQty ?? counted.minus(system))!,
        };
      }),
    };
  }

  async create(user: AuthUser, dto: CreateOpnameDto) {
    assertOutletAccess(user, dto.outletId);
    if (!(await this.prisma.db.outlet.findUnique({ where: { id: dto.outletId }, select: { id: true } }))) {
      throw AppException.notFound('Outlet tidak ditemukan');
    }
    await this.assertItems(dto.items);
    const id = await this.prisma.tenantTx(async (tx) => {
      const o = await tx.stockOpname.create({ data: { outletId: dto.outletId, note: dto.note, createdById: user.userId } as never });
      if (dto.items.length) await tx.stockOpnameItem.createMany({ data: this.itemRows(o.id, dto.items) as never });
      return o.id;
    });
    return this.get(user, id);
  }

  async update(user: AuthUser, id: string, dto: UpdateOpnameDto) {
    const o = await this.draft(user, id);
    if (dto.items) await this.assertItems(dto.items);
    await this.prisma.tenantTx(async (tx) => {
      // Penyuntingan bersamaan dengan finalisasi: status dicek ulang di dalam transaksi.
      const { count } = await tx.stockOpname.updateMany({
        where: { id: o.id, status: 'DRAFT' }, data: { ...(dto.note !== undefined && { note: dto.note }) },
      });
      if (!count) throw this.notDraft();
      if (dto.items) {
        await tx.stockOpnameItem.deleteMany({ where: { opnameId: o.id } });
        if (dto.items.length) await tx.stockOpnameItem.createMany({ data: this.itemRows(o.id, dto.items) as never });
      }
    });
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string) {
    const o = await this.draft(user, id);
    await this.prisma.tenantTx(async (tx) => {
      const { count } = await tx.stockOpname.updateMany({ where: { id: o.id, status: 'DRAFT' }, data: { deletedAt: new Date() } });
      if (!count) throw this.notDraft();
    });
    return { ok: true };
  }

  /**
   * Finalisasi: bandingkan hitungan fisik dengan saldo sistem *saat ini* (bukan saat draft dibuat, karena
   * penjualan terus berjalan), catat selisih sebagai OPNAME_ADJUST, lalu kunci opname. Hanya bahan yang
   * dihitung yang disesuaikan.
   */
  async finalize(user: AuthUser, id: string) {
    const o = await this.draft(user, id);
    await this.prisma.tenantTx(async (tx) => {
      const claimed = await tx.stockOpname.updateMany({
        where: { id: o.id, status: 'DRAFT' }, data: { status: 'FINALIZED', finalizedAt: new Date() },
      });
      if (!claimed.count) throw this.notDraft(); // balapan: sudah difinalisasi request lain
      const items = await tx.stockOpnameItem.findMany({ where: { opnameId: o.id }, orderBy: { ingredientId: 'asc' } });
      if (!items.length) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Opname belum berisi bahan yang dihitung');

      const live = await tx.ingredient.count({ where: { id: { in: items.map((i) => i.ingredientId) } } });
      if (live !== items.length) throw AppException.badRequest(ErrorCode.INGREDIENT_INVALID, 'Ada bahan yang sudah dihapus; keluarkan dari opname');

      const balances = await this.ledger.lockBalances(tx, o.outletId, items.map((i) => i.ingredientId));
      const now = new Date();
      for (const it of items) {
        const system = balances.get(it.ingredientId)!;
        const diff = new Prisma.Decimal(it.countedQty).minus(system);
        await tx.stockOpnameItem.update({ where: { id: it.id }, data: { systemQty: system, diffQty: diff } });
        if (!diff.isZero()) {
          await this.ledger.apply(tx, {
            outletId: o.outletId, ingredientId: it.ingredientId, type: 'OPNAME_ADJUST', delta: diff, refId: o.id,
            note: o.note, userId: user.userId, occurredAt: now,
          });
        }
      }
    });
    return this.get(user, id);
  }

  // ---- util

  private async draft(user: AuthUser, id: string) {
    const o = await this.prisma.db.stockOpname.findUnique({ where: { id } });
    if (!o) throw AppException.notFound('Stok opname tidak ditemukan');
    assertOutletAccess(user, o.outletId);
    if (o.status !== 'DRAFT') throw this.notDraft();
    return o;
  }

  private notDraft() {
    return AppException.conflict(ErrorCode.OPNAME_NOT_DRAFT, 'Stok opname sudah difinalisasi dan tidak bisa diubah');
  }

  private itemRows(opnameId: string, items: OpnameItemDto[]) {
    return items.map((i) => ({ opnameId, ingredientId: i.ingredientId, countedQty: i.countedQty }));
  }

  private async assertItems(items: OpnameItemDto[]) {
    const ids = [...new Set(items.map((i) => i.ingredientId))];
    if (ids.length !== items.length) throw AppException.badRequest(ErrorCode.INGREDIENT_INVALID, 'Bahan yang sama muncul dua kali');
    if (ids.length && (await this.prisma.db.ingredient.count({ where: { id: { in: ids } } })) !== ids.length) {
      throw AppException.badRequest(ErrorCode.INGREDIENT_INVALID, 'Ada bahan baku yang tidak ditemukan');
    }
  }

  private async liveBalances(outletId: string, ids: string[]) {
    const rows = ids.length ? await this.prisma.db.stock.findMany({ where: { outletId, ingredientId: { in: ids } } }) : [];
    return new Map(rows.map((r) => [r.ingredientId, new Prisma.Decimal(r.qty)]));
  }
}
