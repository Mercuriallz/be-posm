import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { OtpPurpose, Prisma, Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { TokenService, sha256, type TokenSubject } from './token.service.js';
import { parseIdentifier } from './identifier.js';
import type { LoginDto, PinLoginDto, RegisterDto } from './auth.dto.js';

const TRIAL_DAYS = 14;
// Hash asli untuk password acak: waktu respons login tidak membedakan "user tidak ada" dan "password salah".
const DUMMY_HASH = argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });

export const outletCodeFrom = (name: string) =>
  name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(3, 'X');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
  ) {}

  private async respond(subject: TokenSubject, refresh: string) {
    const access = await this.tokens.signAccess(subject);
    return { accessToken: access.token, refreshToken: refresh, expiresIn: access.expiresIn };
  }

  async register(dto: RegisterDto) {
    let claims;
    try {
      claims = await this.tokens.verifyVerification(dto.verificationToken);
    } catch {
      throw AppException.badRequest(ErrorCode.VERIFICATION_INVALID, 'Verifikasi sudah habis, ulangi dari awal');
    }
    if (claims.typ !== 'otp-verified' || claims.purpose !== OtpPurpose.REGISTER) {
      throw AppException.badRequest(ErrorCode.VERIFICATION_INVALID, 'Verifikasi tidak valid');
    }
    const id = parseIdentifier(claims.sub);
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    try {
      const { subject, refresh } = await this.prisma.systemTx(async (tx) => {
        const tenant = await tx.tenant.create({
          data: {
            name: dto.businessName,
            businessType: dto.businessType,
            trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
          },
        });
        const outlet = await tx.outlet.create({
          data: {
            tenantId: tenant.id,
            code: outletCodeFrom(dto.outletName),
            name: dto.outletName,
            timezone: dto.timezone ?? 'Asia/Jakarta',
          },
        });
        const user = await tx.user.create({
          data: {
            tenantId: tenant.id,
            name: dto.name,
            passwordHash,
            email: id.kind === 'email' ? id.value : null,
            phone: id.kind === 'phone' ? id.value : null,
          },
        });
        await tx.userOutletRole.create({
          data: { tenantId: tenant.id, userId: user.id, outletId: outlet.id, role: Role.OWNER },
        });
        const subject: TokenSubject = {
          id: user.id,
          tenantId: tenant.id,
          roles: [{ outletId: outlet.id, role: Role.OWNER }],
        };
        return { subject, refresh: await this.tokens.issueRefresh(tx, subject) };
      });
      return this.respond(subject, refresh);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw AppException.conflict(
          id.kind === 'email' ? ErrorCode.EMAIL_TAKEN : ErrorCode.PHONE_TAKEN,
          id.kind === 'email' ? 'Email ini sudah terdaftar' : 'Nomor HP ini sudah terdaftar',
        );
      }
      throw e;
    }
  }

  async login(dto: LoginDto) {
    const id = parseIdentifier(dto.identifier);
    const user = await this.prisma.system.user.findFirst({
      where: { ...(id.kind === 'email' ? { email: id.value } : { phone: id.value }), deletedAt: null },
      include: { outletRoles: { where: { deletedAt: null } } },
    });

    const ok = await argon2.verify(user?.passwordHash ?? (await DUMMY_HASH), dto.password).catch(() => false);
    if (!user || !user.passwordHash || !ok) {
      throw AppException.unauthorized('Email/nomor HP atau password salah', ErrorCode.INVALID_CREDENTIALS);
    }
    if (!user.isActive) {
      throw AppException.forbidden('Akun ini dinonaktifkan', ErrorCode.ACCOUNT_DISABLED);
    }
    const subject = this.subjectOf(user);
    // Kasir hanya masuk lewat PIN di perangkat terdaftar, bukan lewat web.
    if (!subject.roles.some((r) => r.role === Role.OWNER || r.role === Role.MANAGER)) {
      throw AppException.forbidden('Akun kasir masuk lewat aplikasi kasir', ErrorCode.ROLE_NOT_ALLOWED);
    }
    const refresh = await this.tokens.issueRefresh(this.prisma.system, subject);
    return this.respond(subject, refresh);
  }

  /** Login PIN: hanya di perangkat terdaftar, dan user harus punya peran di outlet perangkat itu. */
  async pinLogin(dto: PinLoginDto) {
    const invalid = () => AppException.unauthorized('Perangkat atau PIN salah', ErrorCode.INVALID_CREDENTIALS);
    const db = this.prisma.system;
    const device = await db.device.findFirst({ where: { id: dto.deviceId, deletedAt: null } });
    const user = device
      ? await db.user.findFirst({
          where: { id: dto.userId, tenantId: device.tenantId, deletedAt: null },
          include: { outletRoles: { where: { deletedAt: null } } },
        })
      : null;
    const hasRole = !!device && !!user?.outletRoles.some((r) => r.outletId === device.outletId);

    // Verifikasi selalu dijalankan (hash tiruan bila tidak valid) agar waktu respons seragam.
    const ok = await argon2.verify(user?.pinHash ?? (await DUMMY_HASH), dto.pin).catch(() => false);
    if (!device || !user || !hasRole || !user.pinHash || !ok) throw invalid();
    if (!user.isActive) throw AppException.forbidden('Akun ini dinonaktifkan', ErrorCode.ACCOUNT_DISABLED);

    const subject = this.subjectOf(user);
    const refresh = await this.tokens.issueRefresh(db, subject, { deviceId: device.id });
    await db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    return this.respond(subject, refresh);
  }

  /** Rotasi: token lama dicabut, token baru satu keluarga. Token lama dipakai lagi = pencurian → cabut semua. */
  async refresh(rawToken: string) {
    const db = this.prisma.system;
    const stored = await db.refreshToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
    const invalid = () =>
      AppException.unauthorized('Sesi sudah habis, silakan masuk lagi', ErrorCode.INVALID_REFRESH_TOKEN);

    if (!stored) throw invalid();
    if (stored.revokedAt) {
      await db.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw invalid();
    }
    if (stored.expiresAt < new Date()) throw invalid();

    const user = await db.user.findFirst({
      where: { id: stored.userId, isActive: true, deletedAt: null },
      include: { outletRoles: { where: { deletedAt: null } } },
    });
    if (!user) throw invalid();

    // Klaim atomik agar dua refresh paralel dengan token sama tidak sama-sama sukses.
    const claimed = await db.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count !== 1) throw invalid();

    const subject = this.subjectOf(user);
    const next = await this.tokens.issueRefresh(db, subject, {
      familyId: stored.familyId,
      deviceId: stored.deviceId ?? undefined,
    });
    return this.respond(subject, next);
  }

  async logout(rawToken: string) {
    const db = this.prisma.system;
    const stored = await db.refreshToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
    if (stored) {
      await db.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, name: true, email: true, phone: true,
        outletRoles: { where: { deletedAt: null }, select: { outletId: true, role: true } },
      },
    });
    const tenant = await this.prisma.db.tenant.findFirstOrThrow({
      select: { id: true, name: true, businessType: true, subscriptionStatus: true, trialEndsAt: true },
    });
    return { user, tenant };
  }

  private subjectOf(user: { id: string; tenantId: string; outletRoles: { outletId: string; role: Role }[] }): TokenSubject {
    return {
      id: user.id,
      tenantId: user.tenantId,
      roles: user.outletRoles.map((r) => ({ outletId: r.outletId, role: r.role })),
    };
  }
}
