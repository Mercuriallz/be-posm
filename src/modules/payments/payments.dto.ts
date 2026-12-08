import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class CreateQrisDto {
  /** UUID v7 dari perangkat. Kirim ulang dengan id yang sama mengembalikan tagihan yang sama (aman saat jaringan putus). */
  @IsUUID() id!: string;
  @IsUUID() outletId!: string;
  /** Rupiah bulat. */
  @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) amount!: number;
}

export class QrisIntentDto {
  id!: string;
  outletId!: string;
  amount!: number;
  @ApiProperty({ enum: ['PENDING', 'PAID', 'EXPIRED'] }) status!: string;
  /** Isi QR yang ditampilkan ke pelanggan. */
  qrString!: string;
  expiresAt!: string;
  paidAt!: string | null;
  createdAt!: string;
}
