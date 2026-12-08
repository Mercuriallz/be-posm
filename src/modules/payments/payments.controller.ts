import { Body, Controller, HttpCode, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser, Public } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CreateQrisDto, QrisIntentDto } from './payments.dto.js';
import { QrisService } from './qris.service.js';

/** Tanpa @Roles: kasir (token PIN-login), manajer, dan owner semuanya boleh menagih; akses outlet tetap diperiksa. */
@ApiTags('Payments') @ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly qris: QrisService) {}

  /** Buat tagihan QRIS dinamis. Idempoten menurut `id` dari perangkat. Perangkat lalu polling status tiap 2-3 detik. */
  @Post('qris') @HttpCode(201) @ApiCreatedResponse({ type: QrisIntentDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateQrisDto) { return this.qris.create(user, dto); }

  @Get(':id/status') @ApiOkResponse({ type: QrisIntentDto })
  status(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.qris.status(user, id); }

  /** Hanya provider sandbox di luar produksi (selain itu 404): menandai tagihan lunas seolah webhook datang. */
  @Post(':id/sandbox-pay') @HttpCode(200) @ApiOkResponse({ type: QrisIntentDto })
  sandboxPay(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.qris.sandboxPay(user, id); }
}

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly qris: QrisService) {}

  /** Dipanggil payment gateway. Dikunci tanda tangan, bukan token; diterima berulang tanpa efek ganda. */
  @Public() @SkipThrottle() @Post('payment-gateway') @HttpCode(200)
  @ApiBody({ schema: { type: 'object', example: { providerRef: 'sbx_...', status: 'PAID', amount: 25000, signature: '...' } } })
  @ApiOkResponse({ schema: { type: 'object', properties: { ok: { type: 'boolean' }, ignored: { type: 'boolean' } } } })
  gateway(@Body() body: Record<string, unknown>) { return this.qris.applyWebhook(body); }
}
