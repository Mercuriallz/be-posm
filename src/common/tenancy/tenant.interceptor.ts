import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tenantStorage } from './tenant-context.js';
import type { AuthUser } from '../auth/auth-user.js';

/** Membungkus handler dalam AsyncLocalStorage agar Prisma extension tahu tenant aktif. */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = context.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user) return next.handle();
    return new Observable((subscriber) =>
      tenantStorage.run({ tenantId: user.tenantId, userId: user.userId, roles: user.roles }, () => {
        next.handle().subscribe(subscriber);
      }),
    );
  }
}
