import type { Role } from '../../generated/prisma/client.js';

export interface AuthUser {
  userId: string;
  tenantId: string;
  roles: { outletId: string; role: Role }[];
}

export interface AccessTokenPayload {
  sub: string;
  tid: string;
  roles: { o: string; r: Role }[];
}

export const isOwner = (u: Pick<AuthUser, 'roles'>) => u.roles.some((r) => r.role === 'OWNER');
