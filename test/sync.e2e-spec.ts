import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { auth, createTestApp, run } from './helpers.js';

describe('Sinkron & transaksi', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let owner: { accessToken: string };
  let other: { accessToken: string };
  let outletId: string;
  let deviceId: string;
  let cashierId: string;
  let productId: string;
  let T: string; // token kasir (PIN login)

  const now = () => new Date().toISOString();
  const uuid = () => randomUUID();

  const orderEvent = (over: Record<string, unknown> = {}, shiftId?: string) => {
    const id = uuid();
    const receiptNo = `T-${id.slice(0, 8)}`;
    return {
      id: uuid(),
      type: 'order.completed',
      occurredAt: now(),
      payload: {
        orderId: id, receiptNo, shiftId, cashierId, occurredAt: now(),
        subtotal: 20000, discountTotal: 2000, serviceTotal: 0, taxTotal: 1980, taxInclusive: false, roundingTotal: 20,
        total: 20000,
        items: [{
          id: uuid(), productId, name: 'Es Teh', unitPrice: 10000, qty: 2, discount: 2000, lineTotal: 18000,
          modifiers: [{ name: 'Less sugar', priceDelta: 0 }],
        }],
        payments: [{ id: uuid(), method: 'CASH', amount: 20000, cashReceived: 50000, changeGiven: 30000 }],
        ...over,
      },
    };
  };
  // subtotal 20000 - diskon 2000 = 18000 (+pajak 1980 = 19980) + pembulatan 20 = 20000.

  const push = (events: unknown[], token = T, dev = deviceId) =>
    http.post('/api/v1/sync/push').set(auth(token)).send({ deviceId: dev, events });

  /** QRIS sah hanya bila tagihannya lunas: buat tagihan lalu simulasikan pembayaran (provider sandbox). */
  const paidQris = async (amount: number) => {
    const id = uuid();
    await http.post('/api/v1/payments/qris').set(auth(T)).send({ id, outletId, amount }).expect(201);
    await http.post(`/api/v1/payments/${id}/sandbox-pay`).set(auth(T)).expect(200);
    return id;
  };

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http;
    owner = await t.registerTenant('sync-a');
    other = await t.registerTenant('sync-b');
    const { body: o } = await http.get('/api/v1/outlets').set(auth(owner.accessToken));
    outletId = o.data[0].id;

    const { body: p } = await http.post('/api/v1/products').set(auth(owner.accessToken)).send({ name: 'Es Teh', price: 10000 }).expect(201);
    productId = p.id;

    const { body: staff } = await http.post('/api/v1/staff').set(auth(owner.accessToken)).send({
      name: 'Kasir Satu', email: `kasir-sync-${run}@example.com`, pin: '123456', roles: [{ outletId, role: 'CASHIER' }],
    }).expect(201);
    cashierId = staff.id;

    const { body: dev } = await http.post('/api/v1/devices/register').set(auth(owner.accessToken)).send({ outletId, name: 'Kasir 1' }).expect(201);
    deviceId = dev.id;

    const { body: login } = await http.post('/api/v1/auth/pin-login').send({ deviceId, userId: cashierId, pin: '123456' }).expect(200);
    T = login.accessToken;
  });
  afterAll(() => app.close());

  describe('perangkat & PIN', () => {
    it('kode perangkat otomatis dan unik; hanya owner/manajer yang boleh mendaftar', async () => {
      const { body: d2 } = await http.post('/api/v1/devices/register').set(auth(owner.accessToken)).send({ outletId, name: 'Kasir 2' }).expect(201);
      expect(d2.code).toMatch(/^D\d+$/);
      await http.post('/api/v1/devices/register').set(auth(T)).send({ outletId, name: 'Nakal' }).expect(403);
    });

    it('PIN salah, perangkat asing, atau user tanpa peran di outlet ditolak dengan pesan yang sama', async () => {
      const bad = (body: object) => http.post('/api/v1/auth/pin-login').send(body).expect(401);
      const r1 = await bad({ deviceId, userId: cashierId, pin: '000000' });
      const r2 = await bad({ deviceId: uuid(), userId: cashierId, pin: '123456' });
      const { body: otherUser } = await http.get('/api/v1/auth/me').set(auth(other.accessToken));
      const r3 = await bad({ deviceId, userId: otherUser.user.id, pin: '123456' });
      expect(r2.body.message).toBe(r1.body.message);
      expect(r3.body.message).toBe(r1.body.message);
    });

    it('kasir tidak bisa membaca daftar order (hanya owner/manajer)', async () => {
      await http.get('/api/v1/orders').set(auth(T)).expect(403);
    });
  });

  describe('bootstrap & pull', () => {
    it('bootstrap memuat outlet, staf (dengan hash PIN), katalog, dan cursor', async () => {
      const { body } = await http.get('/api/v1/sync/bootstrap').query({ outletId }).set(auth(T)).expect(200);
      expect(body.cursor).toBeGreaterThan(0);
      expect(body.outlet).toHaveLength(1);
      expect(body.product.map((x: { id: string }) => x.id)).toContain(productId);
      const staf = body.staff.find((s: { id: string }) => s.id === cashierId);
      expect(staf).toMatchObject({ role: 'CASHIER', isActive: true });
      expect(staf.pinHash).toMatch(/^\$argon2id\$/);
      expect(JSON.stringify(body)).not.toContain('tenantId');
    });

    it('pull mengembalikan perubahan sesudah cursor, termasuk penghapusan, tanpa celah', async () => {
      const { body: b } = await http.get('/api/v1/sync/bootstrap').query({ outletId }).set(auth(T));
      const { body: np } = await http.post('/api/v1/products').set(auth(owner.accessToken)).send({ name: 'Kopi', price: 15000 });
      await http.delete(`/api/v1/products/${productId}`).set(auth(owner.accessToken)).expect(200);

      const { body: pull } = await http.get('/api/v1/sync/pull').query({ outletId, cursor: b.cursor }).set(auth(T)).expect(200);
      const seqs = pull.changes.map((c: { seq: number }) => c.seq);
      expect(seqs).toEqual([...seqs].sort((a, c) => a - c));
      expect(pull.changes.find((c: { entity: string; data: { id: string } }) => c.entity === 'product' && c.data.id === np.id)?.op).toBe('upsert');
      expect(pull.changes.find((c: { entity: string; data: { id: string } }) => c.entity === 'product' && c.data.id === productId)?.op).toBe('delete');

      // Tanpa perubahan baru: kosong dan cursor tetap.
      const { body: again } = await http.get('/api/v1/sync/pull').query({ outletId, cursor: pull.nextCursor }).set(auth(T));
      expect(again.changes).toEqual([]);
      expect(again.hasMore).toBe(false);

      // Halaman kecil: hasMore + lanjut dengan nextCursor sampai habis, semua perubahan terambil sekali.
      const all: number[] = [];
      let cur = 0, more = true;
      while (more) {
        const { body: pg } = await http.get('/api/v1/sync/pull').query({ outletId, cursor: cur, limit: 3 }).set(auth(T));
        all.push(...pg.changes.map((c: { seq: number }) => c.seq));
        cur = pg.nextCursor; more = pg.hasMore;
      }
      expect(new Set(all).size).toBe(all.length);
      productId = np.id; // produk lama sudah dihapus; pakai yang baru untuk tes berikutnya
    });

    it('pull outlet milik tenant lain: 404, keberadaannya tidak dibocorkan', async () => {
      await http.get('/api/v1/sync/pull').query({ outletId }).set(auth(other.accessToken)).expect(404);
    });
  });

  describe('push', () => {
    it('order tunai diterima; kirim ulang event yang sama = already_processed dan tidak menggandakan order', async () => {
      const ev = orderEvent();
      const r1 = await push([ev]).expect(200);
      expect(r1.body.results[0]).toMatchObject({ id: ev.id, status: 'accepted' });
      const r2 = await push([ev]).expect(200);
      expect(r2.body.results[0].status).toBe('already_processed');

      const { body: list } = await http.get('/api/v1/orders').query({ q: ev.payload.receiptNo }).set(auth(owner.accessToken)).expect(200);
      expect(list.data).toHaveLength(1);
      const { body: o } = await http.get(`/api/v1/orders/${ev.payload.orderId}`).set(auth(owner.accessToken)).expect(200);
      expect(o).toMatchObject({ total: 20000, subtotal: 20000, discountTotal: 2000, roundingTotal: 20, status: 'COMPLETED' });
      expect(o.items[0].modifiers).toHaveLength(1);
      expect(o.payments[0]).toMatchObject({ method: 'CASH', amount: 20000, cashReceived: 50000, changeGiven: 30000 });
    });

    it('event dobel dalam satu batch hanya diproses sekali', async () => {
      const ev = orderEvent();
      const { body } = await push([ev, ev]).expect(200);
      expect(body.results.map((r: { status: string }) => r.status)).toEqual(['accepted', 'already_processed']);
    });

    it('total tidak konsisten ditolak, masuk karantina, dan tidak membuat order', async () => {
      const bad = orderEvent({ total: 19999 });
      const { body } = await push([bad]).expect(200);
      expect(body.results[0]).toMatchObject({ status: 'rejected', reason: 'TOTAL_MISMATCH' });
      await http.get(`/api/v1/orders/${bad.payload.orderId}`).set(auth(owner.accessToken)).expect(404);

      // Kirim ulang event yang ditolak: idempoten (tetap tercatat satu kali).
      const again = await push([bad]);
      expect(again.body.results[0].status).toBe('already_processed');

      const { body: q } = await http.get('/api/v1/sync/rejected').set(auth(owner.accessToken)).expect(200);
      const row = q.data.find((r: { id: string }) => r.id === bad.id);
      expect(row.reason).toContain('TOTAL_MISMATCH');
      expect(row.payload.payload ?? row.payload).toBeTruthy(); // payload asli tersimpan, tidak hilang
    });

    it('pembayaran kurang dari total ditolak', async () => {
      const ev = orderEvent({ payments: [{ id: uuid(), method: 'CASH', amount: 10000 }] });
      const { body } = await push([ev]);
      expect(body.results[0]).toMatchObject({ status: 'rejected', reason: 'PAYMENT_MISMATCH' });
    });

    it('nomor struk dobel pada order berbeda ditolak', async () => {
      const a = orderEvent();
      const b = orderEvent({ receiptNo: a.payload.receiptNo });
      const { body } = await push([a, b]);
      expect(body.results[0].status).toBe('accepted');
      expect(body.results[1]).toMatchObject({ status: 'rejected', reason: 'DUPLICATE_RECEIPT' });
    });

    it('produk yang sudah dihapus tetap diterima; id produk asing ditolak', async () => {
      const { body: tmp } = await http.post('/api/v1/products').set(auth(owner.accessToken)).send({ name: 'Sementara', price: 10000 });
      await http.delete(`/api/v1/products/${tmp.id}`).set(auth(owner.accessToken)).expect(200);
      const okEv = orderEvent({ items: [{ id: uuid(), productId: tmp.id, name: 'Sementara', unitPrice: 20000, qty: 1, discount: 0, lineTotal: 20000, modifiers: [] }],
        subtotal: 20000, discountTotal: 0, taxTotal: 0, roundingTotal: 0 });
      const ghost = orderEvent({ items: [{ id: uuid(), productId: uuid(), name: 'Hantu', unitPrice: 20000, qty: 1, discount: 0, lineTotal: 20000, modifiers: [] }],
        subtotal: 20000, discountTotal: 0, taxTotal: 0, roundingTotal: 0 });
      const { body } = await push([okEv, ghost]);
      expect(body.results[0].status).toBe('accepted');
      expect(body.results[1]).toMatchObject({ status: 'rejected', reason: 'PRODUCT_UNKNOWN' });
    });

    it('pajak inklusif: total = dasar + service (+ pembulatan), pajak hanya dirinci', async () => {
      const ev = orderEvent({
        subtotal: 20000, discountTotal: 2000, taxTotal: 1784, taxInclusive: true, serviceTotal: 0, roundingTotal: 0, total: 18000,
        payments: [{ id: uuid(), method: 'QRIS', amount: 18000, qrisIntentId: await paidQris(18000) }],
      });
      const { body } = await push([ev]);
      expect(body.results[0].status).toBe('accepted');
    });

    it('batch > 100 event, payload tidak valid, dan perangkat milik tenant lain', async () => {
      await push(Array.from({ length: 101 }, () => orderEvent())).expect(400);
      const broken = { id: uuid(), type: 'order.completed', occurredAt: now(), payload: { orderId: 'bukan-uuid' } };
      const { body } = await push([broken]).expect(200);
      expect(body.results[0]).toMatchObject({ status: 'rejected', reason: 'PAYLOAD_INVALID' });
      await push([orderEvent()], other.accessToken).expect(404);
    });
  });

  describe('shift & kas', () => {
    it('urutan acak dalam satu batch: tutup shift dikirim lebih dulu dari buka; ringkasan kas benar', async () => {
      const shiftId = uuid();
      const open = { id: uuid(), type: 'shift.opened', occurredAt: '2026-12-02T01:00:00Z',
        payload: { shiftId, openedById: cashierId, openedAt: '2026-12-02T01:00:00Z', openingCash: 100000 } };
      const o1 = orderEvent({}, shiftId); // tunai 20.000
      const qris = orderEvent({
        subtotal: 20000, discountTotal: 2000, taxTotal: 1980, roundingTotal: 20, total: 20000,
        payments: [{ id: uuid(), method: 'QRIS', amount: 20000, qrisIntentId: await paidQris(20000) }],
      }, shiftId);
      const cashIn = { id: uuid(), type: 'cash.moved', occurredAt: now(),
        payload: { movementId: uuid(), shiftId, userId: cashierId, type: 'IN', amount: 5000, reason: 'Tambah receh', occurredAt: now() } };
      const cashOut = { id: uuid(), type: 'cash.moved', occurredAt: now(),
        payload: { movementId: uuid(), shiftId, userId: cashierId, type: 'OUT', amount: 3000, reason: 'Beli es batu', occurredAt: now() } };
      const close = { id: uuid(), type: 'shift.closed', occurredAt: now(),
        payload: { shiftId, closedById: cashierId, closedAt: now(), closingCash: 121000, note: 'aman' } };

      // Sengaja diacak: tutup dulu, buka terakhir.
      const { body } = await push([close, o1, cashOut, qris, cashIn, open]).expect(200);
      expect(body.results.map((r: { status: string }) => r.status)).toEqual(Array(6).fill('accepted'));

      const { body: s } = await http.get(`/api/v1/shifts/${shiftId}/summary`).set(auth(owner.accessToken)).expect(200);
      expect(s.orderCount).toBe(2);
      expect(s.totalSales).toBe(40000);
      expect(s.cash).toEqual({ opening: 100000, sales: 20000, in: 5000, out: 3000, refunds: 0, expected: 122000, counted: 121000, difference: -1000 });
      expect(s.payments).toEqual(expect.arrayContaining([
        expect.objectContaining({ method: 'CASH', amount: 20000 }),
        expect.objectContaining({ method: 'QRIS', amount: 20000 }),
      ]));

      const { body: list } = await http.get('/api/v1/shifts').query({ state: 'closed' }).set(auth(owner.accessToken));
      expect(list.data.map((x: { id: string }) => x.id)).toContain(shiftId);
    });

    it('tutup shift dua kali atau shift tidak dikenal ditolak', async () => {
      const shiftId = uuid();
      const evs = [
        { id: uuid(), type: 'shift.opened', occurredAt: now(), payload: { shiftId, openedById: cashierId, openedAt: now(), openingCash: 0 } },
        { id: uuid(), type: 'shift.closed', occurredAt: now(), payload: { shiftId, closedById: cashierId, closedAt: now(), closingCash: 0 } },
      ];
      await push(evs).expect(200);
      const again = { id: uuid(), type: 'shift.closed', occurredAt: now(), payload: { shiftId, closedById: cashierId, closedAt: now(), closingCash: 0 } };
      const unknown = { id: uuid(), type: 'shift.closed', occurredAt: now(), payload: { shiftId: uuid(), closedById: cashierId, closedAt: now(), closingCash: 0 } };
      const { body } = await push([again, unknown]);
      expect(body.results[0]).toMatchObject({ status: 'rejected', reason: 'SHIFT_ALREADY_CLOSED' });
      expect(body.results[1]).toMatchObject({ status: 'rejected', reason: 'SHIFT_NOT_FOUND' });
    });
  });


  describe('nama rujukan (tanpa perlu /staff)', () => {
    it('order, shift, kas, dan event ditolak membawa nama kasir/perangkat/outlet; manajer ikut melihat', async () => {
      await http.post('/api/v1/staff').set(auth(owner.accessToken)).send({
        name: 'Manajer Satu', email: `mgr-sync-${run}@example.com`, password: 'manajer-123', roles: [{ outletId, role: 'MANAGER' }],
      }).expect(201);
      const { body: ml } = await http.post('/api/v1/auth/login').send({ identifier: `mgr-sync-${run}@example.com`, password: 'manajer-123' }).expect(200);
      await http.get('/api/v1/staff').set(auth(ml.accessToken)).expect(403); // premisnya: manajer memang tidak boleh /staff

      const shiftId = uuid();
      const open = { id: uuid(), type: 'shift.opened', occurredAt: now(), payload: { shiftId, openedById: cashierId, openedAt: now(), openingCash: 1000 } };
      const o = orderEvent({}, shiftId);
      const move = { id: uuid(), type: 'cash.moved', occurredAt: now(),
        payload: { movementId: uuid(), shiftId, userId: cashierId, type: 'IN', amount: 500, reason: 'receh', occurredAt: now() } };
      const bad = orderEvent({ total: 1 });
      await push([open, o, move, bad]).expect(200);

      const { body: list } = await http.get('/api/v1/orders').query({ q: o.payload.receiptNo }).set(auth(ml.accessToken)).expect(200);
      expect(list.data[0]).toMatchObject({
        itemCount: 1,
        cashier: { id: cashierId, name: 'Kasir Satu' },
        device: { id: deviceId, name: 'Kasir 1' },
        outlet: { id: outletId },
      });
      expect(list.data[0]._count).toBeUndefined();

      const { body: det } = await http.get(`/api/v1/orders/${o.payload.orderId}`).set(auth(ml.accessToken)).expect(200);
      expect(det.cashier.name).toBe('Kasir Satu');
      expect(det.device.code).toMatch(/^D\d+$/);

      const { body: s } = await http.get(`/api/v1/shifts/${shiftId}/summary`).set(auth(ml.accessToken)).expect(200);
      expect(s.shift).toMatchObject({ openedBy: { name: 'Kasir Satu' }, closedBy: null, device: { id: deviceId } });
      expect(s.cashMovements[0].user.name).toBe('Kasir Satu');

      const { body: rej } = await http.get('/api/v1/sync/rejected').query({ outletId }).set(auth(ml.accessToken)).expect(200);
      const r = rej.data.find((x: { id: string }) => x.id === bad.id);
      expect(r).toMatchObject({ reasonCode: 'TOTAL_MISMATCH', device: { id: deviceId } });
      expect(r.reasonMessage).toBeTruthy();

      // Filter outlet milik tenant lain tidak membocorkan apa pun.
      const { body: other404 } = await http.get('/api/v1/sync/rejected').query({ outletId }).set(auth(other.accessToken));
      expect(other404.data ?? []).toEqual([]);
    });

    it('nama kasir yang sudah dihapus tetap tampil di riwayat lama', async () => {
      const { body: tmp } = await http.post('/api/v1/staff').set(auth(owner.accessToken)).send({
        name: 'Kasir Dua', email: `k2-sync-${run}@example.com`, pin: '654321', roles: [{ outletId, role: 'CASHIER' }],
      }).expect(201);
      const ev = orderEvent({ cashierId: tmp.id });
      await push([ev]).expect(200);
      await http.delete(`/api/v1/staff/${tmp.id}`).set(auth(owner.accessToken)).expect(200);
      const { body: det } = await http.get(`/api/v1/orders/${ev.payload.orderId}`).set(auth(owner.accessToken)).expect(200);
      expect(det.cashier).toMatchObject({ id: tmp.id, name: 'Kasir Dua' });
    });
  });

  describe('isolasi tenant', () => {
    it('tenant lain tidak melihat order, shift, perangkat, maupun karantina', async () => {
      const ev = orderEvent();
      await push([ev]).expect(200);
      await http.get(`/api/v1/orders/${ev.payload.orderId}`).set(auth(other.accessToken)).expect(404);
      const { body: orders } = await http.get('/api/v1/orders').set(auth(other.accessToken)).expect(200);
      expect(orders.data).toEqual([]);
      const { body: devs } = await http.get('/api/v1/devices').set(auth(other.accessToken)).expect(200);
      expect(devs).toEqual([]);
      const { body: rej } = await http.get('/api/v1/sync/rejected').set(auth(other.accessToken)).expect(200);
      expect(rej.data).toEqual([]);
    });

    it('hapus perangkat mencabut sesi PIN-nya', async () => {
      const { body: d } = await http.post('/api/v1/devices/register').set(auth(owner.accessToken)).send({ outletId, name: 'Sementara' });
      const { body: l } = await http.post('/api/v1/auth/pin-login').send({ deviceId: d.id, userId: cashierId, pin: '123456' }).expect(200);
      await http.delete(`/api/v1/devices/${d.id}`).set(auth(owner.accessToken)).expect(200);
      await http.post('/api/v1/auth/refresh').send({ refreshToken: l.refreshToken }).expect(401);
      await http.post('/api/v1/auth/pin-login').send({ deviceId: d.id, userId: cashierId, pin: '123456' }).expect(401);
    });
  });
});
