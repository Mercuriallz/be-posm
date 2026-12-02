import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './common/auth/decorators.js';
import { PrismaService } from './prisma/prisma.service.js';

@ApiExcludeController()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public() @Get()
  async check() {
    await this.prisma.ping();
    return { status: 'ok' };
  }
}
