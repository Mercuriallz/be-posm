import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { KEY_HEADER } from '../../common/idempotency/key-header.js';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { OrdersService } from './orders.service.js';
import { RefundsService } from './refunds.service.js';
import { ShiftsService } from './shifts.service.js';
import { OrderDetailDto, OrderPageDto, RefundResponseDto, ShiftPageDto, ShiftSummaryDto } from './sales.response.dto.js';
import { OrderListQuery, RefundDto, ShiftListQuery } from './sales.dto.js';

@ApiTags('Orders') @ApiBearerAuth() @Roles(Role.OWNER, Role.MANAGER)
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService, private readonly refunds: RefundsService) {}

  @Get() @ApiOkResponse({ type: OrderPageDto })
  list(@CurrentUser() user: AuthUser, @Query() q: OrderListQuery) { return this.orders.list(user, q); }
  @Get(':id') @ApiOkResponse({ type: OrderDetailDto })
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.orders.get(user, id); }

  /**
   * Refund penuh (FR-25). Boleh dipanggil kasir (token PIN-login) maupun owner/manajer, tapi selalu butuh PIN
   * owner/manajer sebagai penyetuju. Stok dikembalikan otomatis. Percobaan PIN dibatasi 10x/menit.
   */
  @Post(':id/refund') @Idempotent({ required: true }) @ApiHeader(KEY_HEADER) @HttpCode(201) @Roles(Role.OWNER, Role.MANAGER, Role.CASHIER)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiCreatedResponse({ type: RefundResponseDto })
  refund(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto) {
    return this.refunds.refund(user, id, dto);
  }
}

@ApiTags('Shifts') @ApiBearerAuth() @Roles(Role.OWNER, Role.MANAGER)
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get() @ApiOkResponse({ type: ShiftPageDto })
  list(@CurrentUser() user: AuthUser, @Query() q: ShiftListQuery) { return this.shifts.list(user, q); }
  @Get(':id/summary') @ApiOkResponse({ type: ShiftSummaryDto })
  summary(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.shifts.summary(user, id); }
}
