import { Module } from '@nestjs/common';
import { PaymentProvider, SandboxPaymentProvider } from './payment.provider.js';
import { PaymentsController, WebhooksController } from './payments.controller.js';
import { QrisService } from './qris.service.js';

@Module({
  controllers: [PaymentsController, WebhooksController],
  providers: [{ provide: PaymentProvider, useClass: SandboxPaymentProvider }, QrisService],
  exports: [PaymentProvider],
})
export class PaymentsModule {}
