import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpPurpose } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MessageProvider } from '../../notify/message.provider.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { TokenService } from './token.service.js';
import { parseIdentifier } from './identifier.js';

const OTP_TTL_MS = 5 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessageProvider,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
  ) {}

  private hash(target: string, code: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_VERIFICATION_SECRET'))
      .update(`${target}:${code}`)
      .digest('hex');
  }

  async send(rawTarget: string, purpose: OtpPurpose) {
    const id = parseIdentifier(rawTarget);
    const db = this.prisma.system;

    if (purpose === OtpPurpose.REGISTER) {
      const exists = await db.user.findFirst({
        where: id.kind === 'email' ? { email: id.value } : { phone: id.value },
        select: { id: true },
      });
      if (exists) {
        throw AppException.conflict(
          id.kind === 'email' ? ErrorCode.EMAIL_TAKEN : ErrorCode.PHONE_TAKEN,
          id.kind === 'email' ? 'Email ini sudah terdaftar' : 'Nomor HP ini sudah terdaftar',
        );
      }
    }

    const last = await db.otpCode.findFirst({
      where: { target: id.value, purpose },
      orderBy: { createdAt: 'desc' },
    });
    if (last && Date.now() - last.createdAt.getTime() < RESEND_COOLDOWN_MS) {
      throw new AppException(
        ErrorCode.OTP_TOO_SOON,
        'Tunggu sebentar sebelum meminta kode baru',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await db.otpCode.updateMany({
      where: { target: id.value, purpose, consumedAt: null },
      data: { consumedAt: new Date() }, // kode lama tidak berlaku lagi
    });
    await db.otpCode.create({
      data: {
        target: id.value,
        purpose,
        codeHash: this.hash(id.value, code),
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    await this.messages.sendOtp(id.value, code);
    return { target: id.value, expiresInSeconds: OTP_TTL_MS / 1000 };
  }

  async verify(rawTarget: string, purpose: OtpPurpose, code: string) {
    const id = parseIdentifier(rawTarget);
    const db = this.prisma.system;
    const otp = await db.otpCode.findFirst({
      where: { target: id.value, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) throw AppException.badRequest(ErrorCode.OTP_INVALID, 'Kode salah atau belum diminta');
    if (otp.expiresAt < new Date()) {
      throw AppException.badRequest(ErrorCode.OTP_EXPIRED, 'Kode sudah kedaluwarsa, minta kode baru');
    }
    if (otp.attempts >= MAX_ATTEMPTS) {
      throw new AppException(ErrorCode.OTP_LOCKED, 'Terlalu banyak salah input, minta kode baru', HttpStatus.TOO_MANY_REQUESTS);
    }

    const expected = Buffer.from(otp.codeHash, 'hex');
    const actual = Buffer.from(this.hash(id.value, code), 'hex');
    if (!timingSafeEqual(expected, actual)) {
      await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw AppException.badRequest(ErrorCode.OTP_INVALID, 'Kode salah');
    }

    // Konsumsi atomik: dua verifikasi paralel tidak bisa sama-sama lolos.
    const consumed = await db.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) throw AppException.badRequest(ErrorCode.OTP_INVALID, 'Kode salah');

    return { verificationToken: await this.tokens.signVerification(id.value, purpose) };
  }
}
