import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { auth, createTestApp, run } from './helpers.js';

describe('Inventori', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let owner: { accessToken: string };
  let other: { accessToken: string };
  let outletId: string;
  let deviceId: string;
  let cashierId: string;
  let cashierToken: string;

  const O = () => auth(owner.accessToken);
  const uuid = () => randomUUID();
  const now = () => new Date().toISOString();

  const mkIngredient = async (name: string, extra: object = {}) =>
    (await http.post('/api/v1/ingredients').set(O()).send({ name, unit: 'gram', ...extra }).expect(201)).body as { id: string };
  const mkProduct = async (name: string, extra: object = {}) =>
    (await http.post('/api/v1/products').set(O()).send({ name, price: 10000, ...extra }).expect(201)).body as { id: string; variants: { id: string }[] };
  const stockOf = async (ingredientId: string) => {
    const { body } = await http.get('/api/v1/stocks').query({ outletId }).set(O()).expect(200);
    return body.data.find((r: { ingredientId: string }) => r.ingredientId === ingredientId) as { qty: number; isLow: boolean; isNegative: boolean };
  };
  const stockIn = (ingredientId: string, qty: number, unitCost = 100) =>
    http.post('/api/v1/stock-ins').set('Idempotency-Key', randomUUID()).set(O()).send({ outletId, items: [{ ingredientId, qty, unitCost }] });

  /** Event order tunai tanpa diskon/pajak: total = unitPrice x qty. */
  const saleEvent = (productId: string, qty: number, variantId?: string) => {
    const lineId = uuid();
    const total = 10000 * qty;
    return {
      lineId,
      event: {
        id: uuid(), type: 'order.completed', occurredAt: now(),
        payload: {
          orderId: uuid(), receiptNo: `INV-${uuid().slice(0, 8)}`, cashierId, occurredAt: now(),
          subtotal: total, discountTotal: 0, serviceTotal: 0, taxTotal: 0, taxInclusive: false, roundingTotal: 0, total,
          items: [{ id: lineId, productId, variantId, name: 'Item', unitPrice: 10000, qty, discount: 0, lineTotal: total, modifiers: [] }],
          payments: [{ id: uuid(), method: 'CASH', amount: total, cashReceived: total, changeGiven: 0 }],
        },
      },
    };
  };
  const push = (events: unknown[]) => http.post('/api/v1/sync/push').set(auth(cashierToken)).send({ deviceId, events });

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http;
    owner = await t.registerTenant('inv-a');
    other = await t.registerTenant('inv-b');
    outletId = (await http.get('/api/v1/outlets').set(O())).body.data[0].id;
    cashierId = (await http.post('/api/v1/staff').set(O()).send({
      name: 'Kasir Inv', email: `kasir-inv-${run}@example.com`, pin: '123456', roles: [{ outletId, role: 'CASHIER' }],
    }).expect(201)).body.id;
    deviceId = (await http.post('/api/v1/devices/register').set(O()).send({ outletId, name: 'Kasir Inv 1' }).expect(201)).body.id;
    cashierToken = (await http.post('/api/v1/auth/pin-login').send({ deviceId, userId: cashierId, pin: '123456' }).expect(200)).body.accessToken;
  });
  afterAll(() => app.close());

  describe('bahan baku & resep', () => {
    it('CRUD bahan; SKU unik; tenant lain tidak bisa melihat', async () => {
      const sku = `BHN-${run}`;
      const ing = await mkIngredient('Gula', { sku, minStock: 500 });
      expect(ing).toMatchObject({ unit: 'gram', minStock: 500 });
      await http.post('/api/v1/ingredients').set(O()).send({ name: 'Gula 2', unit: 'gram', sku }).expect(409);
      await http.patch(`/api/v1/ingredients/${ing.id}`).set(O()).send({ name: 'Gula Pasir' }).expect(200);
      await http.get(`/api/v1/ingredients/${ing.id}`).set(auth(other.accessToken)).expect(404);
      await http.post('/api/v1/ingredients').set(auth(cashierToken)).send({ name: 'X', unit: 'g' }).expect(403);
      await http.post('/api/v1/ingredients').set(O()).send({ name: 'X', unit: 'g', minStock: 1.2345 }).expect(400);
      await http.delete(`/api/v1/ingredients/${ing.id}`).set(O()).expect(200);
      await http.get(`/api/v1/ingredients/${ing.id}`).set(O()).expect(404);
    });

    it('resep: simpan, ganti, tolak duplikat / bahan asing / varian bukan milik produk', async () => {
      const a = await mkIngredient('Kopi Bubuk');
      const b = await mkIngredient('Susu');
      const p = await mkProduct('Latte', { variants: [{ name: 'Besar', price: 20000 }] });
      const other2 = await mkProduct('Lain', { variants: [{ name: 'V', price: 1000 }] });

      const { body: r } = await http.put(`/api/v1/products/${p.id}/recipe`).set(O())
        .send({ items: [{ ingredientId: a.id, qty: 18 }, { ingredientId: b.id, qty: 150.5 }] }).expect(200);
      expect(r.items.map((i: { qty: number }) => i.qty).sort((x: number, y: number) => x - y)).toEqual([18, 150.5]);

      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: a.id, qty: 1 }, { ingredientId: a.id, qty: 2 }] }).expect(400);
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: uuid(), qty: 1 }] }).expect(400);
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: a.id, variantId: other2.variants[0]!.id, qty: 1 }] }).expect(400);
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: a.id, qty: 0 }] }).expect(400);

      const { body: replaced } = await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: a.id, qty: 20 }] }).expect(200);
      expect(replaced.items).toHaveLength(1);
      const { body: cleared } = await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [] }).expect(200);
      expect(cleared.items).toHaveLength(0);
    });
  });

  describe('stok masuk & kartu stok', () => {
    it('stok masuk menambah saldo dan tercatat di kartu stok dengan harga beli', async () => {
      const ing = await mkIngredient('Tepung', { minStock: 1000 });
      expect((await stockOf(ing.id)).qty).toBe(0);

      const { body: si } = await stockIn(ing.id, 5000, 12).expect(201);
      expect(si.items[0]).toMatchObject({ qty: 5000, unitCost: 12, balanceAfter: 5000 });
      await stockIn(ing.id, 250.5, 14).expect(201);
      expect(await stockOf(ing.id)).toMatchObject({ qty: 5250.5, isLow: false, isNegative: false });

      const { body: mv } = await http.get('/api/v1/stock-movements').query({ outletId, ingredientId: ing.id }).set(O()).expect(200);
      expect(mv.data.map((m: { type: string; qty: number; balanceAfter: number; unitCost: number }) => [m.type, m.qty, m.balanceAfter, m.unitCost]))
        .toEqual([['PURCHASE', 250.5, 5250.5, 14], ['PURCHASE', 5000, 5000, 12]]); // terbaru dulu
      expect(mv.data[1].refId).toBe(si.id);
    });

    it('validasi: duplikat bahan, jumlah <= 0, bahan/outlet asing, kasir dilarang', async () => {
      const ing = await mkIngredient('Garam');
      await http.post('/api/v1/stock-ins').set('Idempotency-Key', randomUUID()).set(O()).send({ outletId, items: [{ ingredientId: ing.id, qty: 1, unitCost: 1 }, { ingredientId: ing.id, qty: 1, unitCost: 1 }] }).expect(400);
      await stockIn(ing.id, 0).expect(400);
      await stockIn(uuid(), 1).expect(400);
      await http.post('/api/v1/stock-ins').set('Idempotency-Key', randomUUID()).set(auth(other.accessToken)).send({ outletId, items: [{ ingredientId: ing.id, qty: 1, unitCost: 1 }] }).expect(404);
      await http.post('/api/v1/stock-ins').set('Idempotency-Key', randomUUID()).set(auth(cashierToken)).send({ outletId, items: [{ ingredientId: ing.id, qty: 1, unitCost: 1 }] }).expect(403);
      expect((await stockOf(ing.id)).qty).toBe(0); // tidak ada yang tercatat
    });

    it('stok masuk bersamaan tidak ada yang hilang', async () => {
      const ing = await mkIngredient('Beras');
      await Promise.all(Array.from({ length: 12 }, () => stockIn(ing.id, 10).expect(201)));
      expect((await stockOf(ing.id)).qty).toBe(120);
    });

    it('filter stok menipis dan minus', async () => {
      const low = await mkIngredient('Menipis', { minStock: 100 });
      await stockIn(low.id, 100).expect(201);
      const { body } = await http.get('/api/v1/stocks').query({ outletId, lowStock: 'true' }).set(O()).expect(200);
      expect(body.data.map((r: { ingredientId: string }) => r.ingredientId)).toContain(low.id);
      expect(body.data.every((r: { isLow: boolean }) => r.isLow)).toBe(true);
    });
  });

  describe('penjualan mengurangi stok', () => {
    it('order mengurangi bahan menurut resep; kirim ulang tidak menggandakan', async () => {
      const kopi = await mkIngredient('Kopi Jual');
      const cup = await mkIngredient('Gelas');
      const p = await mkProduct('Americano');
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: kopi.id, qty: 18 }, { ingredientId: cup.id, qty: 1 }] }).expect(200);
      await stockIn(kopi.id, 1000).expect(201);
      await stockIn(cup.id, 50).expect(201);

      const s = saleEvent(p.id, 3);
      const { body } = await push([s.event]).expect(200);
      expect(body.results[0].status).toBe('accepted');
      expect((await stockOf(kopi.id)).qty).toBe(1000 - 54);
      expect((await stockOf(cup.id)).qty).toBe(47);

      const again = await push([s.event]).expect(200);
      expect(again.body.results[0].status).toBe('already_processed');
      expect((await stockOf(kopi.id)).qty).toBe(946);

      const { body: mv } = await http.get('/api/v1/stock-movements').query({ outletId, ingredientId: kopi.id, type: 'SALE' }).set(O());
      expect(mv.data).toHaveLength(1);
      expect(mv.data[0]).toMatchObject({ qty: -54, balanceAfter: 946, refId: s.lineId });
    });

    it('resep khusus varian menggantikan resep produk; produk tanpa resep tidak menyentuh stok', async () => {
      const susu = await mkIngredient('Susu Jual');
      const p = await mkProduct('Es Susu', { variants: [{ name: 'Jumbo', price: 10000 }] });
      const variantId = p.variants[0]!.id;
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({
        items: [{ ingredientId: susu.id, qty: 100 }, { ingredientId: susu.id, variantId, qty: 250 }],
      }).expect(200);
      await stockIn(susu.id, 5000).expect(201);

      await push([saleEvent(p.id, 2, variantId).event]).expect(200);
      expect((await stockOf(susu.id)).qty).toBe(5000 - 500); // varian: 250 x 2
      await push([saleEvent(p.id, 1).event]).expect(200);
      expect((await stockOf(susu.id)).qty).toBe(4500 - 100); // tanpa varian: resep produk

      const plain = await mkProduct('Air Putih');
      const r = await push([saleEvent(plain.id, 5).event]).expect(200);
      expect(r.body.results[0].status).toBe('accepted');
    });

    it('stok boleh minus dan ditandai', async () => {
      const ing = await mkIngredient('Minus');
      const p = await mkProduct('Roti');
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: ing.id, qty: 1 }] }).expect(200);
      await stockIn(ing.id, 2).expect(201);
      expect((await push([saleEvent(p.id, 5).event]).expect(200)).body.results[0].status).toBe('accepted');
      expect(await stockOf(ing.id)).toMatchObject({ qty: -3, isNegative: true });
      const { body } = await http.get('/api/v1/stocks').query({ outletId, negative: 'true' }).set(O());
      expect(body.data.map((r: { ingredientId: string }) => r.ingredientId)).toContain(ing.id);
    });

    it('order ditolak (total tidak cocok) tidak mengurangi stok', async () => {
      const ing = await mkIngredient('Atomik');
      const p = await mkProduct('Kue');
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: ing.id, qty: 1 }] }).expect(200);
      await stockIn(ing.id, 10).expect(201);
      const bad = saleEvent(p.id, 2);
      (bad.event.payload as { total: number }).total = 1;
      expect((await push([bad.event]).expect(200)).body.results[0].status).toBe('rejected');
      expect((await stockOf(ing.id)).qty).toBe(10);
    });
  });

  describe('stok opname', () => {
    it('finalisasi mencatat selisih terhadap saldo saat finalisasi, lalu terkunci', async () => {
      const a = await mkIngredient('Opname A');
      const b = await mkIngredient('Opname B');
      await stockIn(a.id, 100).expect(201);
      await stockIn(b.id, 40).expect(201);

      const { body: draft } = await http.post('/api/v1/stock-opnames').set(O())
        .send({ outletId, note: 'Akhir bulan', items: [{ ingredientId: a.id, countedQty: 90 }, { ingredientId: b.id, countedQty: 40 }] }).expect(201);
      expect(draft.status).toBe('DRAFT');
      expect(draft.items.find((i: { ingredientId: string }) => i.ingredientId === a.id)).toMatchObject({ systemQty: 100, diffQty: -10 });

      // Stok berubah setelah draft dibuat: selisih dihitung dari saldo saat finalisasi.
      await stockIn(a.id, 5).expect(201);
      const { body: done } = await http.post(`/api/v1/stock-opnames/${draft.id}/finalize`).set(O()).expect(201);
      expect(done.status).toBe('FINALIZED');
      const ia = done.items.find((i: { ingredientId: string }) => i.ingredientId === a.id);
      expect(ia).toMatchObject({ systemQty: 105, countedQty: 90, diffQty: -15 });
      expect((await stockOf(a.id)).qty).toBe(90);
      expect((await stockOf(b.id)).qty).toBe(40);

      const { body: mv } = await http.get('/api/v1/stock-movements').query({ outletId, type: 'OPNAME_ADJUST' }).set(O());
      const mine = mv.data.filter((m: { refId: string }) => m.refId === draft.id);
      expect(mine).toHaveLength(1); // selisih 0 tidak dicatat
      expect(mine[0]).toMatchObject({ ingredientId: a.id, qty: -15, balanceAfter: 90 });

      await http.post(`/api/v1/stock-opnames/${draft.id}/finalize`).set(O()).expect(409);
      await http.patch(`/api/v1/stock-opnames/${draft.id}`).set(O()).send({ note: 'x' }).expect(409);
      await http.delete(`/api/v1/stock-opnames/${draft.id}`).set(O()).expect(409);
    });

    it('draft bisa diubah dan dihapus; finalisasi bersamaan hanya sekali berlaku', async () => {
      const a = await mkIngredient('Opname C');
      await stockIn(a.id, 10).expect(201);
      const { body: d } = await http.post('/api/v1/stock-opnames').set(O()).send({ outletId, items: [{ ingredientId: a.id, countedQty: 1 }] }).expect(201);
      const { body: edited } = await http.patch(`/api/v1/stock-opnames/${d.id}`).set(O()).send({ items: [{ ingredientId: a.id, countedQty: 7 }] }).expect(200);
      expect(edited.items).toHaveLength(1);
      expect(edited.items[0].countedQty).toBe(7);

      const res = await Promise.all([1, 2, 3].map(() => http.post(`/api/v1/stock-opnames/${d.id}/finalize`).set(O())));
      expect(res.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409, 409]);
      expect((await stockOf(a.id)).qty).toBe(7);

      const { body: d2 } = await http.post('/api/v1/stock-opnames').set(O()).send({ outletId, items: [] }).expect(201);
      await http.post(`/api/v1/stock-opnames/${d2.id}/finalize`).set(O()).expect(400); // kosong
      await http.delete(`/api/v1/stock-opnames/${d2.id}`).set(O()).expect(200);
      await http.get(`/api/v1/stock-opnames/${d2.id}`).set(O()).expect(404);
    });

    it('tenant lain tidak bisa melihat atau memfinalisasi', async () => {
      const a = await mkIngredient('Opname D');
      const { body: d } = await http.post('/api/v1/stock-opnames').set(O()).send({ outletId, items: [{ ingredientId: a.id, countedQty: 3 }] }).expect(201);
      await http.get(`/api/v1/stock-opnames/${d.id}`).set(auth(other.accessToken)).expect(404);
      await http.post(`/api/v1/stock-opnames/${d.id}/finalize`).set(auth(other.accessToken)).expect(404);
    });
  });

  describe('status produk & tandai habis', () => {
    const statusOf = async (productId: string) =>
      ((await http.get('/api/v1/stocks/product-status').query({ outletId }).set(auth(cashierToken)).expect(200)).body.data as
        { productId: string; variantId: string | null; status: string }[]).filter((r) => r.productId === productId);

    it('OUT bila tidak cukup 1 porsi, LOW di batas minimum; bahan tanpa catatan stok diabaikan', async () => {
      const ing = await mkIngredient('Sirup', { minStock: 50 });
      const p = await mkProduct('Es Sirup');
      await http.put(`/api/v1/products/${p.id}/recipe`).set(O()).send({ items: [{ ingredientId: ing.id, qty: 30 }] }).expect(200);
      expect(await statusOf(p.id)).toEqual([]);

      await stockIn(ing.id, 100).expect(201);
      expect(await statusOf(p.id)).toEqual([]);
      await push([saleEvent(p.id, 2).event]).expect(200); // sisa 40
      expect(await statusOf(p.id)).toEqual([{ productId: p.id, variantId: null, status: 'LOW' }]);
      await push([saleEvent(p.id, 1).event]).expect(200); // sisa 10
      expect(await statusOf(p.id)).toEqual([{ productId: p.id, variantId: null, status: 'OUT' }]);
      await http.get('/api/v1/stocks/product-status').query({ outletId }).set(auth(other.accessToken)).expect(404);
    });

    it('kasir menandai habis lalu mengaktifkan lagi; harga outlet tetap, perubahan ikut di pull', async () => {
      const p = await mkProduct('Donat');
      await http.put(`/api/v1/products/${p.id}/outlet-prices`).set(O()).send({ prices: [{ outletId, price: 12000 }] }).expect(200);
      const cursor = (await http.get('/api/v1/sync/bootstrap').query({ outletId }).set(auth(cashierToken)).expect(200)).body.cursor;
      const set = (isAvailable: boolean) =>
        http.put(`/api/v1/products/${p.id}/availability`).set(auth(cashierToken)).send({ outletId, isAvailable });

      expect((await set(false).expect(200)).body).toMatchObject({ isAvailable: false, price: 12000 });
      expect((await set(true).expect(200)).body).toMatchObject({ isAvailable: true, price: 12000 });
      await http.put(`/api/v1/products/${p.id}/availability`).set(auth(other.accessToken)).send({ outletId, isAvailable: false }).expect(404);
      await http.put(`/api/v1/products/${p.id}/availability`).set(auth(cashierToken)).send({ outletId: uuid(), isAvailable: false }).expect(403);

      // Owner mengosongkan daftar di web: perangkat harus menerima penghapusannya.
      await http.put(`/api/v1/products/${p.id}/outlet-prices`).set(O()).send({ prices: [] }).expect(200);
      const { body } = await http.get('/api/v1/sync/pull').query({ outletId, cursor }).set(auth(cashierToken)).expect(200);
      expect(body.changes.some((c: { entity: string; op: string }) => c.entity === 'outletPrice' && c.op === 'delete')).toBe(true);
    });
  });
});
