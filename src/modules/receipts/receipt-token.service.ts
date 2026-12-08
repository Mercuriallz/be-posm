import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Token struk publik: `{orderId}.{HMAC}`. Tanpa penyimpanan; siapa pun yang memegang tautan bisa melihat struk
 * (itu tujuannya, seperti struk digital pada umumnya), tapi id order tidak bisa ditebak-tebak karena butuh HMAC-nya.
 */
@Injectable()
export class ReceiptTokenService {
  private readonly key: string;

  constructor(config: ConfigService) {
    this.key = config.getOrThrow<string>('JWT_VERIFICATION_SECRET');
  }

  private mac(orderId: string) {
    return createHmac('sha256', this.key).update(`receipt:${orderId}`).digest('base64url').slice(0, 32);
  }

  sign(orderId: string) {
    return `${orderId}.${this.mac(orderId)}`;
  }

  /** Mengembalikan orderId bila token sah, selain itu null. */
  verify(token: string): string | null {
    const [orderId, mac, extra] = token.split('.');
    if (!orderId || !mac || extra !== undefined || !/^[0-9a-f-]{36}$/i.test(orderId)) return null;
    const expected = Buffer.from(this.mac(orderId));
    const given = Buffer.from(mac);
    return expected.length === given.length && timingSafeEqual(expected, given) ? orderId : null;
  }
}
