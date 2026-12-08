import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { parseIdentifier } from '../auth/identifier.js';
import { ReceiptTokenService } from './receipt-token.service.js';
import { type ReceiptData } from './receipt.view.js';

export const RECEIPT_QUEUE = 'receipts';

export interface SendReceiptJob {
  orderId: string;
  channel: 'WHATSAPP' | 'EMAIL';
  target: string;
}

@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: ReceiptTokenService,
    private readonly config: ConfigService,
    @InjectQueue(RECEIPT_QUEUE) private readonly queue: Queue<SendReceiptJob>,
  ) {}

  publicUrl(orderId: string) {
    const base = this.config.get<string>('PUBLIC_BASE_URL') ?? `http://localhost:${this.config.get('PORT') ?? 3000}`;
    return `${base.replace(/\/$/, '')}/r/${this.tokens.sign(orderId)}`;
  }

  /** Antrekan pengiriman struk. Gagal kirim dicoba ulang otomatis; respons tidak menunggu penyedia pesan. */
  async send(user: AuthUser, orderId: string, targetRaw: string) {
    const order = await this.prisma.db.order.findUnique({ where: { id: orderId }, select: { id: true, outletId: true } });
    if (!order) throw AppException.notFound('Order tidak ditemukan');
    assertOutletAccess(user, order.outletId);

    const id = parseIdentifier(targetRaw);
    const channel = id.kind === 'email' ? 'EMAIL' : 'WHATSAPP';
    await this.queue.add(
      'send-receipt',
      { orderId, channel, target: id.value },
      { attempts: 5, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    );
    return { queued: true, channel, target: id.value, url: this.publicUrl(orderId) };
  }

  /** Tanpa konteks tenant (struk publik dan job latar): baca lewat jalur sistem, hanya untuk id yang sudah diverifikasi. */
  async load(orderId: string): Promise<ReceiptData | null> {
    const o = await this.prisma.system.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: {
        items: { where: { deletedAt: null }, orderBy: { id: 'asc' }, include: { modifiers: { where: { deletedAt: null }, orderBy: { id: 'asc' } } } },
        payments: { orderBy: { id: 'asc' } },
        outlet: true,
        tenant: true,
      },
    });
    if (!o) return null;
    const settings = (o.outlet.settings ?? {}) as { receiptFooter?: string };
    return {
      receiptNo: o.receiptNo, status: o.status, occurredAt: o.occurredAt, tenantName: o.tenant.name,
      outletName: o.outlet.name, outletAddress: o.outlet.address, outletPhone: o.outlet.phone,
      footer: settings.receiptFooter ?? null, timezone: o.outlet.timezone,
      items: o.items.map((i) => ({
        name: i.name, variantName: i.variantName, qty: i.qty, unitPrice: Number(i.unitPrice), discount: Number(i.discount),
        lineTotal: Number(i.lineTotal), note: i.note, modifiers: i.modifiers.map((m) => m.name),
      })),
      subtotal: Number(o.subtotal), discountTotal: Number(o.discountTotal), serviceTotal: Number(o.serviceTotal),
      taxTotal: Number(o.taxTotal), taxInclusive: o.taxInclusive, roundingTotal: Number(o.roundingTotal), total: Number(o.total),
      payments: o.payments.map((p) => ({
        method: p.method, amount: Number(p.amount), cashReceived: p.cashReceived == null ? null : Number(p.cashReceived),
        changeGiven: p.changeGiven == null ? null : Number(p.changeGiven), reference: p.reference,
      })),
    };
  }
}
