import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { BusinessType, Role } from '../../generated/prisma/client.js';
import { Roles } from '../../common/auth/decorators.js';
import { PrismaService } from '../../prisma/prisma.service.js';

class UpdateTenantDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100)
  name?: string;

  @IsOptional() @IsEnum(BusinessType)
  businessType?: BusinessType;
}

const select = { id: true, name: true, businessType: true, subscriptionStatus: true, trialEndsAt: true } as const;

@ApiTags('Tenant') @ApiBearerAuth()
@Controller('tenant')
export class TenantController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  get() {
    return this.prisma.db.tenant.findFirstOrThrow({ select });
  }

  @Patch() @Roles(Role.OWNER)
  async update(@Body() dto: UpdateTenantDto) {
    // Filter tenant disuntik otomatis; updateMany lalu baca ulang karena where unik butuh id.
    await this.prisma.db.tenant.updateMany({ data: dto });
    return this.prisma.db.tenant.findFirstOrThrow({ select });
  }
}
