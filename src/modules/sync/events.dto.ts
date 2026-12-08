import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID,
  Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

/** Uang = integer rupiah. */
const Money = () => (t: object, k: string) => {
  IsInt()(t, k); Min(0)(t, k); Max(1_000_000_000_000)(t, k);
};

export class ShiftOpenedPayload {
  @IsUUID() shiftId!: string;
  @IsUUID() openedById!: string;
  @IsDateString() openedAt!: string;
  @Money() openingCash!: number;
}

export class ShiftClosedPayload {
  @IsUUID() shiftId!: string;
  @IsUUID() closedById!: string;
  @IsDateString() closedAt!: string;
  @Money() closingCash!: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CashMovedPayload {
  @IsUUID() movementId!: string;
  @IsUUID() shiftId!: string;
  @IsUUID() userId!: string;
  @IsIn(['IN', 'OUT']) type!: 'IN' | 'OUT';
  @IsInt() @Min(1) @Max(1_000_000_000_000) amount!: number;
  @IsString() @IsNotEmpty() @MaxLength(200) reason!: string;
  @IsDateString() occurredAt!: string;
}

export class OrderModifierPayload {
  @IsOptional() @IsUUID() optionId?: string;
  @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @IsInt() @Min(0) @Max(1_000_000_000) priceDelta!: number;
}

export class OrderItemPayload {
  @IsUUID() id!: string;
  @IsUUID() productId!: string;
  @IsOptional() @IsUUID() variantId?: string;
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(150) variantName?: string;
  /** Harga satuan akhir, sudah termasuk varian + modifier. */
  @Money() unitPrice!: number;
  @IsInt() @Min(1) @Max(100_000) qty!: number;
  /** Diskon baris (nominal rupiah, sudah dihitung perangkat). */
  @Money() discount!: number;
  @Money() lineTotal!: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;

  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => OrderModifierPayload)
  modifiers!: OrderModifierPayload[];
}

export class OrderPaymentPayload {
  @IsUUID() id!: string;
  @IsIn(['CASH', 'QRIS', 'CARD', 'OTHER']) method!: 'CASH' | 'QRIS' | 'CARD' | 'OTHER';
  /** Bagian yang menutup tagihan (tanpa kembalian). */
  @Money() amount!: number;
  @IsOptional() @Money() cashReceived?: number;
  @IsOptional() @Money() changeGiven?: number;
  /** QRIS: wajib. Id dari `POST /payments/qris` yang statusnya sudah PAID dan nominalnya sama dengan `amount`. */
  @IsOptional() @IsUUID() qrisIntentId?: string;
  /** CARD/OTHER: nomor approval EDC atau referensi manual. */
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
}

export class OrderCompletedPayload {
  @IsUUID() orderId!: string;
  @IsString() @IsNotEmpty() @MaxLength(60) receiptNo!: string;
  @IsOptional() @IsUUID() shiftId?: string;
  @IsUUID() cashierId!: string;
  @IsDateString() occurredAt!: string;

  /** Jumlah bruto semua baris (harga satuan x qty), sebelum diskon. */
  @Money() subtotal!: number;
  /** Diskon baris + diskon transaksi. */
  @Money() discountTotal!: number;
  @Money() serviceTotal!: number;
  @Money() taxTotal!: number;
  @IsBoolean() taxInclusive!: boolean;
  /** Selisih pembulatan (boleh negatif). */
  @IsInt() @Min(-1_000_000) @Max(1_000_000) roundingTotal!: number;
  @Money() total!: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderItemPayload)
  items!: OrderItemPayload[];

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => OrderPaymentPayload)
  payments!: OrderPaymentPayload[];
}

/** Refund penuh. PIN manajer diverifikasi di perangkat (hash PIN ada di bootstrap); server memeriksa perannya. */
export class OrderRefundedPayload {
  @IsUUID() refundId!: string;
  @IsUUID() orderId!: string;
  /** Shift aktif di perangkat saat uang dikembalikan. */
  @IsOptional() @IsUUID() shiftId?: string;
  /** Owner atau manajer outlet yang PIN-nya dipakai. */
  @IsUUID() approvedById!: string;
  @IsString() @IsNotEmpty() @MaxLength(300) reason!: string;
  @IsDateString() occurredAt!: string;
}
