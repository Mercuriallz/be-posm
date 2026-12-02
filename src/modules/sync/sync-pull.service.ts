import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { currentTenant } from '../../common/tenancy/tenant-context.js';

export type Entity =
  | 'outlet' | 'staff' | 'category' | 'product' | 'variant'
  | 'modifierGroup' | 'modifierOption' | 'productModifierGroup' | 'outletPrice';

export interface Change {
  entity: Entity;
  op: 'upsert' | 'delete';
  seq: number;
  /** Untuk `delete` hanya `{ id }`. */
  data: Record<string, unknown>;
}

const MAX_BOOTSTRAP_ROWS = 50_000;

/** Buang kolom internal sebelum dikirim ke perangkat. */
function clean<T extends Record<string, unknown>>(row: T) {
  const { tenantId: _t, changeSeq: _s, createdAt: _c, updatedAt: _u, ...rest } = row as Record<string, unknown>;
  return rest;
}

@Injectable()
export class SyncPullService {
  constructor(private readonly prisma: PrismaService) {}

  /** Nilai change_seq terbaru milik tenant (0 bila belum ada perubahan). */
  async currentSeq(): Promise<number> {
    const tenantId = currentTenant()!.tenantId;
    const row = await this.prisma.db.tenantChangeSeq.findUnique({ where: { tenantId } });
    return Number(row?.seq ?? 0n);
  }

  /**
   * Perubahan master data setelah `cursor`, urut menurut seq, termasuk baris yang dihapus.
   * Tiap tabel disumbang paling banyak limit+1 baris terendah, jadi hasil gabungan terurut selalu lengkap
   * sampai baris terakhir yang diambil (tidak ada celah).
   */
  async pull(user: AuthUser, outletId: string, cursor: number, limit: number) {
    assertOutletAccess(user, outletId);
    const outlet = await this.prisma.db.outlet.findUnique({ where: { id: outletId } });
    if (!outlet) throw AppException.notFound('Outlet tidak ditemukan');

    const db = this.prisma.db;
    const after = { changeSeq: { gt: BigInt(cursor) } };
    const q = { orderBy: { changeSeq: 'asc' as const }, take: limit + 1 };
    const withDeleted = { deletedAt: undefined };

    const [outlets, roles, users, categories, products, variants, groups, options, pmg, prices] = await Promise.all([
      db.outlet.findMany({ where: { ...after, id: outletId, ...withDeleted }, ...q }),
      db.userOutletRole.findMany({ where: { ...after, outletId, ...withDeleted }, ...q }),
      // User yang berubah (nama, PIN, aktif) dan punya peran di outlet ini.
      db.user.findMany({ where: { ...after, outletRoles: { some: { outletId, deletedAt: null } }, ...withDeleted }, ...q }),
      db.category.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.product.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.variant.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.modifierGroup.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.modifierOption.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.productModifierGroup.findMany({ where: { ...after, ...withDeleted }, ...q }),
      db.outletPrice.findMany({ where: { ...after, outletId, ...withDeleted }, ...q }),
    ]);

    const changes: Change[] = [];
    const push = (entity: Entity, rows: { id: string; changeSeq: bigint; deletedAt: Date | null }[], map = (r: any) => clean(r)) => {
      for (const r of rows) {
        changes.push({
          entity, seq: Number(r.changeSeq),
          op: r.deletedAt ? 'delete' : 'upsert',
          data: r.deletedAt ? { id: r.id } : map(r),
        });
      }
    };
    push('outlet', outlets);
    push('category', categories);
    push('product', products);
    push('variant', variants);
    push('modifierGroup', groups);
    push('modifierOption', options);
    push('productModifierGroup', pmg);
    push('outletPrice', prices);

    // Staf: baris peran (peran berubah/dicabut) + baris user (nama/PIN/aktif berubah).
    const userIds = [...new Set(roles.map((r) => r.userId))];
    const roleUsers = userIds.length ? await db.user.findMany({ where: { id: { in: userIds }, ...withDeleted } }) : [];
    const userById = new Map([...users, ...roleUsers].map((u) => [u.id, u]));
    const activeRoleOf = new Map<string, string>();
    if (users.length) {
      const rs = await db.userOutletRole.findMany({ where: { outletId, userId: { in: users.map((u) => u.id) } } });
      rs.forEach((r) => activeRoleOf.set(r.userId, r.role));
    }
    for (const r of roles) {
      const u = userById.get(r.userId);
      changes.push({
        entity: 'staff', seq: Number(r.changeSeq),
        op: r.deletedAt || !u || u.deletedAt ? 'delete' : 'upsert',
        data: r.deletedAt || !u || u.deletedAt ? { id: r.userId } : staffRow(u, r.role),
      });
    }
    for (const u of users) {
      const role = activeRoleOf.get(u.id);
      if (!role) continue;
      changes.push({ entity: 'staff', seq: Number(u.changeSeq), op: u.deletedAt ? 'delete' : 'upsert', data: u.deletedAt ? { id: u.id } : staffRow(u, role) });
    }

    changes.sort((a, b) => a.seq - b.seq);
    const page = changes.slice(0, limit);
    const hasMore = changes.length > limit;
    const nextCursor = page.length ? page[page.length - 1]!.seq : cursor;
    return { changes: page, nextCursor, hasMore };
  }

  /**
   * Snapshot awal: semua data terkini dikelompokkan per entitas (tanpa baris terhapus), plus `cursor`
   * untuk dipakai pada pull berikutnya. Untuk usaha besar, pakai pull dari cursor 0 yang berhalaman.
   */
  async bootstrap(user: AuthUser, outletId: string) {
    const cursor = await this.currentSeq(); // dibaca sebelum data: perubahan sesudahnya ikut tertarik di pull berikutnya
    const grouped: Record<Entity, Record<string, unknown>[]> = {
      outlet: [], staff: [], category: [], product: [], variant: [],
      modifierGroup: [], modifierOption: [], productModifierGroup: [], outletPrice: [],
    };
    let from = 0, total = 0;
    for (;;) {
      const page = await this.pull(user, outletId, from, 500);
      for (const c of page.changes) {
        if (c.seq > cursor) continue;
        if (c.op === 'upsert') grouped[c.entity].push(c.data);
      }
      total += page.changes.length;
      if (total > MAX_BOOTSTRAP_ROWS) {
        throw new AppException('INTERNAL', 'Data terlalu besar untuk bootstrap; gunakan /sync/pull', 413);
      }
      if (!page.hasMore) break;
      from = page.nextCursor;
    }
    // Satu baris terakhir per id (staf bisa muncul dari dua sumber).
    for (const k of Object.keys(grouped) as Entity[]) {
      grouped[k] = [...new Map(grouped[k].map((r) => [r.id as string, r])).values()];
    }
    return { cursor, ...grouped };
  }
}

function staffRow(u: { id: string; name: string; isActive: boolean; pinHash: string | null }, role: string) {
  // pinHash dikirim agar perangkat bisa verifikasi PIN offline (sesuai PRD). Argon2id, tidak pernah PIN asli.
  return { id: u.id, name: u.name, role, isActive: u.isActive, pinHash: u.pinHash };
}
