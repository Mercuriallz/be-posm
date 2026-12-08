import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { assertOutletAccess, outletScope } from '../../common/auth/outlet-access.js';
import { toPage } from '../../common/pagination.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { RefsService } from '../../common/refs.service.js';
import type { ShiftListQuery } from './sales.dto.js';

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refs: RefsService,
  ) {}

  async list(user: AuthUser, q: ShiftListQuery) {
    if (q.outletId) assertOutletAccess(user, q.outletId);
    const scope = outletScope(user);
    const where: Prisma.ShiftWhereInput = {
      ...(q.outletId ? { outletId: q.outletId } : scope ? { outletId: scope } : {}),
      ...(q.state === 'open' && { closedAt: null }),
      ...(q.state === 'closed' && { closedAt: { not: null } }),
      ...((q.from || q.to) && { openedAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lt: new Date(q.to) }) } }),
    };
    const rows = await this.prisma.db.shift.findMany({
      where, orderBy: { id: 'desc' }, take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    const r = await this.refs.load({
      users: page.data.flatMap((x) => [x.openedById, x.closedById]),
      devices: page.data.map((x) => x.deviceId),
      outlets: page.data.map((x) => x.outletId),
    });
    return { data: page.data.map((x) => this.withRefs(x, r)), nextCursor: page.nextCursor };
  }

  private withRefs<T extends { openedById: string; closedById: string | null; deviceId: string; outletId: string }>(
    shift: T,
    r: Awaited<ReturnType<RefsService['load']>>,
  ) {
    return {
      ...shift,
      openedBy: r.user(shift.openedById), closedBy: r.user(shift.closedById),
      device: r.device(shift.deviceId), outlet: r.outlet(shift.outletId),
    };
  }

  /**
   * Ringkasan dihitung langsung dari order/kas yang sudah masuk (bukan disimpan), jadi tetap benar
   * walau event tiba tidak berurutan. `expectedCash` = modal awal + tunai penjualan + kas masuk - kas keluar.
   */
  async summary(user: AuthUser, id: string) {
    const shift = await this.prisma.db.shift.findUnique({ where: { id } });
    if (!shift) throw AppException.notFound('Shift tidak ditemukan');
    assertOutletAccess(user, shift.outletId);

    const db = this.prisma.db;
    // Order yang kemudian di-refund tetap dihitung di sini: uangnya memang masuk ke laci shift ini.
    // Pengembaliannya dihitung di shift tempat refund dibayarkan (refund.shiftId).
    const paid = { in: ['COMPLETED', 'REFUNDED'] } as never;
    const [orders, byMethod, moves, movements, refunds] = await Promise.all([
      db.order.aggregate({ where: { shiftId: id, status: paid }, _count: true, _sum: { total: true, discountTotal: true, taxTotal: true, serviceTotal: true } }),
      db.payment.groupBy({ by: ['method'], where: { order: { shiftId: id, status: paid } }, _sum: { amount: true }, _count: true }),
      db.cashMovement.groupBy({ by: ['type'], where: { shiftId: id }, _sum: { amount: true } }),
      db.cashMovement.findMany({ where: { shiftId: id }, orderBy: { occurredAt: 'asc' } }),
      db.refund.aggregate({ where: { shiftId: id }, _count: true, _sum: { amount: true, cashAmount: true } }),
    ]);

    const n = (v: bigint | null | undefined) => Number(v ?? 0n);
    const cashSales = n(byMethod.find((m) => m.method === 'CASH')?._sum.amount);
    const cashIn = n(moves.find((m) => m.type === 'IN')?._sum.amount);
    const cashOut = n(moves.find((m) => m.type === 'OUT')?._sum.amount);
    const cashRefunds = n(refunds._sum.cashAmount);
    const expectedCash = n(shift.openingCash) + cashSales + cashIn - cashOut - cashRefunds;
    const closingCash = shift.closingCash == null ? null : n(shift.closingCash);

    const r = await this.refs.load({
      users: [shift.openedById, shift.closedById, ...movements.map((m) => m.userId)],
      devices: [shift.deviceId],
      outlets: [shift.outletId],
    });

    return {
      shift: this.withRefs(shift, r),
      orderCount: orders._count,
      totalSales: n(orders._sum.total),
      refundCount: refunds._count,
      refundTotal: n(refunds._sum.amount),
      netSales: n(orders._sum.total) - n(refunds._sum.amount),
      discountTotal: n(orders._sum.discountTotal),
      taxTotal: n(orders._sum.taxTotal),
      serviceTotal: n(orders._sum.serviceTotal),
      payments: byMethod.map((m) => ({ method: m.method, count: m._count, amount: n(m._sum.amount) })),
      cash: { opening: n(shift.openingCash), sales: cashSales, in: cashIn, out: cashOut, refunds: cashRefunds, expected: expectedCash, counted: closingCash,
        difference: closingCash == null ? null : closingCash - expectedCash },
      cashMovements: movements.map((m) => ({ ...m, user: r.user(m.userId) })),
    };
  }
}
