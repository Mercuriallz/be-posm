import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { PublicReceiptController, ReceiptsController } from './receipts.controller.js';
import { ReceiptsProcessor } from './receipts.processor.js';
import { RECEIPT_QUEUE, ReceiptsService } from './receipts.service.js';
import { ReceiptTokenService } from './receipt-token.service.js';

@Module({
  imports: [BullModule.registerQueue({ name: RECEIPT_QUEUE })],
  controllers: [ReceiptsController, PublicReceiptController],
  providers: [ReceiptsService, ReceiptTokenService, ReceiptsProcessor],
})
export class ReceiptsModule {}
