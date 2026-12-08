import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { PostgresIdempotencyStore } from '../src/common/idempotency/postgres-idempotency.store.js';
import { auth, createTestApp, run } from './helpers.js';

describe('Idempotency-Key', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let messages: Awaited<ReturnType<typeof createTestApp>>['messages'];
  let owner: { accessToken: string };
  let other: { accessToken: string };
  let outletId: string;
  let ingredientId: string;
  let deviceToken: string;
  let managerId: string;

  const O = () => auth(owner.accessToken);
  const uuid = () => randomUUID();
  const now = () => new Date().toISOString();
  const K = 'Idempotency-Key';

  const stockQty = async () => {
    const { body } = await http.get('/api/v1/stocks').query({ outletId }).set(O()).expect(200);
    return (body.data.find((r: { ingredientId: string }) => r.ingredientId === ingredientId)?.qty ?? 0) as number;
  };
  const stockIn = (key: string | undefined, qty = 100, token = O()) => {
    const r = http.post('/api/v1/stock-ins').set(token);
    if (key) r.set(K, key);
    return r.send({ outletId, items: [{ ingredientId, qty, unitCost: 10 }] });
  };

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http; messages = t.messages;
    owner = await t.registerTenant('idem-a');
    other = await t.registerTenant('idem-b');
    outletId = (await http.get('/api/v1/outlets').set(O())).body.data[0].id;
    ingredientId = (await http.post('/api/v1/ingredients').set(O()).send({ name: 'Gula', unit: 'gram' }).expect(201)).body.id;
    managerId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Mgr Idem', email: `mgr-idem-${run}@example.com`, password: 'rahasia-manajer', pin: '654321', roles: [{ outletId, role: 'MANAGER' }],
    }).expect(201)).body.id;
    const cashierId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Kasir Idem', email: `kasir-idem-${run}@example.com`, pin: '123456', roles: [{ outletId, role: 'CASHIER' }],
    }).expect(201)).body.id;
    const deviceId = (await http.post('/api/v1/devices/register').set(O()).send({ outletId, name: 'Idem 1' }).expect(201)).body.id;
    deviceToken = (await http.post('/api/v1/auth/pin-login').send({ deviceId, userId: cashierId, pin: '123456' }).expect(200)).body.accessToken;
    // satu order untuk uji refund & struk
    (globalThis as { __order?: string }).__order = await placeOrder(deviceId, cashierId);
  });
  afterAll(() => app.close());

  const placeOrder = async (deviceId: string, cashierId: string) => {
    const orderId = uuid();
    const productId = (await http.post('/api/v1/products').set(O()).send({ name: 'Teh', price: 5000 }).expect(201)).body.id;
    const { body } = await http.post('/api/v1/sync/push').set(auth(deviceToken)).send({
      deviceId,
      events: [{
        id: uuid(), type: 'order.completed', occurredAt: now(),
        payload: {
          orderId, receiptNo: `ID-${orderId.slice(0, 8)}`, cashierId, occurredAt: now(),
          subtotal: 5000, discountTotal: 0, serviceTotal: 0, taxTotal: 0, taxInclusive: false, roundingTotal: 0, total: 5000,
          items: [{ id: uuid(), productId, name: 'Teh', unitPrice: 5000, qty: 1, discount: 0, lineTotal: 5000, modifiers: [] }],
          payments: [{ id: uuid(), method: 'CASH', amount: 5000, cashReceived: 5000, changeGiven: 0 }],
        },
      }],
    }).expect(200);
    expect(body.results[0].status).toBe('accepted');
    return orderId;
  };

  describe('store PostgreSQL memenuhi kontrak resmi @nestjs/idempotency', () => {
    afterEach(() => vi.useRealTimers());
    const cases = idempotencyStoreContract(() => app.get(PostgresIdempotencyStore), {
      concurrent: true,
      // Jam yang dibaca store = Date.now() proses, jadi bisa digeser tanpa menunggu.
      advanceTime: (ms) => vi.setSystemTime(Date.now() + ms),
    });
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    for (const c of cases) it(c.name, c.run, 20_000);
  });

  describe('stok masuk (kunci wajib)', () => {
    it('tanpa kunci ditolak 400; kunci tidak valid 400', async () => {
      const before = await stockQty();
      const r = await stockIn(undefined).expect(400);
      expect(r.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      expect((await stockIn('x'.repeat(300)).expect(400)).body.code).toBe('IDEMPOTENCY_KEY_INVALID');
      expect(await stockQty()).toBe(before);
    });

    it('kirim ulang dengan kunci sama: respons pertama diputar ulang, stok bertambah sekali', async () => {
      const before = await stockQty();
      const key = uuid();
      const a = await stockIn(key).expect(201);
      const b = await stockIn(key).expect(201);
      expect(b.body).toEqual(a.body);
      expect(b.headers['idempotent-replayed']).toBe('true');
      expect(a.headers['idempotent-replayed']).toBeUndefined();
      expect(await stockQty()).toBe(before + 100);
    });

    it('kunci sama dengan isi berbeda 422 dan tidak mengubah stok', async () => {
      const before = await stockQty();
      const key = uuid();
      await stockIn(key, 100).expect(201);
      const r = await stockIn(key, 999).expect(422);
      expect(r.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await stockQty()).toBe(before + 100);
    });

    it('request serentak dengan kunci sama: handler hanya berjalan sekali', async () => {
      const before = await stockQty();
      const key = uuid();
      const res = await Promise.all([stockIn(key), stockIn(key), stockIn(key), stockIn(key)]);
      const statuses = res.map((r) => r.status);
      expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
      for (const s of statuses) expect([201, 409]).toContain(s); // 409 = masih diproses (ada Retry-After)
      for (const r of res.filter((x) => x.status === 409)) {
        expect(r.headers['retry-after']).toBeTruthy();
        expect(r.body.code).toBe('IDEMPOTENCY_KEY_IN_USE');
      }
      expect(await stockQty()).toBe(before + 100);
      // Setelah selesai, pengulangan memutar respons yang sama.
      await stockIn(key).expect(201);
      expect(await stockQty()).toBe(before + 100);
    });

    it('kunci dibatasi per tenant+pengguna: tenant lain dengan kunci sama tidak membaca respons kita', async () => {
      const key = uuid();
      await stockIn(key).expect(201);
      // Tenant B memakai kunci yang sama untuk aksi yang sama: dijalankan sendiri (404: bahan bukan miliknya), bukan diputar ulang.
      const r = await stockIn(key, 100, auth(other.accessToken));
      expect(r.status).toBe(404);
      expect(r.headers['idempotent-replayed']).toBeUndefined();
    });
  });

  describe('refund (kunci wajib)', () => {
    const refund = (orderId: string, key?: string) => {
      const r = http.post(`/api/v1/orders/${orderId}/refund`).set(auth(deviceToken));
      if (key) r.set(K, key);
      return r.send({ approverId: managerId, pin: '654321', reason: 'Salah pesan' });
    };

    it('tanpa kunci 400; dengan kunci: ulangan mendapat respons sukses yang sama, bukan 409', async () => {
      const orderId = (globalThis as { __order?: string }).__order!;
      await refund(orderId).expect(400);
      const key = uuid();
      const a = await refund(orderId, key).expect(201);
      const b = await refund(orderId, key).expect(201);
      expect(b.body).toEqual(a.body);
      expect(b.headers['idempotent-replayed']).toBe('true');
      // Kunci baru untuk order yang sama = aksi baru: ditolak karena sudah di-refund.
      await refund(orderId, uuid()).expect(409);
    });
  });

  describe('kirim struk (kunci wajib)', () => {
    it('kirim ulang dengan kunci sama tidak mengirim pesan dobel', async () => {
      const orderId = (globalThis as { __order?: string }).__order!;
      const send = (key?: string) => {
        const r = http.post(`/api/v1/receipts/${orderId}/send`).set(auth(deviceToken));
        if (key) r.set(K, key);
        return r.send({ target: 'sekali@example.com' });
      };
      await send().expect(400);
      const key = uuid();
      await send(key).expect(202);
      const again = await send(key).expect(202);
      expect(again.headers['idempotent-replayed']).toBe('true');
      await vi.waitFor(() => expect(messages.receipts.filter((r) => r.target === 'sekali@example.com')).toHaveLength(1), { timeout: 8000 });
      await new Promise((r) => setTimeout(r, 300)); // beri kesempatan job kedua (yang seharusnya tidak ada) muncul
      expect(messages.receipts.filter((r) => r.target === 'sekali@example.com')).toHaveLength(1);
    });
  });

  describe('kunci opsional di endpoint tulis lain', () => {
    it('membuat produk dua kali dengan kunci sama menghasilkan satu produk; tanpa kunci tetap jalan', async () => {
      const key = uuid();
      const name = `Roti ${run}`;
      const a = await http.post('/api/v1/products').set(O()).set(K, key).send({ name, price: 12000 }).expect(201);
      const b = await http.post('/api/v1/products').set(O()).set(K, key).send({ name, price: 12000 }).expect(201);
      expect(b.body.id).toBe(a.body.id);
      const { body: list } = await http.get('/api/v1/products').query({ q: name }).set(O()).expect(200);
      expect((list.data as { name: string }[]).filter((p) => p.name === name)).toHaveLength(1);
      await http.post('/api/v1/products').set(O()).send({ name: `${name} 2`, price: 1 }).expect(201);
    });
  });
});
