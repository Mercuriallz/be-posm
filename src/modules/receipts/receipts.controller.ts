import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiAcceptedResponse, ApiBearerAuth, ApiExcludeController, ApiHeader, ApiProperty, ApiTags } from '@nestjs/swagger';
import { KEY_HEADER } from '../../common/idempotency/key-header.js';
import { Throttle } from '@nestjs/throttler';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Public } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { ReceiptTokenService } from './receipt-token.service.js';
import { ReceiptsService } from './receipts.service.js';
import { receiptHtml } from './receipt.view.js';

export class SendReceiptDto {
  /** Email atau nomor HP (WhatsApp). Jenis saluran ditentukan dari isinya. */
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) target!: string;
}

export class SendReceiptResponseDto {
  @ApiProperty() queued!: boolean;
  @ApiProperty({ enum: ['WHATSAPP', 'EMAIL'] }) channel!: string;
  /** Tujuan setelah dinormalkan (nomor HP jadi 62...). */
  @ApiProperty() target!: string;
  /** Tautan struk publik yang ikut terkirim. */
  @ApiProperty() url!: string;
}

@ApiTags('Receipts') @ApiBearerAuth()
@Controller('receipts')
export class ReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  /** Kirim struk digital ke WhatsApp/email pelanggan (FR-24). Diantrekan, dengan percobaan ulang bila penyedia gagal. */
  @Post(':orderId/send') @Idempotent({ required: true }) @ApiHeader(KEY_HEADER) @HttpCode(202) @ApiAcceptedResponse({ type: SendReceiptResponseDto })
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(@CurrentUser() user: AuthUser, @Param('orderId', ParseUUIDPipe) orderId: string, @Body() dto: SendReceiptDto) {
    return this.receipts.send(user, orderId, dto.target);
  }
}

/** Struk publik di luar prefix /api/v1: tautan ini dibagikan ke pelanggan, jadi pendek dan berupa halaman HTML. */
@ApiExcludeController()
@Controller('r')
export class PublicReceiptController {
  constructor(
    private readonly tokens: ReceiptTokenService,
    private readonly receipts: ReceiptsService,
  ) {}

  @Public() @Get(':token')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
  async view(@Param('token') token: string) {
    const orderId = this.tokens.verify(token);
    const data = orderId ? await this.receipts.load(orderId) : null;
    // Token salah dan order tidak ada dijawab sama persis, supaya tidak jadi alat menebak id.
    if (!data) throw AppException.notFound('Struk tidak ditemukan', { code: ErrorCode.RECEIPT_TOKEN_INVALID });
    return receiptHtml(data);
  }
}
