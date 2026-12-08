import { ApiProperty } from '@nestjs/swagger';
import { DeviceRefDto, RefDto } from '../../common/refs.dto.js';

// Kelas ini hanya mendeskripsikan bentuk respons untuk OpenAPI/klien. Uang = integer rupiah.

const PAYMENT_METHODS = ['CASH', 'QRIS', 'CARD', 'OTHER'];

export class OrderPaymentSummaryDto {
  @ApiProperty({ enum: PAYMENT_METHODS }) method!: string;
  amount!: number;
}

class OrderBaseDto {
  id!: string;
  outletId!: string;
  deviceId!: string;
  shiftId!: string | null;
  cashierId!: string;
  receiptNo!: string;
  @ApiProperty({ enum: ['COMPLETED', 'VOIDED', 'REFUNDED'] }) status!: string;
  /** Bruto semua baris, sebelum diskon. */
  subtotal!: number;
  discountTotal!: number;
  taxTotal!: number;
  taxInclusive!: boolean;
  serviceTotal!: number;
  roundingTotal!: number;
  total!: number;
  note!: string | null;
  occurredAt!: string;
  createdAt!: string;
  version!: number;
  @ApiProperty({ type: RefDto, nullable: true }) cashier!: RefDto | null;
  @ApiProperty({ type: DeviceRefDto, nullable: true }) device!: DeviceRefDto | null;
  @ApiProperty({ type: RefDto, nullable: true }) outlet!: RefDto | null;
}

export class OrderListItemDto extends OrderBaseDto {
  @ApiProperty({ type: [OrderPaymentSummaryDto] }) payments!: OrderPaymentSummaryDto[];
  itemCount!: number;
}

export class OrderPageDto {
  @ApiProperty({ type: [OrderListItemDto] }) data!: OrderListItemDto[];
  nextCursor!: string | null;
}

export class OrderItemModifierDto {
  id!: string;
  optionId!: string | null;
  name!: string;
  priceDelta!: number;
}

export class OrderItemDto {
  id!: string;
  productId!: string;
  variantId!: string | null;
  name!: string;
  variantName!: string | null;
  /** Harga satuan akhir (varian + modifier). */
  unitPrice!: number;
  qty!: number;
  discount!: number;
  lineTotal!: number;
  note!: string | null;
  @ApiProperty({ type: [OrderItemModifierDto] }) modifiers!: OrderItemModifierDto[];
}

export class OrderPaymentDto {
  id!: string;
  /** Nomor approval EDC / referensi manual. */
  reference!: string | null;
  /** QRIS: intent yang melunasi pembayaran ini. */
  qrisIntentId!: string | null;
  @ApiProperty({ enum: PAYMENT_METHODS }) method!: string;
  /** Bagian yang menutup tagihan (tanpa kembalian). */
  amount!: number;
  cashReceived!: number | null;
  changeGiven!: number | null;
  occurredAt!: string;
}

export class RefundResponseDto {
  id!: string;
  orderId!: string;
  outletId!: string;
  shiftId!: string | null;
  requestedById!: string;
  approvedById!: string;
  reason!: string;
  /** Sama dengan total order. */
  amount!: number;
  /** Bagian tunai dari laci (jumlah pembayaran CASH order asal). */
  cashAmount!: number;
  occurredAt!: string;
  createdAt!: string;
}

export class OrderDetailDto extends OrderBaseDto {
  @ApiProperty({ type: [OrderItemDto] }) items!: OrderItemDto[];
  @ApiProperty({ type: [OrderPaymentDto] }) payments!: OrderPaymentDto[];
  /** Ada bila order sudah di-refund. */
  @ApiProperty({ type: RefundResponseDto, nullable: true }) refund!: RefundResponseDto | null;
}

export class ShiftDto {
  id!: string;
  outletId!: string;
  deviceId!: string;
  openedById!: string;
  closedById!: string | null;
  openedAt!: string;
  closedAt!: string | null;
  openingCash!: number;
  closingCash!: number | null;
  note!: string | null;
  @ApiProperty({ type: RefDto, nullable: true }) openedBy!: RefDto | null;
  @ApiProperty({ type: RefDto, nullable: true }) closedBy!: RefDto | null;
  @ApiProperty({ type: DeviceRefDto, nullable: true }) device!: DeviceRefDto | null;
  @ApiProperty({ type: RefDto, nullable: true }) outlet!: RefDto | null;
}

export class ShiftPageDto {
  @ApiProperty({ type: [ShiftDto] }) data!: ShiftDto[];
  nextCursor!: string | null;
}

export class CashMovementDto {
  id!: string;
  shiftId!: string;
  userId!: string;
  @ApiProperty({ enum: ['IN', 'OUT'] }) type!: string;
  amount!: number;
  reason!: string;
  occurredAt!: string;
  @ApiProperty({ type: RefDto, nullable: true }) user!: RefDto | null;
}

export class ShiftPaymentTotalDto {
  @ApiProperty({ enum: PAYMENT_METHODS }) method!: string;
  count!: number;
  amount!: number;
}

export class ShiftCashDto {
  opening!: number;
  /** Penjualan tunai (hanya pembayaran CASH). */
  sales!: number;
  in!: number;
  out!: number;
  /** Uang tunai yang dikembalikan lewat refund pada shift ini. */
  refunds!: number;
  /** opening + sales + in - out - refunds. */
  expected!: number;
  /** Uang yang dihitung kasir saat tutup; null = shift belum ditutup. */
  counted!: number | null;
  /** counted - expected; negatif = uang kurang. */
  difference!: number | null;
}

export class ShiftSummaryDto {
  @ApiProperty({ type: ShiftDto }) shift!: ShiftDto;
  /** Order yang dibayar di shift ini, termasuk yang kemudian di-refund (kas tetap pernah masuk). */
  orderCount!: number;
  /** Bruto: total semua order di shift ini, termasuk yang kemudian di-refund. */
  totalSales!: number;
  /** Refund yang dibayarkan di shift ini (bisa untuk order shift lain). */
  refundCount!: number;
  refundTotal!: number;
  /** totalSales - refundTotal. */
  netSales!: number;
  discountTotal!: number;
  taxTotal!: number;
  serviceTotal!: number;
  @ApiProperty({ type: [ShiftPaymentTotalDto] }) payments!: ShiftPaymentTotalDto[];
  @ApiProperty({ type: ShiftCashDto }) cash!: ShiftCashDto;
  @ApiProperty({ type: [CashMovementDto] }) cashMovements!: CashMovementDto[];
}
