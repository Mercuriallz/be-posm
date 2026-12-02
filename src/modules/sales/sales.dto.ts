import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { OrderStatus } from '../../generated/prisma/client.js';

class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit: number = 20;

  @IsOptional() @IsUUID()
  cursor?: string;
}

export class OrderListQuery extends PageQuery {
  @IsOptional() @IsUUID() outletId?: string;
  @IsOptional() @IsUUID() shiftId?: string;
  @IsOptional() @IsEnum(OrderStatus) status?: OrderStatus;
  /** Batas waktu kejadian (ISO). */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** Cari nomor struk. */
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

export class ShiftListQuery extends PageQuery {
  @IsOptional() @IsUUID() outletId?: string;
  @IsOptional() @IsIn(['open', 'closed']) state?: 'open' | 'closed';
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
