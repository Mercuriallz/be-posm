import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Role } from '../../generated/prisma/client.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const PIN = /^\d{4,6}$/;

/** Peran staf yang boleh diberikan lewat API ini. OWNER hanya dibuat saat registrasi. */
export const STAFF_ROLES = [Role.MANAGER, Role.CASHIER] as const;

export class StaffRoleDto {
  @IsUUID() outletId!: string;
  @IsIn(STAFF_ROLES, { message: 'role harus MANAGER atau CASHIER' }) role!: Role;
}

export class CreateStaffDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100) name!: string;
  @IsOptional() @Transform(trim) @IsEmail() email?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) phone?: string;
  /** Wajib untuk manajer (login web). Kasir tidak butuh password. */
  @IsOptional() @IsString() @MinLength(8) @MaxLength(100) password?: string;
  @IsOptional() @Matches(PIN, { message: 'PIN harus 4-6 digit angka' }) pin?: string;

  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => StaffRoleDto)
  roles!: StaffRoleDto[];
}

export class UpdateStaffDto {
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @Transform(trim) @IsEmail() email?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SetRolesDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => StaffRoleDto)
  roles!: StaffRoleDto[];
}

export class ResetPinDto {
  @Matches(PIN, { message: 'PIN harus 4-6 digit angka' }) pin!: string;
}
