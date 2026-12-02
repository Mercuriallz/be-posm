import { AppException, ErrorCode } from '../errors/app.exception.js';
import { isOwner, type AuthUser } from './auth-user.js';

/** Owner boleh semua outlet; peran lain hanya outlet yang ditugaskan. */
export const canAccessOutlet = (user: AuthUser, outletId: string) =>
  isOwner(user) || user.roles.some((r) => r.outletId === outletId);

export function assertOutletAccess(user: AuthUser, outletId: string) {
  if (!canAccessOutlet(user, outletId)) {
    throw AppException.forbidden('Kamu tidak punya akses ke outlet ini', ErrorCode.OUTLET_FORBIDDEN);
  }
}

/** Filter Prisma untuk daftar yang dibatasi outlet. `undefined` = tidak dibatasi (owner). */
export const outletScope = (user: AuthUser): { in: string[] } | undefined =>
  isOwner(user) ? undefined : { in: user.roles.map((r) => r.outletId) };
