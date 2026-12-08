import { HttpException, HttpStatus } from '@nestjs/common';

/** Kode error stabil yang dipakai klien (web & mobile). Jangan ubah nilai yang sudah dirilis. */
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',

  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  ROLE_NOT_ALLOWED: 'ROLE_NOT_ALLOWED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_LOCKED: 'OTP_LOCKED',
  OTP_TOO_SOON: 'OTP_TOO_SOON',
  VERIFICATION_INVALID: 'VERIFICATION_INVALID',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  PHONE_TAKEN: 'PHONE_TAKEN',

  OUTLET_CODE_TAKEN: 'OUTLET_CODE_TAKEN',
  LAST_OUTLET: 'LAST_OUTLET',
  STAFF_ROLE_INVALID: 'STAFF_ROLE_INVALID',
  CANNOT_MODIFY_SELF: 'CANNOT_MODIFY_SELF',
  CANNOT_MODIFY_OWNER: 'CANNOT_MODIFY_OWNER',

  SKU_TAKEN: 'SKU_TAKEN',
  BARCODE_TAKEN: 'BARCODE_TAKEN',
  CATEGORY_INVALID: 'CATEGORY_INVALID',
  MODIFIER_GROUP_INVALID: 'MODIFIER_GROUP_INVALID',
  MODIFIER_SELECTION_INVALID: 'MODIFIER_SELECTION_INVALID',
  OUTLET_PRICE_INVALID: 'OUTLET_PRICE_INVALID',

  DEVICE_NOT_FOUND: 'DEVICE_NOT_FOUND',
  DEVICE_CODE_TAKEN: 'DEVICE_CODE_TAKEN',
  PIN_NOT_SET: 'PIN_NOT_SET',
  OUTLET_FORBIDDEN: 'OUTLET_FORBIDDEN',

  INGREDIENT_INVALID: 'INGREDIENT_INVALID',
  INGREDIENT_SKU_TAKEN: 'INGREDIENT_SKU_TAKEN',
  RECIPE_INVALID: 'RECIPE_INVALID',
  OPNAME_NOT_DRAFT: 'OPNAME_NOT_DRAFT',

  APPROVAL_INVALID: 'APPROVAL_INVALID',
  ORDER_NOT_REFUNDABLE: 'ORDER_NOT_REFUNDABLE',
  QRIS_NOT_FOUND: 'QRIS_NOT_FOUND',
  WEBHOOK_SIGNATURE_INVALID: 'WEBHOOK_SIGNATURE_INVALID',
  RECEIPT_TOKEN_INVALID: 'RECEIPT_TOKEN_INVALID',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: HttpStatus,
    readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }

  static notFound(message = 'Data tidak ditemukan', details?: unknown) {
    return new AppException(ErrorCode.NOT_FOUND, message, HttpStatus.NOT_FOUND, details);
  }
  static forbidden(message = 'Kamu tidak punya akses untuk aksi ini', code: ErrorCode = ErrorCode.FORBIDDEN) {
    return new AppException(code, message, HttpStatus.FORBIDDEN);
  }
  static unauthorized(message = 'Sesi tidak valid, silakan masuk lagi', code: ErrorCode = ErrorCode.UNAUTHORIZED) {
    return new AppException(code, message, HttpStatus.UNAUTHORIZED);
  }
  static conflict(code: ErrorCode, message: string, details?: unknown) {
    return new AppException(code, message, HttpStatus.CONFLICT, details);
  }
  static badRequest(code: ErrorCode, message: string, details?: unknown) {
    return new AppException(code, message, HttpStatus.BAD_REQUEST, details);
  }
}
