import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { MessageProvider } from '../../notify/message.provider.js';
import { RECEIPT_QUEUE, ReceiptsService, type SendReceiptJob } from './receipts.service.js';
import { receiptText } from './receipt.view.js';

@Processor(RECEIPT_QUEUE)
export class ReceiptsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReceiptsProcessor.name);

  constructor(
    private readonly receipts: ReceiptsService,
    private readonly messages: MessageProvider,
  ) {
    super();
  }

  async process(job: Job<SendReceiptJob>) {
    const { orderId, channel, target } = job.data;
    const data = await this.receipts.load(orderId);
    if (!data) {
      this.logger.warn(`Struk ${orderId} tidak ditemukan; job dibuang`);
      return; // order hilang: mencoba ulang tidak akan membantu
    }
    const url = this.receipts.publicUrl(orderId);
    await this.messages.sendReceipt(channel, target, url, receiptText(data, url), data.receiptNo);
  }
}
