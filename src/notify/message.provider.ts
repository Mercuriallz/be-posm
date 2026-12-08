import { Injectable, Logger } from '@nestjs/common';

/** Adapter pengiriman pesan (WhatsApp/SMS/email). Penyedia bisa diganti tanpa menyentuh logika bisnis. */
export abstract class MessageProvider {
  abstract sendOtp(target: string, code: string): Promise<void>;
  /** Kirim struk digital. `text` sudah siap kirim (berisi tautan struk publik). */
  abstract sendReceipt(channel: 'WHATSAPP' | 'EMAIL', target: string, url: string, text: string, receiptNo: string): Promise<void>;
}

/** Provider development: hanya mencetak ke log. */
@Injectable()
export class ConsoleMessageProvider extends MessageProvider {
  private readonly logger = new Logger('MessageProvider');

  sendOtp(target: string, code: string): Promise<void> {
    this.logger.log(`OTP untuk ${target}: ${code}`);
    return Promise.resolve();
  }

  sendReceipt(channel: string, target: string, url: string, _text: string, receiptNo: string): Promise<void> {
    this.logger.log(`Struk ${receiptNo} via ${channel} ke ${target}: ${url}`);
    return Promise.resolve();
  }
}
