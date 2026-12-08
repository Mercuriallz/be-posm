import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { StockLedgerService, type Tx } from '../inventory/stock-ledger.service.js';
import type { RefundDto } from './sales.dto.js';

/** Kegagalan bisnis refund. REST mengubahnya jadi AppException; sinkron mengubahnya jadi karantina. */
export class RefundError extends Error {
  constructor(readonly reason: 'ORDER_NOT_FOUND' | 'ORDER_NOT_REFUNDABLE' | 'OUTLET_MISMATCH' | 'APPROVER_INVALID', message: string) {
    super(message);
  }
}

export interface RefundInput {
  refundId: string;
  orderId: string;
  /** Outlet yang diharapkan (outlet perangkat/akses user); order di outlet lain ditolak. */
  outletId: string;
  shiftId?: string | null;
  requestedById: string;
  approvedById: string;
  reason: string;
  occurredAt: Date;
}

// Dummy hash: waktu verifikasi tetap sama walau user/PIN tidak ada, supaya tidak bisa dipakai menebak id manajer.
let dummyHash: Promise<string> | undefined;
const DUMMY = () => (dummyHash ??= argon2.hash('000000'));

/**
 * Refund penuh satu order (FR-25): uang dikembalikan, stok kembali lewat StockLedgerService (tipe REFUND).
 * Refund per baris/sebagian belum ada.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
  ) {}

  /** Penyetuju harus owner, atau manajer di outlet order. */
  async assertApprover(tx: Tx, approverId: string, outletId: string) {
    const user = await tx.user.findUnique({ where: { id: approverId } });
    if (!user || !user.isActive) throw new RefundError('APPROVER_INVALID', 'Penyetuju tidak ditemukan atau nonaktif');
    const role = await tx.userOutletRole.findFirst({
      where: { userId: approverId, OR: [{ role: 'OWNER' }, { outletId, role: 'MANAGER' }] },
    });
    if (!role) throw new RefundError('APPROVER_INVALID', 'Penyetuju bukan owner atau manajer outlet ini');
    return user;
  }

  /** Inti refund; dipakai REST dan sinkron. Harus dipanggil di dalam `tenantTx`. */
  async refundInTx(tx: Tx, p: RefundInput): Promise<void> {
    const order = await tx.order.findUnique({ where: { id: p.orderId }, include: { items: { select: { id: true } }, payments: true } });
    if (!order) throw new RefundError('ORDER_NOT_FOUND', 'Order tidak ditemukan');
    if (order.outletId !== p.outletId) throw new RefundError('OUTLET_MISMATCH', 'Order berada di outlet lain');
    await this.assertApprover(tx, p.approvedById, order.outletId);

    // Klaim atomik: hanya satu refund yang menang walau dikirim bersamaan (baris order terkunci sampai commit).
    const claimed = await tx.order.updateMany({ where: { id: order.id, status: 'COMPLETED' }, data: { status: 'REFUNDED' } });
    if (claimed.count === 0) throw new RefundError('ORDER_NOT_REFUNDABLE', `Order berstatus ${order.status}, tidak bisa di-refund`);

    const cashAmount = order.payments.filter((x) => x.method === 'CASH').reduce((s, x) => s + x.amount, 0n);
    await tx.refund.create({
      data: {
        id: p.refundId, outletId: order.outletId, orderId: order.id, shiftId: p.shiftId ?? null,
        requestedById: p.requestedById, approvedById: p.approvedById, reason: p.reason,
        amount: order.total, cashAmount, occurredAt: p.occurredAt,
      } as never,
    });
    await this.ledger.restoreForRefund(tx, order.outletId, p.occurredAt, order.items.map((i) => i.id), p.requestedById);
  }

  /** REST: PIN penyetuju diverifikasi di server. */
  async refund(user: AuthUser, orderId: string, dto: RefundDto) {
    const approver = await this.prisma.db.user.findUnique({ where: { id: dto.approverId } });
    // Verifikasi PIN selalu dijalankan (dummy bila tidak ada) agar respons tidak membocorkan keberadaan akun.
    const ok = await argon2.verify(approver?.pinHash ?? (await DUMMY()), dto.pin).catch(() => false);
    if (!approver || !approver.pinHash || !ok) {
      throw AppException.forbidden('PIN penyetuju salah', ErrorCode.APPROVAL_INVALID);
    }
    const head = await this.prisma.db.order.findUnique({ where: { id: orderId }, select: { outletId: true } });
    if (!head) throw AppException.notFound('Order tidak ditemukan');
    assertOutletAccess(user, head.outletId);

    const refundId = crypto.randomUUID();
    try {
      await this.prisma.tenantTx((tx) =>
        this.refundInTx(tx, {
          refundId, orderId, outletId: head.outletId, shiftId: dto.shiftId ?? null,
          requestedById: user.userId, approvedById: dto.approverId, reason: dto.reason, occurredAt: new Date(),
        }),
      );
    } catch (e) {
      if (e instanceof RefundError) {
        if (e.reason === 'ORDER_NOT_FOUND') throw AppException.notFound(e.message);
        if (e.reason === 'APPROVER_INVALID') throw AppException.forbidden(e.message, ErrorCode.APPROVAL_INVALID);
        throw AppException.conflict(ErrorCode.ORDER_NOT_REFUNDABLE, e.message);
      }
      throw e;
    }
    return this.prisma.db.refund.findUniqueOrThrow({ where: { id: refundId } });
  }
}
