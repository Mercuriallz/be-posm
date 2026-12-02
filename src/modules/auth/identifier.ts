import { isEmail } from 'class-validator';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';

export type Identifier = { kind: 'email'; value: string } | { kind: 'phone'; value: string };

/** Email dibuat huruf kecil; nomor HP dinormalkan ke format 62xxxxxxxx. */
export function parseIdentifier(raw: string): Identifier {
  const v = raw.trim();
  if (isEmail(v)) return { kind: 'email', value: v.toLowerCase() };
  const digits = v.replace(/[\s\-().]/g, '');
  const m = /^(?:\+?62|0)(8\d{7,12})$/.exec(digits);
  if (!m) {
    throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Masukkan email atau nomor HP yang valid');
  }
  return { kind: 'phone', value: `62${m[1]}` };
}
