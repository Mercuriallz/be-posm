import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess, outletScope } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { RegisterDeviceDto } from './devices.dto.js';

@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async register(user: AuthUser, dto: RegisterDeviceDto) {
    assertOutletAccess(user, dto.outletId);
    const outlet = await this.prisma.db.outlet.findUnique({ where: { id: dto.outletId } });
    if (!outlet) throw AppException.notFound('Outlet tidak ditemukan');

    // Kode otomatis: D{n}, n = jumlah perangkat tenant (termasuk yang dihapus) + 1; coba lagi bila bentrok.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = dto.code?.toUpperCase() ?? `D${(await this.prisma.system.device.count({ where: { tenantId: user.tenantId } })) + 1 + attempt}`;
      try {
        return await this.prisma.db.device.create({
          data: { outletId: dto.outletId, name: dto.name, code } as never,
        });
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
        if (dto.code) throw AppException.conflict(ErrorCode.DEVICE_CODE_TAKEN, 'Kode perangkat sudah dipakai');
      }
    }
    throw AppException.conflict(ErrorCode.DEVICE_CODE_TAKEN, 'Gagal membuat kode perangkat, coba lagi');
  }

  list(user: AuthUser, outletId?: string) {
    const scope = outletScope(user);
    return this.prisma.db.device.findMany({
      where: { ...(outletId && { outletId }), ...(scope && { outletId: outletId ? outletId : scope }) },
      orderBy: { createdAt: 'asc' },
    });
  }

  async remove(user: AuthUser, id: string) {
    const device = await this.prisma.db.device.findUnique({ where: { id } });
    if (!device) throw AppException.notFound('Perangkat tidak ditemukan');
    assertOutletAccess(user, device.outletId);
    await this.prisma.db.device.update({ where: { id }, data: { deletedAt: new Date() } });
    // Cabut semua sesi perangkat ini.
    await this.prisma.db.refreshToken.updateMany({ where: { deviceId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { ok: true };
  }
}
