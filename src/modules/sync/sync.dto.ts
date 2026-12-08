import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsUUID, Max, Min, ValidateNested,
} from 'class-validator';

export const EVENT_TYPES = ['shift.opened', 'shift.closed', 'cash.moved', 'order.completed', 'order.refunded'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export class PushEventDto {
  /** UUID v7 dari perangkat. Kunci idempotensi: event yang sama dikirim ulang tidak diproses dua kali. */
  @IsUUID() id!: string;

  @IsIn(EVENT_TYPES) type!: EventType;

  /** Isi event; bentuknya mengikuti `type` (lihat OpenAPI schema ...Payload). Divalidasi per event di server. */
  @IsObject() payload!: Record<string, unknown>;

  @IsDateString() occurredAt!: string;
}

export class PushDto {
  @IsUUID() deviceId!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => PushEventDto)
  events!: PushEventDto[];
}

export type EventResult = {
  id: string;
  status: 'accepted' | 'already_processed' | 'rejected';
  /** Kode alasan stabil bila `rejected`, mis. TOTAL_MISMATCH. */
  reason?: string;
  message?: string;
};

export class PullQuery {
  @IsUUID() outletId!: string;

  /** Cursor dari `nextCursor`/`cursor` sebelumnya. Kosong/0 = dari awal. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  cursor: number = 0;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500)
  limit: number = 500;
}

export class RejectedQuery {
  @IsOptional() @IsUUID()
  outletId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit: number = 20;

  @IsOptional() @IsUUID()
  cursor?: string;
}

export class BootstrapQuery {
  @IsUUID() outletId!: string;
}
