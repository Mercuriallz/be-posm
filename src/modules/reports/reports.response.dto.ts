import { ApiProperty } from '@nestjs/swagger';

// Bentuk respons untuk OpenAPI. Uang = integer rupiah.

export class SalesTotalsDto {
  /** Order selesai + order yang kemudian di-refund (penjualan bruto). */
  orderCount!: number;
  gross!: number;
  discount!: number;
  tax!: number;
  service!: number;
  refundCount!: number;
  refundTotal!: number;
  /** gross - refundTotal. */
  net!: number;
  /** gross / orderCount, 0 bila belum ada order. */
  averageOrder!: number;
}

export class SalesRowDto {
  /** day: YYYY-MM-DD; hour: 0-23; selain itu id entitasnya (atau nama metode bayar). */
  key!: string;
  label!: string;
  orders!: number;
  /** Jumlah barang terjual (hanya product/category, selain itu 0). */
  quantity!: number;
  amount!: number;
  /** Hanya groupBy day/hour; selain itu 0. */
  refunds!: number;
  net!: number;
}

export class SalesReportDto {
  from!: string;
  to!: string;
  @ApiProperty({ enum: ['day', 'hour', 'product', 'category', 'cashier', 'payment'] }) groupBy!: string;
  totals!: SalesTotalsDto;
  rows!: SalesRowDto[];
}

export class DashboardDayDto {
  orders!: number;
  gross!: number;
  refunds!: number;
  net!: number;
  averageOrder!: number;
}

export class DashboardOutletDto {
  outletId!: string;
  name!: string;
  orders!: number;
  net!: number;
}

export class DashboardTopProductDto {
  productId!: string;
  name!: string;
  quantity!: number;
  amount!: number;
}

export class DashboardDto {
  today!: DashboardDayDto;
  yesterday!: DashboardDayDto;
  topProducts!: DashboardTopProductDto[];
  /** Per outlet (hanya outlet yang boleh diakses), hari ini. */
  outlets!: DashboardOutletDto[];
  /** 24 elemen, jam lokal 0-23, penjualan bruto hari ini. */
  hourly!: SalesRowDto[];
}

export class RefundReportRowDto {
  id!: string;
  orderId!: string;
  receiptNo!: string;
  outletName!: string;
  amount!: number;
  reason!: string;
  requestedBy!: string;
  approvedBy!: string;
  occurredAt!: string;
}

export class RefundReportDto {
  from!: string;
  to!: string;
  count!: number;
  total!: number;
  rows!: RefundReportRowDto[];
}
