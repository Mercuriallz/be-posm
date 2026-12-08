import { Injectable, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service.js';
import { StockLedgerService } from '../inventory/stock-ledger.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { EventResult, EventType, PushDto, PushEventDto } from './sync.dto.js';
import {
  CashMovedPayload, OrderCompletedPayload, OrderRefundedPayload, ShiftClosedPayload, ShiftOpenedPayload,
} from './events.dto.js';
import { RefundError, RefundsService } from '../sales/refunds.service.js';

/** Event ditolak karena alasan bisnis/validasi: disimpan di karantina, bukan dibuang. */
export class Rejection extends Error {
  constructor(readonly reason: string, message: string) {
    super(message);
  }
}

type Tx = Parameters<Parameters<PrismaService['tenantTx']>[0]>[0];
interface Ctx {
  tx: Tx;
  user: AuthUser;
  deviceId: string;
  outletId: string;
}

const PAYLOAD_CLASSES = {
  'shift.opened': ShiftOpenedPayload,
  'shift.closed': ShiftClosedPayload,
  'cash.moved': CashMovedPayload,
  'order.completed': OrderCompletedPayload,
  'order.refunded': OrderRefundedPayload,
} as const;

// Dalam satu batch: buka shift dulu, tutup shift terakhir, sisanya menurut waktu kejadian.
const PRIORITY: Record<EventType, number> = {
  'shift.opened': 0, 'cash.moved': 1, 'order.completed': 1, 'order.refunded': 1, 'shift.closed': 2,
};

const big = (n: number) => BigInt(n);

@Injectable()
export class SyncPushService {
  private readonly logger = new Logger(SyncPushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly refunds: RefundsService,
  ) {}

  async push(user: AuthUser, dto: PushDto) {
    const device = await this.prisma.db.device.findUnique({ where: { id: dto.deviceId } });
    if (!device) throw AppException.notFound('Perangkat tidak terdaftar', { code: ErrorCode.DEVICE_NOT_FOUND });
    assertOutletAccess(user, device.outletId);

    const order = dto.events
      .map((e, i) => ({ e, i }))
      .sort((a, b) =>
        PRIORITY[a.e.type] - PRIORITY[b.e.type] ||
        Date.parse(a.e.occurredAt) - Date.parse(b.e.occurredAt) ||
        a.i - b.i);

    // Hasil dicatat per posisi (bukan per id) supaya event dobel dalam satu batch tidak saling menimpa.
    const results: EventResult[] = Array.from({ length: dto.events.length });
    const seen = new Set<string>();
    for (const { e, i } of order) {
      if (seen.has(e.id)) {
        results[i] = { id: e.id, status: 'already_processed' };
        continue;
      }
      seen.add(e.id);
      results[i] = await this.processOne(user, device, e);
    }

    await this.prisma.db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    return { results };
  }

  private async processOne(user: AuthUser, device: { id: string; outletId: string }, ev: PushEventDto): Promise<EventResult> {
    try {
      return await this.prisma.tenantTx(async (tx) => {
        if (await tx.syncEvent.findUnique({ where: { id: ev.id } })) {
          return { id: ev.id, status: 'already_processed' as const };
        }
        const payload = await this.parse(ev);
        await this.handle(ev.type, { tx, user, deviceId: device.id, outletId: device.outletId }, payload);
        await tx.syncEvent.create({
          data: {
            id: ev.id, deviceId: device.id, type: ev.type, status: 'ACCEPTED',
            payload: ev.payload as never, occurredAt: new Date(ev.occurredAt),
          } as never,
        });
        return { id: ev.id, status: 'accepted' as const };
      });
    } catch (e) {
      if (e instanceof Rejection) return this.quarantine(device.id, ev, e.reason, e.message);
      const prismaCode = (e as { code?: string }).code;
      const meta = JSON.stringify((e as { meta?: unknown }).meta ?? '');
      if (prismaCode === 'P2002') {
        // Balapan: event sama diproses bersamaan oleh request lain.
        if (meta.includes('sync_event')) return { id: ev.id, status: 'already_processed' };
        if (meta.includes('qris_intent_id')) return this.quarantine(device.id, ev, 'QRIS_ALREADY_USED', 'Pembayaran QRIS ini sudah dipakai order lain');
        if (meta.includes('receipt_no')) return this.quarantine(device.id, ev, 'DUPLICATE_RECEIPT', 'Nomor struk sudah dipakai order lain');
        return this.quarantine(device.id, ev, 'DUPLICATE', 'Data dengan id yang sama sudah ada');
      }
      this.logger.error(`Event ${ev.id} (${ev.type}) gagal diproses`, e instanceof Error ? e.stack : String(e));
      return this.quarantine(device.id, ev, 'INTERNAL_ERROR', 'Gagal diproses di server');
    }
  }

  private async parse(ev: PushEventDto) {
    const instance = plainToInstance(PAYLOAD_CLASSES[ev.type] as never, ev.payload) as object;
    const errors = await validate(instance, { whitelist: true, forbidUnknownValues: true });
    if (errors.length) {
      const detail = errors.map((x) => `${x.property}: ${Object.values(x.constraints ?? { nested: 'tidak valid' }).join(', ')}`).join('; ');
      throw new Rejection('PAYLOAD_INVALID', detail.slice(0, 500));
    }
    return instance;
  }

  private async quarantine(deviceId: string, ev: PushEventDto, reason: string, message: string): Promise<EventResult> {
    try {
      await this.prisma.tenantTx((tx) =>
        tx.syncEvent.create({
          data: {
            id: ev.id, deviceId, type: ev.type, status: 'REJECTED', reason: `${reason}: ${message}`.slice(0, 500),
            payload: ev.payload as never, occurredAt: new Date(ev.occurredAt),
          } as never,
        }),
      );
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e; // sudah tercatat
    }
    return { id: ev.id, status: 'rejected', reason, message };
  }

  private handle(type: EventType, ctx: Ctx, payload: object) {
    switch (type) {
      case 'shift.opened': return this.shiftOpened(ctx, payload as ShiftOpenedPayload);
      case 'shift.closed': return this.shiftClosed(ctx, payload as ShiftClosedPayload);
      case 'cash.moved': return this.cashMoved(ctx, payload as CashMovedPayload);
      case 'order.completed': return this.orderCompleted(ctx, payload as OrderCompletedPayload);
      case 'order.refunded': return this.orderRefunded(ctx, payload as OrderRefundedPayload);
    }
  }

  // ---- Handler ---------------------------------------------------------------------------------

  private async shiftOpened({ tx, deviceId, outletId }: Ctx, p: ShiftOpenedPayload) {
    await tx.shift.create({
      data: {
        id: p.shiftId, outletId, deviceId, openedById: p.openedById,
        openedAt: new Date(p.openedAt), openingCash: big(p.openingCash),
      } as never,
    });
  }

  private async shiftClosed({ tx, outletId }: Ctx, p: ShiftClosedPayload) {
    const shift = await tx.shift.findUnique({ where: { id: p.shiftId } });
    if (!shift || shift.outletId !== outletId) throw new Rejection('SHIFT_NOT_FOUND', 'Shift tidak ditemukan di outlet ini');
    if (shift.closedAt) throw new Rejection('SHIFT_ALREADY_CLOSED', 'Shift sudah ditutup');
    await tx.shift.update({
      where: { id: p.shiftId },
      data: { closedAt: new Date(p.closedAt), closedById: p.closedById, closingCash: big(p.closingCash), note: p.note ?? null },
    });
  }

  private async cashMoved({ tx, outletId }: Ctx, p: CashMovedPayload) {
    await tx.cashMovement.create({
      data: {
        id: p.movementId, outletId, shiftId: p.shiftId, userId: p.userId, type: p.type,
        amount: big(p.amount), reason: p.reason, occurredAt: new Date(p.occurredAt),
      } as never,
    });
  }

  private async orderCompleted({ tx, deviceId, outletId }: Ctx, p: OrderCompletedPayload) {
    this.assertTotals(p);

    // Produk yang sudah dihapus tetap diterima (uang sudah berpindah, harga = snapshot perangkat);
    // hanya id yang tidak dikenal sama sekali yang ditolak.
    const ids = [...new Set(p.items.map((i) => i.productId))];
    const found = await tx.product.findMany({ where: { id: { in: ids }, deletedAt: undefined }, select: { id: true } });
    if (found.length !== ids.length) throw new Rejection('PRODUCT_UNKNOWN', 'Ada produk yang tidak dikenal di usaha ini');

    await this.assertQris(tx, outletId, p);

    await tx.order.create({
      data: {
        id: p.orderId, outletId, deviceId, shiftId: p.shiftId ?? null, cashierId: p.cashierId, receiptNo: p.receiptNo,
        status: 'COMPLETED', subtotal: big(p.subtotal), discountTotal: big(p.discountTotal), taxTotal: big(p.taxTotal),
        taxInclusive: p.taxInclusive, serviceTotal: big(p.serviceTotal), roundingTotal: big(p.roundingTotal),
        total: big(p.total), note: p.note ?? null, occurredAt: new Date(p.occurredAt),
      } as never,
    });
    await tx.orderItem.createMany({
      data: p.items.map((i) => ({
        id: i.id, orderId: p.orderId, productId: i.productId, variantId: i.variantId ?? null, name: i.name,
        variantName: i.variantName ?? null, unitPrice: big(i.unitPrice), qty: i.qty, discount: big(i.discount),
        lineTotal: big(i.lineTotal), note: i.note ?? null,
      })) as never,
    });
    const mods = p.items.flatMap((i) =>
      i.modifiers.map((m, idx) => ({
        // Id turunan deterministik dari id baris, supaya kirim ulang tidak menggandakan modifier.
        id: deriveId(i.id, idx), orderItemId: i.id, optionId: m.optionId ?? null, name: m.name, priceDelta: big(m.priceDelta),
      })),
    );
    if (mods.length) await tx.orderItemModifier.createMany({ data: mods as never });
    await tx.payment.createMany({
      data: p.payments.map((pay) => ({
        id: pay.id, orderId: p.orderId, method: pay.method, amount: big(pay.amount),
        cashReceived: pay.cashReceived == null ? null : big(pay.cashReceived),
        changeGiven: pay.changeGiven == null ? null : big(pay.changeGiven),
        reference: pay.reference ?? null, qrisIntentId: pay.qrisIntentId ?? null,
        occurredAt: new Date(p.occurredAt),
      })) as never,
    });
    // Stok bahan berkurang menurut resep, di transaksi yang sama dengan order. Boleh minus (penjualan offline).
    await this.ledger.deductForSale(tx, outletId, new Date(p.occurredAt), p.items);
  }

  private async orderRefunded({ tx, user, outletId }: Ctx, p: OrderRefundedPayload) {
    try {
      await this.refunds.refundInTx(tx, {
        refundId: p.refundId, orderId: p.orderId, outletId, shiftId: p.shiftId ?? null,
        requestedById: user.userId, approvedById: p.approvedById, reason: p.reason, occurredAt: new Date(p.occurredAt),
      });
    } catch (e) {
      if (e instanceof RefundError) throw new Rejection(e.reason, e.message);
      throw e;
    }
  }

  /** Pembayaran QRIS hanya sah bila intent-nya sudah dikonfirmasi gateway (PAID), nominalnya sama, dan belum dipakai. */
  private async assertQris(tx: Tx, outletId: string, p: OrderCompletedPayload) {
    for (const pay of p.payments.filter((x) => x.method === 'QRIS')) {
      const bad = (m: string) => new Rejection('QRIS_NOT_CONFIRMED', m);
      if (!pay.qrisIntentId) throw bad('Pembayaran QRIS tanpa qrisIntentId');
      const intent = await tx.qrisIntent.findUnique({ where: { id: pay.qrisIntentId } });
      if (!intent || intent.outletId !== outletId) throw bad('QRIS tidak dikenal di outlet ini');
      if (intent.status !== 'PAID') throw bad(`QRIS belum lunas (status ${intent.status})`);
      if (Number(intent.amount) !== pay.amount) throw bad(`Nominal QRIS ${intent.amount} tidak sama dengan pembayaran ${pay.amount}`);
      if (await tx.payment.findFirst({ where: { qrisIntentId: intent.id } })) {
        throw new Rejection('QRIS_ALREADY_USED', 'Pembayaran QRIS ini sudah dipakai order lain');
      }
    }
  }

  /** Server tidak menghitung ulang pajak/service (harga & aturan = snapshot perangkat), tapi angkanya harus konsisten. */
  private assertTotals(p: OrderCompletedPayload) {
    const bad = (m: string) => new Rejection('TOTAL_MISMATCH', m);

    let gross = 0, lineDiscounts = 0;
    for (const i of p.items) {
      if (i.discount > i.unitPrice * i.qty) throw bad(`Diskon baris ${i.id} melebihi harga`);
      if (i.lineTotal !== i.unitPrice * i.qty - i.discount) throw bad(`Total baris ${i.id} tidak cocok`);
      gross += i.unitPrice * i.qty;
      lineDiscounts += i.discount;
    }
    if (gross !== p.subtotal) throw bad('Subtotal tidak sama dengan jumlah baris');
    if (p.discountTotal < lineDiscounts || p.discountTotal > p.subtotal) throw bad('Total diskon tidak valid');

    const base = p.subtotal - p.discountTotal;
    const expected = base + p.serviceTotal + (p.taxInclusive ? 0 : p.taxTotal) + p.roundingTotal;
    if (expected !== p.total) throw bad(`Total ${p.total} tidak sama dengan hitungan server ${expected}`);

    const paid = p.payments.reduce((s, x) => s + x.amount, 0);
    if (paid !== p.total) throw new Rejection('PAYMENT_MISMATCH', `Pembayaran ${paid} tidak sama dengan total ${p.total}`);
    for (const pay of p.payments) {
      if (pay.method === 'CASH' && pay.cashReceived != null) {
        if (pay.cashReceived < pay.amount) throw new Rejection('PAYMENT_MISMATCH', 'Uang diterima kurang dari tagihan tunai');
        if ((pay.changeGiven ?? 0) !== pay.cashReceived - pay.amount) throw new Rejection('PAYMENT_MISMATCH', 'Kembalian tidak cocok');
      }
    }
  }
}

/** UUID deterministik dari (id induk, indeks): ganti 4 hex terakhir dengan indeks. Cukup unik untuk <= 65.535 anak. */
function deriveId(parent: string, index: number) {
  return parent.slice(0, -4) + index.toString(16).padStart(4, '0');
}
