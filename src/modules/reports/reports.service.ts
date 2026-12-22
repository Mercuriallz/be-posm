import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { assertOutletAccess, outletScope } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { GroupBy } from './reports.dto.js';

const MAX_DAYS = 366;
const n = (v: unknown) => Number(v ?? 0);
const DAY_MS = 86_400_000;

type Row = Record<string, unknown>;

/**
 * Laporan dihitung langsung dari order/pembayaran/refund (tanpa tabel agregat): cukup cepat untuk skala UMKM
 * berkat indeks (tenant, outlet, occurred_at) dan selalu konsisten dengan data sinkron yang tiba terlambat.
 * Tanggal dan jam mengikuti zona waktu tiap outlet. Penjualan bruto = order COMPLETED + REFUNDED; refund
 * dikurangkan pada tanggal refund terjadi (sama seperti ringkasan shift).
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- pembantu ----------

  private outletFilter(user: AuthUser, outletId: string | undefined, col: string): Prisma.Sql {
    const c = Prisma.raw(col);
    if (outletId) {
      assertOutletAccess(user, outletId);
      return Prisma.sql`AND ${c} = ${outletId}::uuid`;
    }
    const scope = outletScope(user);
    if (!scope) return Prisma.empty;
    if (!scope.in.length) return Prisma.sql`AND false`;
    return Prisma.sql`AND ${c} IN (${Prisma.join(scope.in.map((i) => Prisma.sql`${i}::uuid`))})`;
  }

  private checkRange(from: string, to: string) {
    const a = Date.parse(`${from}T00:00:00Z`);
    const b = Date.parse(`${to}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Tanggal tidak valid');
    if (b < a) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Tanggal akhir tidak boleh sebelum tanggal awal');
    if ((b - a) / DAY_MS + 1 > MAX_DAYS) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, `Rentang maksimal ${MAX_DAYS} hari`);
    return { a, b };
  }

  // Ekspresi tanggal/jam lokal outlet.
  private static localDate = (col: string) => Prisma.raw(`(${col} AT TIME ZONE ol.timezone)::date`);
  private static localHour = (col: string) => Prisma.raw(`EXTRACT(HOUR FROM ${col} AT TIME ZONE ol.timezone)::int`);

  private static inRange(col: string, from: string, to: string) {
    return Prisma.sql`AND ${ReportsService.localDate(col)} BETWEEN ${from}::date AND ${to}::date`;
  }

  // ---------- laporan penjualan ----------

  async sales(user: AuthUser, q: { from: string; to: string; outletId?: string; groupBy: GroupBy }) {
    this.checkRange(q.from, q.to);
    const { from, to } = q;
    const oScope = this.outletFilter(user, q.outletId, 'o.outlet_id');
    const rScope = this.outletFilter(user, q.outletId, 'r.outlet_id');
    const R = ReportsService;

    const [orderTotals, refundTotals, rows] = await this.prisma.tenantTx(async (tx) => {
      const ot = await tx.$queryRaw<Row[]>`
        SELECT count(*) AS orders, COALESCE(sum(o.total),0) AS gross, COALESCE(sum(o.discount_total),0) AS discount,
               COALESCE(sum(o.tax_total),0) AS tax, COALESCE(sum(o.service_total),0) AS service
        FROM "order" o JOIN outlet ol ON ol.id = o.outlet_id
        WHERE o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED') ${oScope} ${R.inRange('o.occurred_at', from, to)}`;
      const rt = await tx.$queryRaw<Row[]>`
        SELECT count(*) AS refunds, COALESCE(sum(r.amount),0) AS amount
        FROM refund r JOIN outlet ol ON ol.id = r.outlet_id
        WHERE true ${rScope} ${R.inRange('r.occurred_at', from, to)}`;
      return [ot[0], rt[0], await this.groupRows(tx, q.groupBy, from, to, oScope, rScope)] as const;
    });

    const gross = n(orderTotals.gross);
    const refundTotal = n(refundTotals.amount);
    const orderCount = n(orderTotals.orders);
    return {
      from, to, groupBy: q.groupBy,
      totals: {
        orderCount, gross, discount: n(orderTotals.discount), tax: n(orderTotals.tax), service: n(orderTotals.service),
        refundCount: n(refundTotals.refunds), refundTotal, net: gross - refundTotal,
        averageOrder: orderCount ? Math.round(gross / orderCount) : 0,
      },
      rows,
    };
  }

  private async groupRows(
    tx: { $queryRaw: <T>(s: Prisma.Sql | TemplateStringsArray, ...v: unknown[]) => Promise<T> },
    groupBy: GroupBy, from: string, to: string, oScope: Prisma.Sql, rScope: Prisma.Sql,
  ) {
    const R = ReportsService;
    const q = <T = Row[]>(s: Prisma.Sql) => tx.$queryRaw<T>(s);
    const mk = (key: string, label: string, v: Partial<{ orders: number; quantity: number; amount: number; refunds: number }>) => {
      const amount = v.amount ?? 0, refunds = v.refunds ?? 0;
      return { key, label, orders: v.orders ?? 0, quantity: v.quantity ?? 0, amount, refunds, net: amount - refunds };
    };
    const completed = Prisma.sql`o.deleted_at IS NULL AND o.status = 'COMPLETED'`;

    if (groupBy === 'day' || groupBy === 'hour') {
      const dayKey = groupBy === 'day';
      const oKey = dayKey ? R.localDate('o.occurred_at') : R.localHour('o.occurred_at');
      const rKey = dayKey ? R.localDate('r.occurred_at') : R.localHour('r.occurred_at');
      const [os, rs] = await Promise.all([
        q<Row[]>(Prisma.sql`SELECT ${oKey}::text AS k, count(*) AS orders, sum(o.total) AS amount
          FROM "order" o JOIN outlet ol ON ol.id = o.outlet_id
          WHERE o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED') ${oScope} ${R.inRange('o.occurred_at', from, to)}
          GROUP BY 1`),
        q<Row[]>(Prisma.sql`SELECT ${rKey}::text AS k, sum(r.amount) AS amount
          FROM refund r JOIN outlet ol ON ol.id = r.outlet_id
          WHERE true ${rScope} ${R.inRange('r.occurred_at', from, to)} GROUP BY 1`),
      ]);
      const om = new Map(os.map((x) => [String(x.k), x]));
      const rm = new Map(rs.map((x) => [String(x.k), n(x.amount)]));
      const keys: string[] = [];
      if (dayKey) {
        for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
          keys.push(new Date(t).toISOString().slice(0, 10));
        }
      } else {
        for (let h = 0; h < 24; h++) keys.push(String(h));
      }
      return keys.map((k) => mk(k, dayKey ? k : `${k.padStart(2, '0')}:00`,
        { orders: n(om.get(k)?.orders), amount: n(om.get(k)?.amount), refunds: rm.get(k) ?? 0 }));
    }

    const range = R.inRange('o.occurred_at', from, to);
    if (groupBy === 'product' || groupBy === 'category') {
      const prod = groupBy === 'product';
      const rows = await q<Row[]>(prod
        ? Prisma.sql`SELECT oi.product_id::text AS k, max(oi.name) AS label, count(DISTINCT o.id) AS orders, sum(oi.qty) AS qty, sum(oi.line_total) AS amount
            FROM order_item oi JOIN "order" o ON o.id = oi.order_id JOIN outlet ol ON ol.id = o.outlet_id
            WHERE ${completed} AND oi.deleted_at IS NULL ${oScope} ${range} GROUP BY 1 ORDER BY amount DESC`
        : Prisma.sql`SELECT COALESCE(c.id::text, 'none') AS k, COALESCE(c.name, 'Tanpa kategori') AS label, count(DISTINCT o.id) AS orders, sum(oi.qty) AS qty, sum(oi.line_total) AS amount
            FROM order_item oi JOIN "order" o ON o.id = oi.order_id JOIN outlet ol ON ol.id = o.outlet_id
            LEFT JOIN product p ON p.id = oi.product_id LEFT JOIN category c ON c.id = p.category_id
            WHERE ${completed} AND oi.deleted_at IS NULL ${oScope} ${range} GROUP BY 1, 2 ORDER BY amount DESC`);
      return rows.map((x) => mk(String(x.k), String(x.label), { orders: n(x.orders), quantity: n(x.qty), amount: n(x.amount) }));
    }

    if (groupBy === 'cashier') {
      const rows = await q<Row[]>(Prisma.sql`SELECT o.cashier_id::text AS k, COALESCE(u.name, 'Tidak diketahui') AS label, count(*) AS orders, sum(o.total) AS amount
        FROM "order" o JOIN outlet ol ON ol.id = o.outlet_id LEFT JOIN "user" u ON u.id = o.cashier_id
        WHERE ${completed} ${oScope} ${range} GROUP BY 1, 2 ORDER BY amount DESC`);
      return rows.map((x) => mk(String(x.k), String(x.label), { orders: n(x.orders), amount: n(x.amount) }));
    }

    const rows = await q<Row[]>(Prisma.sql`SELECT p.method::text AS k, count(*) AS orders, sum(p.amount) AS amount
      FROM payment p JOIN "order" o ON o.id = p.order_id JOIN outlet ol ON ol.id = o.outlet_id
      WHERE ${completed} ${oScope} ${range} GROUP BY 1 ORDER BY amount DESC`);
    const label: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', CARD: 'Kartu', OTHER: 'Lainnya' };
    return rows.map((x) => mk(String(x.k), label[String(x.k)] ?? String(x.k), { orders: n(x.orders), amount: n(x.amount) }));
  }

  // ---------- dashboard ----------

  async dashboard(user: AuthUser, outletId?: string) {
    const oScope = this.outletFilter(user, outletId, 'o.outlet_id');
    const rScope = this.outletFilter(user, outletId, 'r.outlet_id');
    const R = ReportsService;
    // "Hari ini" = tanggal lokal outlet saat ini.
    const today = (col: string) => Prisma.raw(`(${col} AT TIME ZONE ol.timezone)::date = (now() AT TIME ZONE ol.timezone)::date`);
    const dayOf = (col: string) => Prisma.raw(`CASE WHEN (${col} AT TIME ZONE ol.timezone)::date = (now() AT TIME ZONE ol.timezone)::date THEN 'today' ELSE 'yesterday' END`);
    const twoDays = (col: string) => Prisma.raw(`(${col} AT TIME ZONE ol.timezone)::date >= (now() AT TIME ZONE ol.timezone)::date - 1`);

    const [os, rs, top, outs, hours] = await this.prisma.tenantTx((tx) => Promise.all([
      tx.$queryRaw<Row[]>(Prisma.sql`SELECT ${dayOf('o.occurred_at')} AS d, count(*) AS orders, sum(o.total) AS gross
        FROM "order" o JOIN outlet ol ON ol.id = o.outlet_id
        WHERE o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED') ${oScope} AND ${twoDays('o.occurred_at')} GROUP BY 1`),
      tx.$queryRaw<Row[]>(Prisma.sql`SELECT ${dayOf('r.occurred_at')} AS d, sum(r.amount) AS amount
        FROM refund r JOIN outlet ol ON ol.id = r.outlet_id WHERE true ${rScope} AND ${twoDays('r.occurred_at')} GROUP BY 1`),
      tx.$queryRaw<Row[]>(Prisma.sql`SELECT oi.product_id::text AS id, max(oi.name) AS name, sum(oi.qty) AS qty, sum(oi.line_total) AS amount
        FROM order_item oi JOIN "order" o ON o.id = oi.order_id JOIN outlet ol ON ol.id = o.outlet_id
        WHERE o.deleted_at IS NULL AND o.status = 'COMPLETED' AND oi.deleted_at IS NULL ${oScope} AND ${today('o.occurred_at')}
        GROUP BY 1 ORDER BY qty DESC, amount DESC LIMIT 5`),
      tx.$queryRaw<Row[]>(Prisma.sql`SELECT ol.id::text AS id, ol.name AS name,
          (SELECT count(*) FROM "order" o WHERE o.outlet_id = ol.id AND o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED')
             AND (o.occurred_at AT TIME ZONE ol.timezone)::date = (now() AT TIME ZONE ol.timezone)::date) AS orders,
          (SELECT COALESCE(sum(o.total),0) FROM "order" o WHERE o.outlet_id = ol.id AND o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED')
             AND (o.occurred_at AT TIME ZONE ol.timezone)::date = (now() AT TIME ZONE ol.timezone)::date)
          - (SELECT COALESCE(sum(r.amount),0) FROM refund r WHERE r.outlet_id = ol.id
             AND (r.occurred_at AT TIME ZONE ol.timezone)::date = (now() AT TIME ZONE ol.timezone)::date) AS net
        FROM outlet ol WHERE ol.deleted_at IS NULL ${this.outletFilter(user, outletId, 'ol.id')} ORDER BY ol.name`),
      tx.$queryRaw<Row[]>(Prisma.sql`SELECT ${R.localHour('o.occurred_at')}::text AS k, count(*) AS orders, sum(o.total) AS amount
        FROM "order" o JOIN outlet ol ON ol.id = o.outlet_id
        WHERE o.deleted_at IS NULL AND o.status IN ('COMPLETED','REFUNDED') ${oScope} AND ${today('o.occurred_at')} GROUP BY 1`),
    ]));

    const day = (d: 'today' | 'yesterday') => {
      const o = os.find((x) => x.d === d), r = rs.find((x) => x.d === d);
      const orders = n(o?.orders), gross = n(o?.gross), refunds = n(r?.amount);
      return { orders, gross, refunds, net: gross - refunds, averageOrder: orders ? Math.round(gross / orders) : 0 };
    };
    const hm = new Map(hours.map((x) => [String(x.k), x]));
    return {
      today: day('today'), yesterday: day('yesterday'),
      topProducts: top.map((x) => ({ productId: String(x.id), name: String(x.name), quantity: n(x.qty), amount: n(x.amount) })),
      outlets: outs.map((x) => ({ outletId: String(x.id), name: String(x.name), orders: n(x.orders), net: n(x.net) })),
      hourly: Array.from({ length: 24 }, (_, h) => {
        const x = hm.get(String(h)), amount = n(x?.amount);
        return { key: String(h), label: `${String(h).padStart(2, '0')}:00`, orders: n(x?.orders), quantity: 0, amount, refunds: 0, net: amount };
      }),
    };
  }

  // ---------- laporan refund ----------

  async refunds(user: AuthUser, q: { from: string; to: string; outletId?: string }) {
    this.checkRange(q.from, q.to);
    const scope = this.outletFilter(user, q.outletId, 'r.outlet_id');
    const rows = await this.prisma.tenantTx((tx) => tx.$queryRaw<Row[]>(Prisma.sql`
      SELECT r.id::text AS id, r.order_id::text AS order_id, o.receipt_no, ol.name AS outlet_name, r.amount, r.reason,
             COALESCE(ru.name, '-') AS requested_by, COALESCE(au.name, '-') AS approved_by, r.occurred_at
      FROM refund r JOIN outlet ol ON ol.id = r.outlet_id JOIN "order" o ON o.id = r.order_id
      LEFT JOIN "user" ru ON ru.id = r.requested_by_id LEFT JOIN "user" au ON au.id = r.approved_by_id
      WHERE true ${scope} ${ReportsService.inRange('r.occurred_at', q.from, q.to)}
      ORDER BY r.occurred_at DESC LIMIT 1000`));
    return {
      from: q.from, to: q.to, count: rows.length, total: rows.reduce((s, x) => s + n(x.amount), 0),
      rows: rows.map((x) => ({
        id: String(x.id), orderId: String(x.order_id), receiptNo: String(x.receipt_no), outletName: String(x.outlet_name),
        amount: n(x.amount), reason: String(x.reason), requestedBy: String(x.requested_by), approvedBy: String(x.approved_by),
        occurredAt: new Date(x.occurred_at as string | Date).toISOString(),
      })),
    };
  }

  // ---------- ekspor ----------

  /** CSV berpemisah titik koma + BOM supaya langsung terbaca benar di Excel (locale Indonesia). */
  async salesCsv(user: AuthUser, q: { from: string; to: string; outletId?: string; groupBy: GroupBy }) {
    const rep = await this.sales(user, q);
    const esc = (v: string | number) => {
      const s = String(v);
      // Cegah formula injection di Excel untuk teks yang diawali karakter formula.
      const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const head = ['Kelompok', 'Transaksi', 'Jumlah barang', 'Penjualan', 'Refund', 'Bersih'];
    const lines = [
      `Laporan penjualan per ${q.groupBy};${q.from} s/d ${q.to}`,
      head.join(';'),
      ...rep.rows.map((r) => [r.label, r.orders, r.quantity, r.amount, r.refunds, r.net].map(esc).join(';')),
      ['TOTAL', rep.totals.orderCount, '', rep.totals.gross, rep.totals.refundTotal, rep.totals.net].map(esc).join(';'),
    ];
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
}
