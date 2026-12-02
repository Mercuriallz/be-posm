import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RegisterDeviceDto {
  @IsUUID() outletId!: string;

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(60)
  name!: string; // mis. "Kasir 1"

  /** Kode pendek untuk nomor struk `{outlet}-{perangkat}-{urutan}`. Kosong = dibuat otomatis (D1, D2, ...). */
  @IsOptional() @Transform(trim) @Matches(/^[A-Za-z0-9]{1,6}$/, { message: 'Kode perangkat 1-6 huruf/angka' })
  code?: string;
}
