import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PaymentProvider, SandboxPaymentProvider } from '../src/modules/payments/payment.provider.js';
import { auth, createTestApp, run } from './helpers.js';

describe('Pembayaran & struk (Tahap 5)', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let messages: Awaited<ReturnType<typeof createTestApp>>['messages'];
  let owner: { accessToken: string };
  let other: { accessToken: string };
  let outletId: string;
  let deviceId: string;
  let cashierId: string;
  let managerId: string;
  let cashierToken: string;
  let productId: string;
  let ingredientId: string;
  let shiftId: string;

  const O = () => auth(owner.accessToken);
  const C = () => auth(cashierToken);
  const uuid = () => randomUUID();
  const now = () => new Date().toISOString();
  const sandbox = () => app.get(PaymentProvider) as SandboxPaymentProvider;

  const stock = async () => {
    const { body } = await http.get('/api/v1/stocks').query({ outletId }).set(O()).expect(200);
    return body.data.find((r: { ingredientId: string }) => r.ingredientId === ingredientId).qty as number;
  };
  const push = (events: unknown[]) => http.post('/api/v1/sync/push').set(C()).send({ deviceId, events });

  /** Order 2 x Rp10.000 = Rp20.000 (resep: 10 gram per porsi). */
  const orderEvent = (payments?: unknown[], name = 'Kopi Susu', total = 20000) => {
    const orderId = uuid();
    const lineId = uuid();
    return {
      orderId, lineId,
      event: {
        id: uuid(), type: 'order.completed', occurredAt: now(),
        payload: {
          orderId, receiptNo: `P5-${orderId.slice(0, 8)}`, shiftId, cashierId, occurredAt: now(),
          subtotal: total, discountTotal: 0, serviceTotal: 0, taxTotal: 0, taxInclusive: false, roundingTotal: 0, total,
          items: [{ id: lineId, productId, name, unitPrice: total / 2, qty: 2, discount: 0, lineTotal: total, modifiers: [] }],
          payments: payments ?? [{ id: uuid(), method: 'CASH', amount: total, cashReceived: total, changeGiven: 0 }],
        },
      },
    };
  };
  const place = async (o = orderEvent()) => {
    const { body } = await push([o.event]).expect(200);
    expect(body.results[0].status).toBe('accepted');
    return o.orderId;
  };
  const refund = (orderId: string, over: object = {}, token = C()) =>
    http.post(`/api/v1/orders/${orderId}/refund`).set('Idempotency-Key', randomUUID()).set(token).send({ approverId: managerId, pin: '654321', reason: 'Salah pesan', shiftId, ...over });
  const refEvent = (orderId: string, over: object = {}) => ({
    id: uuid(), type: 'order.refunded', occurredAt: now(),
    payload: { refundId: uuid(), orderId, shiftId, approvedById: managerId, reason: 'Pelanggan batal', occurredAt: now(), ...over },
  });
  const waitFor = async <T>(fn: () => T | undefined, ms = 8000): Promise<T> => {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) throw new Error('waitFor: kehabisan waktu');
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http; messages = t.messages;
    owner = await t.registerTenant('pay-a');
    other = await t.registerTenant('pay-b');
    outletId = (await http.get('/api/v1/outlets').set(O())).body.data[0].id;
    cashierId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Kasir Pay', email: `kasir-pay-${run}@example.com`, pin: '123456', roles: [{ outletId, role: 'CASHIER' }],
    }).expect(201)).body.id;
    managerId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Manajer Pay', email: `mgr-pay-${run}@example.com`, password: 'rahasia-manajer', pin: '654321', roles: [{ outletId, role: 'MANAGER' }],
    }).expect(201)).body.id;
    deviceId = (await http.post('/api/v1/devices/register').set(O()).send({ outletId, name: 'Kasir Pay 1' }).expect(201)).body.id;
    cashierToken = (await http.post('/api/v1/auth/pin-login').send({ deviceId, userId: cashierId, pin: '123456' }).expect(200)).body.accessToken;

    productId = (await http.post('/api/v1/products').set(O()).send({ name: 'Kopi Susu', price: 10000 }).expect(201)).body.id;
    ingredientId = (await http.post('/api/v1/ingredients').set(O()).send({ name: 'Biji Kopi', unit: 'gram' }).expect(201)).body.id;
    await http.put(`/api/v1/products/${productId}/recipe`).set(O()).send({ items: [{ ingredientId, qty: 10 }] }).expect(200);
    await http.post('/api/v1/stock-ins').set('Idempotency-Key', randomUUID()).set(O()).send({ outletId, items: [{ ingredientId, qty: 1000, unitCost: 50 }] }).expect(201);

    shiftId = uuid();
    await push([{ id: uuid(), type: 'shift.opened', occurredAt: now(), payload: { shiftId, openedById: cashierId, openedAt: now(), openingCash: 100000 } }]).expect(200);
  });
  afterAll(() => app.close());

  describe('refund dengan PIN manajer', () => {
    it('refund penuh: status, stok kembali, kas shift berkurang, tercatat di detail order', async () => {
      const before = await stock();
      const orderId = await place();
      expect(await stock()).toBe(before - 20);

      const { body: r } = await refund(orderId).expect(201);
      expect(r).toMatchObject({ orderId, amount: 20000, cashAmount: 20000, approvedById: managerId, requestedById: cashierId, reason: 'Salah pesan' });
      expect(await stock()).toBe(before);

      const { body: o } = await http.get(`/api/v1/orders/${orderId}`).set(O()).expect(200);
      expect(o.status).toBe('REFUNDED');
      expect(o.refund).toMatchObject({ id: r.id, amount: 20000 });

      const { body: mv } = await http.get('/api/v1/stock-movements').query({ outletId, ingredientId }).set(O()).expect(200);
      const types = (mv.data as { type: string; refId: string }[]).filter((m) => m.type === 'REFUND');
      expect(types.length).toBeGreaterThanOrEqual(1);
    });

    it('ringkasan shift: order yang di-refund tetap masuk bruto, pengembalian mengurangi kas yang seharusnya', async () => {
      const { body: s0 } = await http.get(`/api/v1/shifts/${shiftId}/summary`).set(O()).expect(200);
      const orderId = await place();
      const { body: s1 } = await http.get(`/api/v1/shifts/${shiftId}/summary`).set(O()).expect(200);
      expect(s1.cash.expected).toBe(s0.cash.expected + 20000);
      await refund(orderId).expect(201);
      const { body: s2 } = await http.get(`/api/v1/shifts/${shiftId}/summary`).set(O()).expect(200);
      expect(s2.cash.expected).toBe(s0.cash.expected); // +20.000 masuk, -20.000 keluar
      expect(s2.cash.refunds).toBe(s0.cash.refunds + 20000);
      expect(s2.totalSales).toBe(s1.totalSales);
      expect(s2.refundTotal).toBe(s0.refundTotal + 20000);
      expect(s2.netSales).toBe(s2.totalSales - s2.refundTotal);
    });

    it('PIN salah, penyetuju kasir, atau penyetuju tak dikenal ditolak dan tidak mengubah apa pun', async () => {
      const orderId = await place();
      const before = await stock();
      const wrong = await refund(orderId, { pin: '000000' }).expect(403);
      const cashierApprover = await refund(orderId, { approverId: cashierId, pin: '123456' }).expect(403);
      const ghost = await refund(orderId, { approverId: uuid() }).expect(403);
      for (const r of [wrong, cashierApprover, ghost]) expect(r.body.code).toBe('APPROVAL_INVALID');
      // Pesan sama untuk PIN salah dan akun tak ada: tidak membocorkan id yang valid.
      expect(wrong.body.message).toBe(ghost.body.message);
      expect((await http.get(`/api/v1/orders/${orderId}`).set(O())).body.status).toBe('COMPLETED');
      expect(await stock()).toBe(before);
      await refund(orderId, { reason: '' }).expect(400);
      await refund(orderId, { pin: 'abcd' }).expect(400);
    });

    it('owner tanpa PIN belum bisa menjadi penyetuju (hanya manajer); owner tetap boleh meminta refund', async () => {
      const me = (await http.get('/api/v1/auth/me').set(O())).body.user.id as string;
      const orderId = await place();
      const r = await refund(orderId, { approverId: me, pin: '111111' }, O()).expect(403);
      expect(r.body.code).toBe('APPROVAL_INVALID');
      await refund(orderId, {}, O()).expect(201); // owner meminta, manajer menyetujui dengan PIN-nya
    });

    it('refund kedua ditolak; refund serentak hanya berlaku sekali dan stok kembali sekali', async () => {
      const before = await stock();
      const orderId = await place();
      const results = await Promise.all([refund(orderId), refund(orderId), refund(orderId)]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409, 409]);
      expect(results.find((r) => r.status === 409)!.body.code).toBe('ORDER_NOT_REFUNDABLE');
      expect(await stock()).toBe(before);
      await refund(orderId).expect(409);
    });

    it('tenant lain tidak bisa me-refund (penyetuju tenant A tak dikenal di tenant B); order tak ada 404', async () => {
      const orderId = await place();
      await refund(orderId, {}, auth(other.accessToken)).expect(403);
      expect((await http.get(`/api/v1/orders/${orderId}`).set(O())).body.status).toBe('COMPLETED');
      await refund(uuid()).expect(404);
    });

    it('event sinkron order.refunded: diterima sekali, kirim ulang aman, stok kembali sekali', async () => {
      const before = await stock();
      const orderId = await place();
      const ev = refEvent(orderId);
      expect((await push([ev]).expect(200)).body.results[0].status).toBe('accepted');
      expect((await push([ev]).expect(200)).body.results[0].status).toBe('already_processed');
      expect(await stock()).toBe(before);
      expect((await http.get(`/api/v1/orders/${orderId}`).set(O())).body.status).toBe('REFUNDED');
    });

    it('order.refunded ditolak (karantina) bila penyetuju kasir, order tak ada, atau sudah di-refund', async () => {
      const orderId = await place();
      const [bad1, bad2] = (await push([refEvent(orderId, { approvedById: cashierId }), refEvent(uuid())]).expect(200)).body.results;
      expect(bad1).toMatchObject({ status: 'rejected', reason: 'APPROVER_INVALID' });
      expect(bad2).toMatchObject({ status: 'rejected', reason: 'ORDER_NOT_FOUND' });
      await push([refEvent(orderId)]).expect(200);
      const again = (await push([refEvent(orderId)]).expect(200)).body.results[0];
      expect(again).toMatchObject({ status: 'rejected', reason: 'ORDER_NOT_REFUNDABLE' });
    });

    it('refund tidak mengembalikan stok bila resep berubah setelah penjualan (membalik yang benar-benar terpotong)', async () => {
      const before = await stock();
      const orderId = await place();
      await http.put(`/api/v1/products/${productId}/recipe`).set(O()).send({ items: [{ ingredientId, qty: 99 }] }).expect(200);
      await refund(orderId).expect(201);
      await http.put(`/api/v1/products/${productId}/recipe`).set(O()).send({ items: [{ ingredientId, qty: 10 }] }).expect(200);
      expect(await stock()).toBe(before);
    });
  });

  describe('QRIS', () => {
    const create = (over: object = {}, token = C()) =>
      http.post('/api/v1/payments/qris').set(token).send({ id: uuid(), outletId, amount: 20000, ...over });
    const webhook = (providerRef: string, status: string, amount: number, signature?: string) =>
      http.post('/api/v1/webhooks/payment-gateway').send({ providerRef, status, amount, signature: signature ?? sandbox().sign(providerRef, status, amount) });
    const refOf = (qrString: string) => qrString.split('|')[1]!;

    it('buat tagihan, idempoten menurut id, id sama dengan nominal beda ditolak', async () => {
      const id = uuid();
      const { body: a } = await create({ id }).expect(201);
      expect(a).toMatchObject({ id, status: 'PENDING', amount: 20000 });
      expect(a.qrString).toContain('SANDBOX-QRIS');
      const { body: b } = await create({ id }).expect(201);
      expect(b.qrString).toBe(a.qrString);
      await create({ id, amount: 30000 }).expect(409);
      await create({ amount: 0 }).expect(400);
      await create({ outletId: uuid() }).expect(403);
      // Balapan: permintaan serentak dengan id sama menghasilkan satu tagihan.
      const id2 = uuid();
      const both = await Promise.all([create({ id: id2 }), create({ id: id2 })]);
      expect(both.map((r) => r.status)).toEqual([201, 201]);
      expect(both[0]!.body.qrString).toBe(both[1]!.body.qrString);
    });

    it('status: PENDING sampai webhook bertanda tangan sah; webhook palsu/berulang/beda nominal aman', async () => {
      const { body: q } = await create().expect(201);
      const ref = refOf(q.qrString);
      expect((await http.get(`/api/v1/payments/${q.id}/status`).set(C()).expect(200)).body.status).toBe('PENDING');

      await webhook(ref, 'PAID', 20000, 'deadbeef').expect(401);
      await http.post('/api/v1/webhooks/payment-gateway').send({ providerRef: ref, status: 'PAID', amount: 20000 }).expect(401);
      expect((await http.get(`/api/v1/payments/${q.id}/status`).set(C())).body.status).toBe('PENDING');

      // Tanda tangan sah tapi nominal tidak sama dengan tagihan: diabaikan, tidak melunasi.
      expect((await webhook(ref, 'PAID', 1000).expect(200)).body.ignored).toBe(true);
      expect((await http.get(`/api/v1/payments/${q.id}/status`).set(C())).body.status).toBe('PENDING');

      expect((await webhook(ref, 'PAID', 20000).expect(200)).body).toEqual({ ok: true, ignored: false });
      await webhook(ref, 'PAID', 20000).expect(200);
      const { body: s } = await http.get(`/api/v1/payments/${q.id}/status`).set(C()).expect(200);
      expect(s.status).toBe('PAID');
      expect(s.paidAt).toBeTruthy();
      // Kedaluwarsa dari gateway tidak boleh membatalkan yang sudah lunas.
      await webhook(ref, 'EXPIRED', 20000).expect(200);
      expect((await http.get(`/api/v1/payments/${q.id}/status`).set(C())).body.status).toBe('PAID');
      expect((await webhook('sbx_tak-dikenal', 'PAID', 1).expect(200)).body.ignored).toBe(true);
    });

    it('status tidak bisa dilihat tenant lain; sandbox-pay melunasi', async () => {
      const { body: q } = await create().expect(201);
      await http.get(`/api/v1/payments/${q.id}/status`).set(auth(other.accessToken)).expect(404);
      await http.post(`/api/v1/payments/${q.id}/sandbox-pay`).set(auth(other.accessToken)).expect(404);
      expect((await http.post(`/api/v1/payments/${q.id}/sandbox-pay`).set(C()).expect(200)).body.status).toBe('PAID');
    });

    it('order QRIS hanya diterima bila tagihan sudah lunas, nominal sama, dan belum dipakai', async () => {
      const qrisOrder = (qrisIntentId: string | undefined, amount = 20000) =>
        orderEvent([{ id: uuid(), method: 'QRIS', amount, ...(qrisIntentId && { qrisIntentId }) }]);
      const results = async (o: ReturnType<typeof orderEvent>) => (await push([o.event]).expect(200)).body.results[0];

      const { body: pending } = await create().expect(201);
      expect(await results(qrisOrder(pending.id))).toMatchObject({ status: 'rejected', reason: 'QRIS_NOT_CONFIRMED' });
      expect(await results(qrisOrder(undefined))).toMatchObject({ status: 'rejected', reason: 'QRIS_NOT_CONFIRMED' });
      expect(await results(qrisOrder(uuid()))).toMatchObject({ status: 'rejected', reason: 'QRIS_NOT_CONFIRMED' });

      await http.post(`/api/v1/payments/${pending.id}/sandbox-pay`).set(C()).expect(200);
      const ok = qrisOrder(pending.id);
      expect(await results(ok)).toMatchObject({ status: 'accepted' });
      // Tagihan yang sama tidak boleh melunasi order kedua.
      expect(await results(qrisOrder(pending.id))).toMatchObject({ status: 'rejected', reason: 'QRIS_ALREADY_USED' });

      // Nominal berbeda dari tagihan.
      const { body: small } = await create({ amount: 10000 }).expect(201);
      await http.post(`/api/v1/payments/${small.id}/sandbox-pay`).set(C()).expect(200);
      expect(await results(qrisOrder(small.id))).toMatchObject({ status: 'rejected', reason: 'QRIS_NOT_CONFIRMED' });

      const { body: detail } = await http.get(`/api/v1/orders/${ok.orderId}`).set(O()).expect(200);
      expect(detail.payments[0]).toMatchObject({ method: 'QRIS', qrisIntentId: pending.id });
    });

    it('EDC menyimpan nomor approval', async () => {
      const o = orderEvent([{ id: uuid(), method: 'CARD', amount: 20000, reference: 'APPR-884412' }]);
      const orderId = await place(o);
      const { body } = await http.get(`/api/v1/orders/${orderId}`).set(O()).expect(200);
      expect(body.payments[0].reference).toBe('APPR-884412');
    });
  });

  describe('struk digital', () => {
    const publicPath = (url: string) => new URL(url).pathname;

    it('kirim ke WhatsApp lewat antrean; tautan publik menampilkan struk', async () => {
      const orderId = await place(orderEvent(undefined, 'Kopi Susu'));
      const { body } = await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: '0812-3456-7890' }).expect(202);
      expect(body).toMatchObject({ queued: true, channel: 'WHATSAPP', target: '6281234567890' });

      const sent = await waitFor(() => messages.receipts.find((r) => r.url === body.url));
      expect(sent).toMatchObject({ channel: 'WHATSAPP', target: '6281234567890' });
      expect(sent.text).toContain('Rp20.000');

      const page = await http.get(publicPath(body.url)).expect(200);
      expect(page.headers['content-type']).toContain('text/html');
      expect(page.headers['content-security-policy']).toContain("default-src 'none'");
      expect(page.text).toContain('Kopi Susu');
      expect(page.text).toContain('Rp20.000');
      expect(page.text).toContain(sent.receiptNo);
    });

    it('kirim ke email; target tidak valid 400; tenant lain 404; order tak ada 404', async () => {
      const orderId = await place();
      const { body } = await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: 'Budi@Example.com' }).expect(202);
      expect(body).toMatchObject({ channel: 'EMAIL', target: 'budi@example.com' });
      await waitFor(() => messages.receipts.find((r) => r.target === 'budi@example.com'));
      await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: 'bukan-kontak' }).expect(400);
      await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(auth(other.accessToken)).send({ target: 'a@b.co' }).expect(404);
      await http.post(`/api/v1/receipts/${uuid()}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: 'a@b.co' }).expect(404);
      await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).send({ target: 'a@b.co' }).expect(401);
    });

    it('token dipalsukan atau dipotong menghasilkan 404 yang sama dengan order tak ada', async () => {
      const orderId = await place();
      const { body } = await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: 'x@example.com' }).expect(202);
      const good = publicPath(body.url);
      const mac = good.split('.')[1]!;
      const bad = [`/r/${orderId}.${'A'.repeat(32)}`, `/r/${orderId}`, `/r/${uuid()}.${mac}`, `/r/${orderId}.${mac}.x`, `/r/${orderId}.${mac.slice(0, -1)}`];
      const codes = await Promise.all(bad.map(async (p) => (await http.get(p)).status));
      expect(codes).toEqual(bad.map(() => 404));
      await http.get(good).expect(200);
    });

    it('teks dari database di-escape di halaman struk dan struk refund diberi tanda', async () => {
      const orderId = await place(orderEvent(undefined, '<script>alert(1)</script>'));
      const { body } = await http.post(`/api/v1/receipts/${orderId}/send`).set('Idempotency-Key', randomUUID()).set(C()).send({ target: 'esc@example.com' }).expect(202);
      const html = (await http.get(publicPath(body.url)).expect(200)).text;
      expect(html).not.toContain('<script>alert(1)</script>');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html).not.toContain('sudah di-refund');
      await refund(orderId).expect(201);
      expect((await http.get(publicPath(body.url)).expect(200)).text).toContain('sudah di-refund');
    });
  });
});
