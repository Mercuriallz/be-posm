import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../errors/app.exception.js';
import { IS_PUBLIC } from './decorators.js';
import type { AccessTokenPayload, AuthUser } from './auth-user.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) {
      return true;
    }
    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw AppException.unauthorized();

    try {
      const p = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow('JWT_ACCESS_SECRET'),
      });
      if (!p.sub || !p.tid) throw new Error('bad payload');
      req.user = {
        userId: p.sub,
        tenantId: p.tid,
        roles: (p.roles ?? []).map((r) => ({ outletId: r.o, role: r.r })),
      } satisfies AuthUser;
      return true;
    } catch {
      throw AppException.unauthorized('Sesi sudah habis, silakan masuk lagi');
    }
  }
}
