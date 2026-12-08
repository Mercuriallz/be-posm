import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { assertOutletAccess, outletScope } from '../../common/auth/outlet-access.js';
import { toPage } from '../../common/pagination.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { RefsService } from '../../common/refs.service.js';
import type { OrderListQuery } from './sales.dto.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refs: RefsService,
  ) {}

  async list(user: AuthUser, q: OrderListQuery) {
    if (q.outletId) assertOutletAccess(user, q.outletId);
    const scope = outletScope(user);
    const where: Prisma.OrderWhereInput = {
      ...(q.outletId ? { outletId: q.outletId } : scope ? { outletId: scope } : {}),
      ...(q.shiftId && { shiftId: q.shiftId }),
      ...(q.status && { status: q.status }),
      ...((q.from || q.to) && { occurredAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lt: new Date(q.to) }) } }),
      ...(q.q && { receiptNo: { contains: q.q, mode: 'insensitive' } }),
    };
    // Terbaru dulu: id UUID v7 berurutan waktu pembuatan di perangkat.
    const rows = await this.prisma.db.order.findMany({
      where,
      include: { payments: { select: { method: true, amount: true } }, _count: { select: { items: true } } },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    const r = await this.refs.load({ users: page.data.map((o) => o.cashierId), devices: page.data.map((o) => o.deviceId), outlets: page.data.map((o) => o.outletId) });
    return {
      data: page.data.map(({ _count, ...o }) => ({
        ...o, itemCount: _count.items,
        cashier: r.user(o.cashierId), device: r.device(o.deviceId), outlet: r.outlet(o.outletId),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async get(user: AuthUser, id: string) {
    const order = await this.prisma.db.order.findUnique({
      where: { id },
      include: {
        items: { orderBy: { id: 'asc' }, include: { modifiers: { orderBy: { id: 'asc' } } } },
        payments: { orderBy: { id: 'asc' } },
        refund: true,
      },
    });
    if (!order) throw AppException.notFound('Order tidak ditemukan');
    assertOutletAccess(user, order.outletId);
    const r = await this.refs.load({ users: [order.cashierId], devices: [order.deviceId], outlets: [order.outletId] });
    return { ...order, cashier: r.user(order.cashierId), device: r.device(order.deviceId), outlet: r.outlet(order.outletId) };
  }
}
