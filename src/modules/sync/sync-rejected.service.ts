import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { toPage } from '../../common/pagination.js';
import { isOwner, type AuthUser } from '../../common/auth/auth-user.js';
import { RefsService } from '../../common/refs.service.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { RejectedQuery } from './sync.dto.js';

@Injectable()
export class SyncRejectedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refs: RefsService,
  ) {}

  async list(user: AuthUser, q: RejectedQuery) {
    if (q.outletId) assertOutletAccess(user, q.outletId);
    // Pembatasan outlet: eksplisit (query) atau, untuk manajer, outlet yang ditugaskan. Owner tanpa filter = semua.
    const outletIds = q.outletId ? [q.outletId] : isOwner(user) ? undefined : user.roles.map((r) => r.outletId);
    const devices = outletIds
      ? (await this.prisma.db.device.findMany({ where: { outletId: { in: outletIds }, deletedAt: undefined }, select: { id: true } })).map((d) => d.id)
      : undefined;
    const rows = await this.prisma.db.syncEvent.findMany({
      where: { status: 'REJECTED', ...(devices && { deviceId: { in: devices } }) },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    const r = await this.refs.load({ devices: page.data.map((e) => e.deviceId) });
    return {
      data: page.data.map((e) => {
        // `reason` tersimpan "KODE: pesan"; dipecah supaya klien tidak perlu mengurai string.
        const [code, ...rest] = (e.reason ?? '').split(': ');
        return { ...e, reasonCode: code || null, reasonMessage: rest.join(': ') || null, device: r.device(e.deviceId) };
      }),
      nextCursor: page.nextCursor,
    };
  }
}
