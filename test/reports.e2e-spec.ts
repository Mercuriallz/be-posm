import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { auth, createTestApp, run } from './helpers.js';

const jakarta = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

describe('Laporan (Tahap 6)', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let owner: { accessToken: string };
  let other: { accessToken: string };
  let outletId: string;
  let deviceId: string;
  let cashierId: string;
  let managerId: string;
  let cashierToken: string;
  let kopiId: string;
  let rotiId: string;
  let shiftId: string;
  let refundedOrder: string;

  const O = () => auth(owner.accessToken);
  const uuid = () => randomUUID();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const today = jakarta(new Date());
  const yesterday = jakarta(new Date(Date.now() - 24 * 3_600_000));

  const order = (productId: string, name: string, unit: number, method: string, at = hoursAgo(0)) => {
    const orderId = uuid();
    const total = unit * 2;
    return {
      orderId,
      event: {
        id: uuid(), type: 'order.completed', occurredAt: at,
        payload: {
          orderId, receiptNo: `R6-${orderId.slice(0, 8)}`, shiftId, cashierId, occurredAt: at,
          subtotal: total, discountTotal: 0, serviceTotal: 0, taxTotal: 0, taxInclusive: false, roundingTotal: 0, total,
          items: [{ id: uuid(), productId, name, unitPrice: unit, qty: 2, discount: 0, lineTotal: total, modifiers: [] }],
          payments: [{ id: uuid(), method, amount: total, ...(method === 'CASH' ? { cashReceived: total, changeGiven: 0 } : { reference: 'APP123' }) }],
        },
      },
    };
  };
  const push = (events: unknown[]) => http.post('/api/v1/sync/push').set(auth(cashierToken)).send({ deviceId, events });

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http;
    owner = await t.registerTenant('rep-a');
    other = await t.registerTenant('rep-b');
    outletId = (await http.get('/api/v1/outlets').set(O())).body.data[0].id;
    cashierId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Kasir Lap', email: `kasir-lap-${run}@example.com`, pin: '123456', roles: [{ outletId, role: 'CASHIER' }],
    }).expect(201)).body.id;
    managerId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Manajer Lap', email: `mgr-lap-${run}@example.com`, password: 'rahasia-manajer', pin: '654321', roles: [{ outletId, role: 'MANAGER' }],
    }).expect(201)).body.id;
    deviceId = (await http.post('/api/v1/devices/register').set(O()).send({ outletId, name: 'Kasir Lap 1' }).expect(201)).body.id;
    cashierToken = (await http.post('/api/v1/auth/pin-login').send({ deviceId, userId: cashierId, pin: '123456' }).expect(200)).body.accessToken;
    const cat = (await http.post('/api/v1/categories').set(O()).send({ name: 'Minuman' }).expect(201)).body.id;
    kopiId = (await http.post('/api/v1/products').set(O()).send({ name: 'Kopi Susu', price: 10000, categoryId: cat }).expect(201)).body.id;
    rotiId = (await http.post('/api/v1/products').set(O()).send({ name: 'Roti Bakar', price: 5000 }).expect(201)).body.id;

    shiftId = uuid();
    await push([{ id: uuid(), type: 'shift.opened', occurredAt: hoursAgo(1), payload: { shiftId, openedById: cashierId, openedAt: hoursAgo(30), openingCash: 0 } }]).expect(200);

    // Hari ini: 2 order tunai kopi (satu di-refund) + 1 order kartu roti. Kemarin: 1 order tunai kopi.
    const a = order(kopiId, 'Kopi Susu', 10000, 'CASH');
    const b = order(kopiId, 'Kopi Susu', 10000, 'CASH');
    const c = order(rotiId, 'Roti Bakar', 5000, 'CARD');
    const d = order(kopiId, 'Kopi Susu', 10000, 'CASH', hoursAgo(24));
    refundedOrder = b.orderId;
    const { body } = await push([a, b, c, d].map((x) => x.event)).expect(200);
    for (const r of body.results) expect(r.status).toBe('accepted');
    await http.post(`/api/v1/orders/${refundedOrder}/refund`).set('Idempotency-Key', uuid()).set(auth(cashierToken))
      .send({ approverId: managerId, pin: '654321', reason: 'Salah pesan', shiftId }).expect(201);
  });
  afterAll(() => app.close());

  const sales = (groupBy: string, extra: object = {}, token = O()) =>
    http.get('/api/v1/reports/sales').query({ from: yesterday, to: today, groupBy, ...extra }).set(token);

  it('total: bruto, refund, neto, rata-rata', async () => {
    const { body } = await sales('day').expect(200);
    expect(body.totals).toMatchObject({ orderCount: 4, gross: 70000, refundCount: 1, refundTotal: 20000, net: 50000, averageOrder: 17500 });
  });

  it('per hari: isi hari kosong, refund dikurangkan di hari refund', async () => {
    const { body } = await sales('day').expect(200);
    expect(body.rows.map((r: { key: string }) => r.key)).toEqual([yesterday, today]);
    expect(body.rows[0]).toMatchObject({ orders: 1, amount: 20000, refunds: 0, net: 20000 });
    expect(body.rows[1]).toMatchObject({ orders: 3, amount: 50000, refunds: 20000, net: 30000 });
    const { body: wide } = await sales('day', { from: jakarta(new Date(Date.now() - 4 * 86_400_000)) }).expect(200);
    expect(wide.rows).toHaveLength(5);
    expect(wide.rows[0]).toMatchObject({ orders: 0, amount: 0 });
  });

  it('per jam: 24 baris, jumlahnya sama dengan bruto', async () => {
    const { body } = await sales('hour').expect(200);
    expect(body.rows).toHaveLength(24);
    expect(body.rows.reduce((s: number, r: { amount: number }) => s + r.amount, 0)).toBe(70000);
  });

  it('per produk dan per kategori hanya menghitung order yang tidak di-refund', async () => {
    const { body: p } = await sales('product').expect(200);
    expect(p.rows).toHaveLength(2);
    expect(p.rows[0]).toMatchObject({ key: kopiId, label: 'Kopi Susu', quantity: 4, amount: 40000, orders: 2 });
    expect(p.rows[1]).toMatchObject({ key: rotiId, quantity: 2, amount: 10000 });
    const { body: c } = await sales('category').expect(200);
    expect(c.rows.map((r: { label: string; amount: number }) => [r.label, r.amount])).toEqual([['Minuman', 40000], ['Tanpa kategori', 10000]]);
  });

  it('per kasir dan per metode bayar', async () => {
    const { body: k } = await sales('cashier').expect(200);
    expect(k.rows).toHaveLength(1);
    expect(k.rows[0]).toMatchObject({ key: cashierId, label: 'Kasir Lap', orders: 3, amount: 50000 });
    const { body: m } = await sales('payment').expect(200);
    expect(m.rows.map((r: { key: string; amount: number }) => [r.key, r.amount])).toEqual([['CASH', 40000], ['CARD', 10000]]);
  });

  it('dashboard: hari ini vs kemarin, terlaris, per outlet, per jam', async () => {
    const { body } = await http.get('/api/v1/reports/dashboard').set(O()).expect(200);
    expect(body.today).toMatchObject({ orders: 3, gross: 50000, refunds: 20000, net: 30000 });
    expect(body.yesterday).toMatchObject({ orders: 1, gross: 20000, refunds: 0, net: 20000 });
    expect(body.topProducts[0]).toMatchObject({ productId: kopiId, quantity: 2, amount: 20000 });
    expect(body.outlets).toEqual([expect.objectContaining({ outletId, orders: 3, net: 30000 })]);
    expect(body.hourly).toHaveLength(24);
  });

  it('laporan refund memuat alasan dan penyetuju', async () => {
    const { body } = await http.get('/api/v1/reports/refunds').query({ from: today, to: today }).set(O()).expect(200);
    expect(body).toMatchObject({ count: 1, total: 20000 });
    expect(body.rows[0]).toMatchObject({ orderId: refundedOrder, amount: 20000, reason: 'Salah pesan', approvedBy: 'Manajer Lap', requestedBy: 'Kasir Lap' });
  });

  it('ekspor CSV: BOM, judul, baris dan total', async () => {
    const res = await http.get('/api/v1/reports/sales/export').query({ from: yesterday, to: today, groupBy: 'product' }).set(O()).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain(`penjualan-product-${yesterday}_${today}.csv`);
    const text = res.text.replace(/^﻿/, '');
    expect(res.text.startsWith('﻿')).toBe(true);
    expect(text).toContain('Kelompok;Transaksi;Jumlah barang;Penjualan;Refund;Bersih');
    expect(text).toContain('Kopi Susu;2;4;40000;0;40000');
    expect(text).toContain('TOTAL;4;;70000;20000;50000');
  });

  it('validasi rentang dan hak akses', async () => {
    await sales('day', { from: today, to: yesterday }).expect(400);
    await sales('day', { from: '2020-01-01', to: today }).expect(400);
    await sales('day', { from: '01-01-2026' }).expect(400);
    await sales('minggu').expect(400);
    const mgr = (await http.post('/api/v1/auth/login').send({ identifier: `mgr-lap-${run}@example.com`, password: 'rahasia-manajer' }).expect(200)).body.accessToken;
    await sales('day', {}, auth(mgr)).expect(200); // manajer boleh melihat outletnya
    await sales('day', { outletId: uuid() }, auth(mgr)).expect(403);
    await sales('day', {}, auth(cashierToken)).expect(403);
    await http.get('/api/v1/reports/dashboard').expect(401);
  });

  it('tenant lain tidak melihat data ini', async () => {
    const token = auth(other.accessToken);
    const { body } = await sales('day', {}, token).expect(200);
    expect(body.totals).toMatchObject({ orderCount: 0, gross: 0, refundTotal: 0, net: 0 });
    const { body: d } = await http.get('/api/v1/reports/dashboard').set(token).expect(200);
    expect(d.today.orders).toBe(0);
    expect(d.topProducts).toEqual([]);
    expect(d.outlets).toHaveLength(1);
    const { body: r } = await http.get('/api/v1/reports/refunds').query({ from: today, to: today }).set(token).expect(200);
    expect(r.count).toBe(0);
  });
});
