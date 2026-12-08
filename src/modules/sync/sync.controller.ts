import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiExtraModels, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { SyncPullService } from './sync-pull.service.js';
import { SyncPushService } from './sync-push.service.js';
import { SyncRejectedService } from './sync-rejected.service.js';
import {
  CashMovedPayload, OrderCompletedPayload, OrderItemPayload, OrderModifierPayload, OrderPaymentPayload, OrderRefundedPayload, ShiftClosedPayload, ShiftOpenedPayload,
} from './events.dto.js';
import { BootstrapResponseDto, PullResponseDto, PushResponseDto, RejectedPageDto } from './sync.response.dto.js';
import { BootstrapQuery, PullQuery, PushDto, RejectedQuery } from './sync.dto.js';

// Payload per `type` event push; skema ini dipublikasikan agar klien bisa membuat tipenya.
@ApiExtraModels(ShiftOpenedPayload, ShiftClosedPayload, CashMovedPayload, OrderCompletedPayload, OrderItemPayload, OrderModifierPayload, OrderPaymentPayload, OrderRefundedPayload)
@ApiTags('Sync') @ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(
    private readonly pull: SyncPullService,
    private readonly pushSvc: SyncPushService,
    private readonly rejected: SyncRejectedService,
  ) {}

  @Get('bootstrap') @ApiOkResponse({ type: BootstrapResponseDto })
  bootstrap(@CurrentUser() user: AuthUser, @Query() q: BootstrapQuery) {
    return this.pull.bootstrap(user, q.outletId);
  }

  @Get('pull') @ApiOkResponse({ type: PullResponseDto })
  pullChanges(@CurrentUser() user: AuthUser, @Query() q: PullQuery) {
    return this.pull.pull(user, q.outletId, q.cursor, q.limit);
  }

  @Post('push') @HttpCode(200) @ApiOkResponse({ type: PushResponseDto }) @Throttle({ default: { limit: 60, ttl: 60_000 } })
  push(@CurrentUser() user: AuthUser, @Body() dto: PushDto) {
    return this.pushSvc.push(user, dto);
  }

  /** Event yang ditolak server (karantina), untuk ditinjau owner/manajer. */
  @Get('rejected') @Roles(Role.OWNER, Role.MANAGER) @ApiOkResponse({ type: RejectedPageDto })
  listRejected(@CurrentUser() user: AuthUser, @Query() q: RejectedQuery) {
    return this.rejected.list(user, q);
  }
}
