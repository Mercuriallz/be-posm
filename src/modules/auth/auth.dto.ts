import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsUUID, IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { BusinessType, OtpPurpose } from '../../generated/prisma/client.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class SendOtpDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  target!: string; // email atau nomor HP

  @IsEnum(OtpPurpose)
  purpose!: OtpPurpose;
}

export class VerifyOtpDto extends SendOtpDto {
  @IsString() @Length(6, 6) @Matches(/^\d{6}$/)
  code!: string;
}

export class RegisterDto {
  @IsString() @IsNotEmpty()
  verificationToken!: string;

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name!: string;

  @IsString() @MinLength(8) @MaxLength(100)
  password!: string;

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  businessName!: string;

  @IsEnum(BusinessType)
  businessType!: BusinessType;

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  outletName!: string;

  @IsOptional() @IsIn(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'])
  timezone?: string;
}

export class LoginDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  identifier!: string; // email atau nomor HP

  @IsString() @IsNotEmpty() @MaxLength(100)
  password!: string;
}

export class PinLoginDto {
  @IsUUID() deviceId!: string;
  @IsUUID() userId!: string;

  @IsString() @Matches(/^\d{4,8}$/, { message: 'PIN 4-8 angka' })
  pin!: string;
}

export class RefreshDto {
  @IsString() @IsNotEmpty()
  refreshToken!: string;
}

export class TokensResponse {
  accessToken!: string;
  refreshToken!: string;
  expiresIn!: number; // detik
}
