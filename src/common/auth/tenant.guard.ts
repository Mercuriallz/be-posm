import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../errors/app.exception.js';
import { IS_PUBLIC } from './decorators.js';

/** Endpoint non-publik wajib punya tenant dari JWT. Konteks DB disetel oleh TenantInterceptor. */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) {
      return true;
    }
    const user = context.switchToHttp().getRequest().user;
    if (!user?.tenantId) throw AppException.forbidden('Akun tidak terhubung ke usaha');
    return true;
  }
}
