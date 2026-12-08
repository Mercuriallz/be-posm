import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';

export interface QrisCharge {
  /** Id transaksi di sisi gateway. */
  providerRef: string;
  /** Isi QR (string EMV QRIS) yang dirender perangkat. */
  qrString: string;
}

export interface GatewayEvent {
  providerRef: string;
  status: 'PAID' | 'EXPIRED';
  amount: number;
}

/**
 * Adapter payment gateway. Logika bisnis hanya bicara dengan kelas ini, jadi Midtrans/Xendit bisa dipasang
 * dengan satu implementasi baru tanpa menyentuh QrisService.
 */
export abstract class PaymentProvider {
  /** Provider sandbox: tanpa uang sungguhan, pembayaran bisa disimulasikan. */
  abstract readonly sandbox: boolean;
  abstract createQris(input: { amount: number; expiresAt: Date }): Promise<QrisCharge>;
  /** Tanya gateway; `null` = gateway tidak bisa ditanya (andalkan webhook). */
  abstract getStatus(providerRef: string): Promise<'PENDING' | 'PAID' | 'EXPIRED' | null>;
  /** Verifikasi tanda tangan webhook. Harus melempar WEBHOOK_SIGNATURE_INVALID bila tidak sah. */
  abstract verifyWebhook(body: Record<string, unknown>): GatewayEvent;
}

const invalid = () => AppException.unauthorized('Tanda tangan webhook tidak valid', ErrorCode.WEBHOOK_SIGNATURE_INVALID);

/**
 * Provider pengembangan/uji. Webhook ditandatangani HMAC-SHA256 atas `providerRef|status|amount`
 * dengan `PAYMENT_WEBHOOK_SECRET` (bentuk yang sama dengan skema signature Midtrans: field penting + secret).
 */
@Injectable()
export class SandboxPaymentProvider extends PaymentProvider {
  readonly sandbox = true;
  private readonly secret: string;

  constructor(config: ConfigService) {
    super();
    // Tanpa PAYMENT_WEBHOOK_SECRET, turunkan dari secret JWT (domain terpisah) supaya tidak pernah kosong.
    this.secret =
      config.get<string>('PAYMENT_WEBHOOK_SECRET') ||
      createHmac('sha256', config.getOrThrow<string>('JWT_VERIFICATION_SECRET')).update('payment-webhook').digest('hex');
  }

  sign(providerRef: string, status: string, amount: number) {
    return createHmac('sha256', this.secret).update(`${providerRef}|${status}|${amount}`).digest('hex');
  }

  createQris({ amount }: { amount: number; expiresAt: Date }): Promise<QrisCharge> {
    const providerRef = `sbx_${randomUUID()}`;
    return Promise.resolve({ providerRef, qrString: `SANDBOX-QRIS|${providerRef}|${amount}` });
  }

  getStatus(): Promise<null> {
    return Promise.resolve(null);
  }

  verifyWebhook(body: Record<string, unknown>): GatewayEvent {
    const { providerRef, status, amount, signature } = body;
    if (typeof providerRef !== 'string' || typeof signature !== 'string' || typeof amount !== 'number' || !Number.isInteger(amount)) {
      throw invalid();
    }
    if (status !== 'PAID' && status !== 'EXPIRED') throw invalid();
    const expected = Buffer.from(this.sign(providerRef, status, amount));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw invalid();
    return { providerRef, status, amount };
  }
}
