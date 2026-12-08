import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CursorQuery } from '../../common/pagination.js';
import { StaffService } from './staff.service.js';
import { CreateStaffDto, ResetPinDto, SetRolesDto, UpdateStaffDto } from './staff.dto.js';

@ApiTags('Staff') @ApiBearerAuth() @Roles(Role.OWNER)
@Idempotent()
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get() list(@Query() q: CursorQuery) { return this.staff.list(q); }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string) { return this.staff.get(id); }
  @Post() create(@Body() dto: CreateStaffDto) { return this.staff.create(dto); }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStaffDto, @CurrentUser() actor: AuthUser) {
    return this.staff.update(id, dto, actor);
  }

  @Put(':id/roles')
  setRoles(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRolesDto, @CurrentUser() actor: AuthUser) {
    return this.staff.setRoles(id, dto.roles, actor);
  }

  @Post(':id/reset-pin')
  resetPin(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResetPinDto) {
    return this.staff.resetPin(id, dto.pin);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.staff.remove(id, actor);
  }
}
