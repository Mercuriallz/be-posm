import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { OrdersService } from './orders.service.js';
import { ShiftsService } from './shifts.service.js';
import { OrderDetailDto, OrderPageDto, ShiftPageDto, ShiftSummaryDto } from './sales.response.dto.js';
import { OrderListQuery, ShiftListQuery } from './sales.dto.js';

@ApiTags('Orders') @ApiBearerAuth() @Roles(Role.OWNER, Role.MANAGER)
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get() @ApiOkResponse({ type: OrderPageDto })
  list(@CurrentUser() user: AuthUser, @Query() q: OrderListQuery) { return this.orders.list(user, q); }
  @Get(':id') @ApiOkResponse({ type: OrderDetailDto })
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.orders.get(user, id); }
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
