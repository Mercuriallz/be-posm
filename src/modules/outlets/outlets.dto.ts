import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const TZ = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'];

export class CreateOutletDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name!: string;

  /** Dipakai di nomor struk {kode_outlet}-{kode_perangkat}-{urutan}; 2–6 huruf/angka kapital. */
  @IsOptional() @Matches(/^[A-Z0-9]{2,6}$/, { message: 'code harus 2-6 huruf kapital atau angka' })
  code?: string;

  @IsOptional() @IsString() @MaxLength(255) address?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsIn(TZ) timezone?: string;
}

export class UpdateOutletDto {
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(255) address?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsIn(TZ) timezone?: string;
}

export class OutletSettingsDto {
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) taxPercent?: number;
  @IsOptional() @IsBoolean() taxInclusive?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) servicePercent?: number;
  @IsOptional() @IsString() @MaxLength(255) receiptHeader?: string;
  @IsOptional() @IsString() @MaxLength(255) receiptFooter?: string;
  @IsOptional() @IsString() @MaxLength(255) wifiInfo?: string;
  @IsOptional() @IsString() @MaxLength(255) socialMedia?: string;
}
