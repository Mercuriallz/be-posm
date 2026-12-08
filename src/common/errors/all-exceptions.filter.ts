import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { AppException, ErrorCode } from './app.exception.js';

/** Semua error keluar dengan bentuk seragam: { code, message, details }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof AppException) {
      return res.status(exception.getStatus()).json(exception.getResponse());
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const raw = typeof body === 'string' ? body : (body as any);
      // Kode error @nestjs/idempotency (IDEMPOTENCY_KEY_REQUIRED/REUSED/IN_USE/...) diteruskan apa adanya: klien perlu
      // membedakan "kunci dipakai isi lain" (422) dari "masih diproses" (409, coba lagi) tanpa menebak dari teks.
      const errorCode = (typeof raw === 'object' ? raw?.code : undefined) ?? (exception as { errorCode?: unknown }).errorCode;
      if (typeof errorCode === 'string' && errorCode.startsWith('IDEMPOTENCY_')) {
        const message = typeof raw === 'string' ? raw : (raw?.message ?? exception.message);
        return res.status(status).json({ code: errorCode, message });
      }
      const code =
        status === 400 ? ErrorCode.VALIDATION_FAILED
        : status === 401 ? ErrorCode.UNAUTHORIZED
        : status === 403 ? ErrorCode.FORBIDDEN
        : status === 404 ? ErrorCode.NOT_FOUND
        : status === 409 ? ErrorCode.CONFLICT
        : status === 429 ? ErrorCode.RATE_LIMITED
        : ErrorCode.INTERNAL;
      const details = Array.isArray(raw?.message) ? raw.message : undefined;
      const message =
        status === 400 ? 'Data yang dikirim belum valid'
        : status === 429 ? 'Terlalu banyak percobaan, coba lagi sebentar'
        : typeof raw === 'string' ? raw
        : Array.isArray(raw?.message) ? raw.error ?? exception.message
        : raw?.message ?? exception.message;
      return res.status(status).json({ code, message, details });
    }

    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    return res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ code: ErrorCode.INTERNAL, message: 'Terjadi kesalahan di server' });
  }
}
