import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ReportsService } from './reports.service.js';
import { DashboardQuery, RefundReportQuery, SalesReportQuery } from './reports.dto.js';
import { DashboardDto, RefundReportDto, SalesReportDto } from './reports.response.dto.js';

@ApiTags('Reports') @ApiBearerAuth() @Roles(Role.OWNER, Role.MANAGER)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Hari ini vs kemarin (tanggal lokal outlet), produk terlaris, perbandingan outlet, penjualan per jam. */
  @Get('dashboard') @ApiOkResponse({ type: DashboardDto })
  dashboard(@CurrentUser() user: AuthUser, @Query() q: DashboardQuery) { return this.reports.dashboard(user, q.outletId); }

  /** Penjualan per hari/jam/produk/kategori/kasir/metode bayar. Rentang maksimal 366 hari. */
  @Get('sales') @ApiOkResponse({ type: SalesReportDto })
  sales(@CurrentUser() user: AuthUser, @Query() q: SalesReportQuery) { return this.reports.sales(user, q); }

  /** Sama dengan /reports/sales, dalam CSV. */
  @Get('sales/export') @ApiProduces('text/csv') @ApiOkResponse({ description: 'File CSV', schema: { type: 'string', format: 'binary' } })
  @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Cache-Control', 'no-store')
  async exportSales(@CurrentUser() user: AuthUser, @Query() q: SalesReportQuery) {
    const csv = await this.reports.salesCsv(user, q);
    return new StreamableFile(Buffer.from(csv, 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="penjualan-${q.groupBy}-${q.from}_${q.to}.csv"`,
    });
  }

  /** Daftar refund pada rentang tanggal (maks. 1000 baris terbaru). */
  @Get('refunds') @ApiOkResponse({ type: RefundReportDto })
  refunds(@CurrentUser() user: AuthUser, @Query() q: RefundReportQuery) { return this.reports.refunds(user, q); }
}
