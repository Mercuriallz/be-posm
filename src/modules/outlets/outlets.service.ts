import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { isOwner, type AuthUser } from '../../common/auth/auth-user.js';
import { CursorQuery, cursorArgs, toPage } from '../../common/pagination.js';
import { outletCodeFrom } from '../auth/auth.service.js';
import type { CreateOutletDto, OutletSettingsDto, UpdateOutletDto } from './outlets.dto.js';

@Injectable()
export class OutletsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Owner melihat semua outlet; manajer hanya outlet yang ditugaskan. */
  private visible(user: AuthUser): Prisma.OutletWhereInput {
    return isOwner(user) ? {} : { id: { in: user.roles.map((r) => r.outletId) } };
  }

  async list(user: AuthUser, q: CursorQuery) {
    const rows = await this.prisma.db.outlet.findMany({ where: this.visible(user), ...cursorArgs(q) });
    return toPage(rows, q.limit);
  }

  async get(user: AuthUser, id: string) {
    const outlet = await this.prisma.db.outlet.findFirst({ where: { id, ...this.visible(user) } });
    if (!outlet) throw AppException.notFound('Outlet tidak ditemukan');
    return outlet;
  }

  async create(dto: CreateOutletDto, user: AuthUser) {
    const code = dto.code ?? (await this.uniqueCode(outletCodeFrom(dto.name)));
    try {
      return await this.prisma.tenantTx(async (tx) => {
        const outlet = await tx.outlet.create({
          data: { name: dto.name, code, address: dto.address, phone: dto.phone, timezone: dto.timezone } as any,
        });
        // Pembuat (owner) otomatis punya akses ke outlet baru.
        await tx.userOutletRole.create({
          data: { userId: user.userId, outletId: outlet.id, role: Role.OWNER } as any,
        });
        return outlet;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw AppException.conflict(ErrorCode.OUTLET_CODE_TAKEN, `Kode outlet ${code} sudah dipakai`);
      }
      throw e;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateOutletDto) {
    await this.get(user, id);
    return this.prisma.db.outlet.update({ where: { id }, data: dto });
  }

  async updateSettings(user: AuthUser, id: string, dto: OutletSettingsDto) {
    const outlet = await this.get(user, id);
    // Field DTO yang tidak dikirim bernilai undefined (class field); jangan biarkan menimpa nilai lama.
    const patch = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
    const settings = { ...(outlet.settings as object), ...patch };
    return this.prisma.db.outlet.update({ where: { id }, data: { settings } });
  }

  async remove(user: AuthUser, id: string) {
    await this.get(user, id);
    const count = await this.prisma.db.outlet.count();
    if (count <= 1) {
      throw AppException.conflict(ErrorCode.LAST_OUTLET, 'Outlet terakhir tidak bisa dihapus');
    }
    const now = new Date();
    await this.prisma.tenantTx(async (tx) => {
      await tx.userOutletRole.updateMany({ where: { outletId: id }, data: { deletedAt: now } });
      await tx.outlet.update({ where: { id }, data: { deletedAt: now } });
    });
    return { ok: true };
  }

  private async uniqueCode(base: string) {
    const taken = new Set(
      (await this.prisma.db.outlet.findMany({ where: { code: { startsWith: base } }, select: { code: true } })).map(
        (o) => o.code,
      ),
    );
    if (!taken.has(base)) return base;
    for (let i = 2; i < 100; i++) {
      const c = `${base.slice(0, 4)}${i}`;
      if (!taken.has(c)) return c;
    }
    return `${base.slice(0, 3)}${Math.floor(Math.random() * 900 + 100)}`;
  }
}
