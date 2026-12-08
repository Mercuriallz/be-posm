import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { PaymentProvider } from './payment.provider.js';
import type { CreateQrisDto } from './payments.dto.js';

const TTL_MS = 15 * 60_000;

type Intent = {
  id: string; outletId: string; amount: bigint; status: string; qrString: string;
  expiresAt: Date; paidAt: Date | null; createdAt: Date;
};
const view = (i: Intent) => ({
  id: i.id, outletId: i.outletId, amount: i.amount, status: i.status, qrString: i.qrString,
  expiresAt: i.expiresAt, paidAt: i.paidAt, createdAt: i.createdAt,
});

@Injectable()
export class QrisService {
  private readonly logger = new Logger(QrisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProvider,
    private readonly config: ConfigService,
  ) {}

  /** Sandbox dilarang menerbitkan tagihan di produksi: tagihan palsu tidak boleh terlihat sah. */
  private assertGatewayReady() {
    if (this.provider.sandbox && this.config.get('NODE_ENV') === 'production') {
      throw new AppException(ErrorCode.INTERNAL, 'Payment gateway belum dikonfigurasi', 503);
    }
  }

  async create(user: AuthUser, dto: CreateQrisDto) {
    assertOutletAccess(user, dto.outletId);
    this.assertGatewayReady();

    const existing = await this.prisma.db.qrisIntent.findUnique({ where: { id: dto.id } });
    if (existing) return this.sameRequest(existing, dto);

    const expiresAt = new Date(Date.now() + TTL_MS);
    const charge = await this.provider.createQris({ amount: dto.amount, expiresAt });
    try {
      const row = await this.prisma.db.qrisIntent.create({
        data: {
          id: dto.id, outletId: dto.outletId, amount: BigInt(dto.amount), providerRef: charge.providerRef,
          qrString: charge.qrString, expiresAt, createdById: user.userId,
        } as never,
      });
      return view(row);
    } catch (e) {
      // Permintaan yang sama masuk bersamaan: pemenangnya sudah menulis, kembalikan barisnya.
      if ((e as { code?: string }).code === 'P2002') {
        const row = await this.prisma.db.qrisIntent.findUnique({ where: { id: dto.id } });
        if (row) return this.sameRequest(row, dto);
      }
      throw e;
    }
  }

  private sameRequest(row: Intent, dto: CreateQrisDto) {
    if (row.outletId !== dto.outletId || Number(row.amount) !== dto.amount) {
      throw AppException.conflict(ErrorCode.CONFLICT, 'Id QRIS sudah dipakai untuk tagihan lain');
    }
    return view(row);
  }

  async status(user: AuthUser, id: string) {
    let row = await this.prisma.db.qrisIntent.findUnique({ where: { id } });
    if (!row) throw AppException.notFound('Tagihan QRIS tidak ditemukan', { code: ErrorCode.QRIS_NOT_FOUND });
    assertOutletAccess(user, row.outletId);

    if (row.status === 'PENDING') {
      // Cadangan bila webhook terlambat/hilang: tanya gateway langsung (sandbox tidak bisa ditanya).
      const remote = await this.provider.getStatus(row.providerRef).catch(() => null);
      if (remote === 'PAID') await this.markPaid(row.providerRef);
      else if (row.expiresAt.getTime() <= Date.now()) {
        await this.prisma.db.qrisIntent.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      }
      row = (await this.prisma.db.qrisIntent.findUnique({ where: { id } }))!;
    }
    return view(row);
  }

  /** Dipanggil webhook (tanpa konteks tenant): cari lewat providerRef. Idempoten, aman diterima berkali-kali. */
  async applyWebhook(body: Record<string, unknown>) {
    const ev = this.provider.verifyWebhook(body); // melempar bila tanda tangan salah
    const row = await this.prisma.system.qrisIntent.findUnique({ where: { providerRef: ev.providerRef } });
    if (!row) {
      this.logger.warn(`Webhook untuk providerRef tak dikenal: ${ev.providerRef}`);
      return { ok: true, ignored: true };
    }
    if (Number(row.amount) !== ev.amount) {
      // Jangan pernah melunasi dengan nominal berbeda; biarkan PENDING dan catat untuk ditelusuri.
      this.logger.error(`Nominal webhook ${ev.amount} != tagihan ${row.amount} (${row.id})`);
      return { ok: true, ignored: true };
    }
    if (ev.status === 'PAID') await this.markPaid(ev.providerRef);
    else await this.prisma.system.qrisIntent.updateMany({ where: { providerRef: ev.providerRef, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    return { ok: true, ignored: false };
  }

  /** PENDING atau EXPIRED -> PAID (uang yang masuk setelah kedaluwarsa tetap uang masuk). Tidak pernah mundur dari PAID. */
  private async markPaid(providerRef: string) {
    await this.prisma.system.qrisIntent.updateMany({
      where: { providerRef, status: { in: ['PENDING', 'EXPIRED'] } },
      data: { status: 'PAID', paidAt: new Date() },
    });
  }

  /** Simulasi pembayaran untuk pengembangan: hanya provider sandbox dan bukan produksi. */
  async sandboxPay(user: AuthUser, id: string) {
    if (!this.provider.sandbox || this.config.get('NODE_ENV') === 'production') throw AppException.notFound();
    const row = await this.prisma.db.qrisIntent.findUnique({ where: { id } });
    if (!row) throw AppException.notFound('Tagihan QRIS tidak ditemukan', { code: ErrorCode.QRIS_NOT_FOUND });
    assertOutletAccess(user, row.outletId);
    await this.markPaid(row.providerRef);
    return this.status(user, id);
  }
}
