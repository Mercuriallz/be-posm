import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '../../generated/prisma/client.js';

export interface TenantContext {
  tenantId: string;
  userId: string;
  roles: { outletId: string; role: Role }[];
}

/** tenant_id selalu datang dari JWT, tidak pernah dari body/query. */
export const tenantStorage = new AsyncLocalStorage<TenantContext>();

export function currentTenant(): TenantContext | undefined {
  return tenantStorage.getStore();
}
