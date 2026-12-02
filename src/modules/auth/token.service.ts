import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AccessTokenPayload } from '../../common/auth/auth-user.js';
import type { Prisma, Role } from '../../generated/prisma/client.js';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface TokenSubject {
  id: string;
  tenantId: string;
  roles: { outletId: string; role: Role }[];
}

/** Cukup tahu cara `create`; dipakai oleh client sistem maupun client transaksi. */
type RefreshWriter = {
  refreshToken: { create(args: { data: Prisma.RefreshTokenUncheckedCreateInput }): PromiseLike<unknown> };
};

@Injectable()
export class TokenService {
  private readonly accessTtl: string;
  private readonly refreshTtlMs: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {
    this.accessTtl = config.get('JWT_ACCESS_TTL') ?? '15m';
    this.refreshTtlMs = Number(config.get('REFRESH_TTL_DAYS') ?? 30) * 86_400_000;
  }

  /** Access token pendek (default 15 menit). Berisi tenant & peran agar guard tidak perlu query DB. */
  async signAccess(user: TokenSubject) {
    const payload: AccessTokenPayload = {
      sub: user.id,
      tid: user.tenantId,
      roles: user.roles.map((r) => ({ o: r.outletId, r: r.role })),
    };
    const token = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow('JWT_ACCESS_SECRET'),
      expiresIn: this.accessTtl as never,
    });
    const { exp, iat } = this.jwt.decode<{ exp: number; iat: number }>(token);
    return { token, expiresIn: exp - iat };
  }

  /** Buat refresh token opaque; hanya hash-nya yang disimpan. `db` boleh client transaksi. */
  async issueRefresh(
    db: RefreshWriter,
    user: TokenSubject,
    opts: { familyId?: string; deviceId?: string } = {},
  ) {
    const raw = randomBytes(32).toString('base64url');
    await db.refreshToken.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        deviceId: opts.deviceId,
        familyId: opts.familyId ?? randomUUID(),
        tokenHash: sha256(raw),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
      },
    });
    return raw;
  }

  signVerification(target: string, purpose: string) {
    return this.jwt.signAsync(
      { sub: target, purpose, typ: 'otp-verified' },
      { secret: this.config.getOrThrow('JWT_VERIFICATION_SECRET'), expiresIn: '15m' },
    );
  }

  verifyVerification(token: string) {
    return this.jwt.verifyAsync<{ sub: string; purpose: string; typ: string }>(token, {
      secret: this.config.getOrThrow('JWT_VERIFICATION_SECRET'),
    });
  }
}
