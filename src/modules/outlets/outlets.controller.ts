import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CursorQuery } from '../../common/pagination.js';
import { OutletsService } from './outlets.service.js';
import { CreateOutletDto, OutletSettingsDto, UpdateOutletDto } from './outlets.dto.js';

@ApiTags('Outlets') @ApiBearerAuth()
@Idempotent()
@Controller('outlets')
export class OutletsController {
  constructor(private readonly outlets: OutletsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: CursorQuery) {
    return this.outlets.list(user, q);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.outlets.get(user, id);
  }

  @Post() @Roles(Role.OWNER)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOutletDto) {
    return this.outlets.create(dto, user);
  }

  @Patch(':id') @Roles(Role.OWNER)
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOutletDto) {
    return this.outlets.update(user, id, dto);
  }

  @Patch(':id/settings') @Roles(Role.OWNER)
  settings(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OutletSettingsDto) {
    return this.outlets.updateSettings(user, id, dto);
  }

  @Delete(':id') @Roles(Role.OWNER)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.outlets.remove(user, id);
  }
}
