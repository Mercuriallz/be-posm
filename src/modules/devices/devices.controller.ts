import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { DevicesService } from './devices.service.js';
import { DeviceDto, OkDto } from './devices.response.dto.js';
import { RegisterDeviceDto } from './devices.dto.js';

class DeviceListQuery {
  @IsOptional() @IsUUID() outletId?: string;
}

@ApiTags('Devices') @ApiBearerAuth()
@Idempotent()
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('register') @Roles(Role.OWNER, Role.MANAGER) @ApiCreatedResponse({ type: DeviceDto })
  register(@CurrentUser() user: AuthUser, @Body() dto: RegisterDeviceDto) {
    return this.devices.register(user, dto);
  }

  @Get() @Roles(Role.OWNER, Role.MANAGER) @ApiOkResponse({ type: [DeviceDto] })
  list(@CurrentUser() user: AuthUser, @Query() q: DeviceListQuery) {
    return this.devices.list(user, q.outletId);
  }

  @Delete(':id') @Roles(Role.OWNER, Role.MANAGER) @ApiOkResponse({ type: OkDto })
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.devices.remove(user, id);
  }
}
