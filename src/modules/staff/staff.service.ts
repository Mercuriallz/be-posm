import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma, Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { CursorQuery, cursorArgs, toPage } from '../../common/pagination.js';
import { parseIdentifier } from '../auth/identifier.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { CreateStaffDto, StaffRoleDto, UpdateStaffDto } from './staff.dto.js';

const select = {
  id: true, name: true, email: true, phone: true, isActive: true, createdAt: true,
  outletRoles: { where: { deletedAt: null }, select: { outletId: true, role: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: CursorQuery) {
    const rows = await this.prisma.db.user.findMany({ select, ...cursorArgs(q) });
    return toPage(rows, q.limit);
  }

  async get(id: string) {
    const staff = await this.prisma.db.user.findUnique({ where: { id }, select });
    if (!staff) throw AppException.notFound('Staf tidak ditemukan');
    return staff;
  }

  async create(dto: CreateStaffDto) {
    if (!dto.email && !dto.phone) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Isi email atau nomor HP staf');
    }
    if (dto.roles.some((r) => r.role === Role.MANAGER) && !dto.password) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Manajer perlu password untuk masuk ke web');
    }
    const email = dto.email ? parseIdentifier(dto.email).value : null;
    const phone = dto.phone ? parseIdentifier(dto.phone).value : null;
    await this.assertOutlets(dto.roles);

    const [passwordHash, pinHash] = await Promise.all([
      dto.password ? argon2.hash(dto.password, { type: argon2.argon2id }) : null,
      dto.pin ? argon2.hash(dto.pin, { type: argon2.argon2id }) : null,
    ]);

    try {
      const id = await this.prisma.tenantTx(async (tx) => {
        const user = await tx.user.create({
          data: { name: dto.name, email, phone, passwordHash, pinHash } as any,
        });
        await tx.userOutletRole.createMany({
          data: dto.roles.map((r) => ({ userId: user.id, outletId: r.outletId, role: r.role })) as any,
        });
        return user.id;
      });
      return this.get(id);
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async update(id: string, dto: UpdateStaffDto, actor: AuthUser) {
    const target = await this.get(id);
    this.assertNotOwner(target);
    if (id === actor.userId && dto.isActive === false) {
      throw AppException.badRequest(ErrorCode.CANNOT_MODIFY_SELF, 'Kamu tidak bisa menonaktifkan akunmu sendiri');
    }
    const data: Prisma.UserUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      ...(dto.email !== undefined && { email: parseIdentifier(dto.email).value }),
      ...(dto.phone !== undefined && { phone: parseIdentifier(dto.phone).value }),
    };
    try {
      await this.prisma.db.user.update({ where: { id }, data });
    } catch (e) {
      throw this.mapUnique(e);
    }
    return this.get(id);
  }

  async setRoles(id: string, roles: StaffRoleDto[], actor: AuthUser) {
    const target = await this.get(id);
    this.assertNotOwner(target);
    if (id === actor.userId) {
      throw AppException.badRequest(ErrorCode.CANNOT_MODIFY_SELF, 'Kamu tidak bisa mengubah perananmu sendiri');
    }
    await this.assertOutlets(roles);
    await this.prisma.tenantTx(async (tx) => {
      // Ganti seluruh daftar peran: hapus yang tidak ada lagi, upsert sisanya.
      const keep = roles.map((r) => r.outletId);
      await tx.userOutletRole.updateMany({
        where: { userId: id, outletId: { notIn: keep } },
        data: { deletedAt: new Date() },
      });
      for (const r of roles) {
        // upsert pada unique (userId, outletId) tidak bisa dipakai karena filter deletedAt; hidupkan ulang manual.
        const existing = await tx.userOutletRole.findFirst({ where: { userId: id, outletId: r.outletId } });
        if (existing) {
          await tx.userOutletRole.update({ where: { id: existing.id }, data: { role: r.role } });
        } else {
          const revived = await tx.userOutletRole.updateMany({
            where: { userId: id, outletId: r.outletId, deletedAt: { not: null } },
            data: { role: r.role, deletedAt: null },
          });
          if (revived.count === 0) {
            await tx.userOutletRole.create({ data: { userId: id, outletId: r.outletId, role: r.role } as any });
          }
        }
      }
      // Cabut sesi lama agar peran baru berlaku segera.
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return this.get(id);
  }

  async resetPin(id: string, pin: string) {
    const target = await this.get(id);
    this.assertNotOwner(target);
    const pinHash = await argon2.hash(pin, { type: argon2.argon2id });
    await this.prisma.db.user.update({ where: { id }, data: { pinHash } });
    return { ok: true };
  }

  async remove(id: string, actor: AuthUser) {
    const target = await this.get(id);
    this.assertNotOwner(target);
    if (id === actor.userId) {
      throw AppException.badRequest(ErrorCode.CANNOT_MODIFY_SELF, 'Kamu tidak bisa menghapus akunmu sendiri');
    }
    await this.prisma.tenantTx(async (tx) => {
      const now = new Date();
      await tx.userOutletRole.updateMany({ where: { userId: id }, data: { deletedAt: now } });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
      await tx.user.update({ where: { id }, data: { deletedAt: now, isActive: false } });
    });
    return { ok: true };
  }

  private assertNotOwner(staff: { outletRoles: { role: Role }[] }) {
    if (staff.outletRoles.some((r) => r.role === Role.OWNER)) {
      throw AppException.forbidden('Akun pemilik tidak bisa diubah lewat menu staf', ErrorCode.CANNOT_MODIFY_OWNER);
    }
  }

  /** Outlet harus milik tenant ini (filter tenant otomatis) dan tidak ada duplikat. */
  private async assertOutlets(roles: StaffRoleDto[]) {
    const ids = [...new Set(roles.map((r) => r.outletId))];
    if (ids.length !== roles.length) {
      throw AppException.badRequest(ErrorCode.STAFF_ROLE_INVALID, 'Satu outlet hanya boleh punya satu peran');
    }
    const found = await this.prisma.db.outlet.count({ where: { id: { in: ids } } });
    if (found !== ids.length) {
      throw AppException.badRequest(ErrorCode.STAFF_ROLE_INVALID, 'Ada outlet yang tidak ditemukan');
    }
  }

  private mapUnique(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const target = String((e.meta as any)?.target ?? '');
      return target.includes('phone')
        ? AppException.conflict(ErrorCode.PHONE_TAKEN, 'Nomor HP ini sudah terdaftar')
        : AppException.conflict(ErrorCode.EMAIL_TAKEN, 'Email ini sudah terdaftar');
    }
    return e;
  }
}
