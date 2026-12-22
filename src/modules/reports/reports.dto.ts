import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

export const GROUP_BY = ['day', 'hour', 'product', 'category', 'cashier', 'payment'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

/** Rentang tanggal lokal outlet, kedua ujung termasuk (YYYY-MM-DD). */
export class SalesReportQuery {
  @Matches(TANGGAL, { message: 'from harus berformat YYYY-MM-DD' }) from!: string;
  @Matches(TANGGAL, { message: 'to harus berformat YYYY-MM-DD' }) to!: string;
  @IsOptional() @IsUUID() outletId?: string;
  @IsIn(GROUP_BY) groupBy: GroupBy = 'day';
}

export class RefundReportQuery {
  @Matches(TANGGAL, { message: 'from harus berformat YYYY-MM-DD' }) from!: string;
  @Matches(TANGGAL, { message: 'to harus berformat YYYY-MM-DD' }) to!: string;
  @IsOptional() @IsUUID() outletId?: string;
}

export class DashboardQuery {
  @IsOptional() @IsUUID() outletId?: string;
}
