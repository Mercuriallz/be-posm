import type { INestApplication } from '@nestjs/common';
import { auth, createTestApp, run } from './helpers.js';

describe('Katalog', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let a: { accessToken: string; email: string };
  let b: { accessToken: string };
  let outletId: string;

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http;
    a = await t.registerTenant('cat-a');
    b = await t.registerTenant('cat-b');
    const { body } = await http.get('/api/v1/outlets').set(auth(a.accessToken));
    outletId = body.data[0].id;
  });
  afterAll(() => app.close());

  const sku = (s: string) => `${s}-${run}`;

  it('kategori: buat, ubah, hapus melepas produk dari kategori', async () => {
    const { body: cat } = await http.post('/api/v1/categories').set(auth(a.accessToken)).send({ name: 'Minuman' }).expect(201);
    const { body: p } = await http.post('/api/v1/products').set(auth(a.accessToken))
      .send({ name: 'Es Teh', price: 5000, categoryId: cat.id }).expect(201);
    expect(p.categoryId).toBe(cat.id);
    await http.patch(`/api/v1/categories/${cat.id}`).set(auth(a.accessToken)).send({ name: 'Minuman Dingin' }).expect(200);
    await http.delete(`/api/v1/categories/${cat.id}`).set(auth(a.accessToken)).expect(200);
    const { body: after } = await http.get(`/api/v1/products/${p.id}`).set(auth(a.accessToken)).expect(200);
    expect(after.categoryId).toBeNull();
    await http.get(`/api/v1/categories/${cat.id}`).set(auth(a.accessToken)).expect(404);
  });

  it('produk dengan varian dan modifier; uang berupa angka bulat', async () => {
    const { body: group } = await http.post('/api/v1/modifier-groups').set(auth(a.accessToken)).send({
      name: 'Level Pedas', required: true,
      options: [{ name: 'Sedang' }, { name: 'Pedas', priceDelta: 1000 }],
    }).expect(201);
    expect(group.minSelect).toBe(1); // required ⇒ min 1
    expect(group.options).toHaveLength(2);

    const { body: p } = await http.post('/api/v1/products').set(auth(a.accessToken)).send({
      name: 'Mie Ayam', price: 15000, cost: 7000, sku: sku('MIE'),
      variants: [{ name: 'Kecil', price: 12000 }, { name: 'Besar', price: 20000 }],
      modifierGroupIds: [group.id],
    }).expect(201);
    expect(typeof p.price).toBe('number');
    expect(p.variants.map((v: any) => v.name)).toEqual(['Kecil', 'Besar']);
    expect(p.modifierGroups[0].group.options[1].priceDelta).toBe(1000);

    const bad = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: 'X', price: 10.5 });
    expect(bad.status).toBe(400);
    const neg = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: 'X', price: -1 });
    expect(neg.status).toBe(400);
  });

  it('grup modifier: min tidak boleh melebihi max', async () => {
    const res = await http.post('/api/v1/modifier-groups').set(auth(a.accessToken)).send({ name: 'Topping', minSelect: 3, maxSelect: 2 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('MODIFIER_SELECTION_INVALID');
  });

  it('SKU unik per tenant, boleh dipakai ulang setelah dihapus dan oleh tenant lain', async () => {
    const body = { name: 'Kopi', price: 18000, sku: sku('KOPI'), barcode: sku('8999') };
    const { body: p1 } = await http.post('/api/v1/products').set(auth(a.accessToken)).send(body).expect(201);
    const dup = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ ...body, barcode: undefined });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('SKU_TAKEN');
    const dupBar = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: 'Kopi 2', price: 1, barcode: body.barcode });
    expect(dupBar.body.code).toBe('BARCODE_TAKEN');

    await http.post('/api/v1/products').set(auth(b.accessToken)).send(body).expect(201); // tenant lain: boleh
    await http.delete(`/api/v1/products/${p1.id}`).set(auth(a.accessToken)).expect(200);
    await http.post('/api/v1/products').set(auth(a.accessToken)).send(body).expect(201); // setelah soft delete: boleh
  });

  it('daftar produk: cari nama/SKU, filter, paginasi cursor', async () => {
    for (const n of ['Pg1', 'Pg2', 'Pg3']) {
      await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: `${n}-${run}`, price: 1000 }).expect(201);
    }
    const p1 = await http.get('/api/v1/products').query({ q: `Pg`, limit: 2 }).set(auth(a.accessToken)).expect(200);
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await http.get('/api/v1/products').query({ q: `Pg`, limit: 2, cursor: p1.body.nextCursor }).set(auth(a.accessToken)).expect(200);
    expect(p2.body.data.length).toBeGreaterThanOrEqual(1);
    const bySku = await http.get('/api/v1/products').query({ q: sku('MIE') }).set(auth(a.accessToken)).expect(200);
    expect(bySku.body.data).toHaveLength(1);
  });

  it('harga & ketersediaan per outlet (replace); varian harus milik produk', async () => {
    const { body: p } = await http.post('/api/v1/products').set(auth(a.accessToken))
      .send({ name: 'Roti', price: 10000, variants: [{ name: 'Coklat', price: 12000 }] }).expect(201);
    const res = await http.put(`/api/v1/products/${p.id}/outlet-prices`).set(auth(a.accessToken)).send({
      prices: [{ outletId, price: 11000 }, { outletId, variantId: p.variants[0].id, price: 13000, isAvailable: false }],
    }).expect(200);
    expect(res.body.outletPrices).toHaveLength(2);
    const replaced = await http.put(`/api/v1/products/${p.id}/outlet-prices`).set(auth(a.accessToken))
      .send({ prices: [{ outletId, isAvailable: false }] }).expect(200);
    expect(replaced.body.outletPrices).toEqual([expect.objectContaining({ price: null, isAvailable: false })]);

    const other = await http.put(`/api/v1/products/${p.id}/outlet-prices`).set(auth(a.accessToken))
      .send({ prices: [{ outletId, variantId: '019b0000-0000-7000-8000-000000000000', price: 1 }] });
    expect(other.body.code).toBe('OUTLET_PRICE_INVALID');
  });

  it('manajer boleh melihat katalog tapi tidak boleh mengubah', async () => {
    const mgr = `mgr-cat-${run}@example.com`;
    await http.post('/api/v1/staff').set(auth(a.accessToken))
      .send({ name: 'Mgr', email: mgr, password: 'password-manajer', roles: [{ outletId, role: 'MANAGER' }] }).expect(201);
    const { body: m } = await http.post('/api/v1/auth/login').send({ identifier: mgr, password: 'password-manajer' }).expect(200);
    await http.get('/api/v1/products').set(auth(m.accessToken)).expect(200);
    await http.post('/api/v1/products').set(auth(m.accessToken)).send({ name: 'Nakal', price: 1 }).expect(403);
    await http.post('/api/v1/categories').set(auth(m.accessToken)).send({ name: 'Nakal' }).expect(403);
  });

  it('isolasi tenant: tenant B tidak melihat/mengubah katalog tenant A', async () => {
    const { body: p } = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: 'Rahasia', price: 1 }).expect(201);
    const { body: g } = await http.post('/api/v1/modifier-groups').set(auth(a.accessToken)).send({ name: 'GrupA' }).expect(201);
    const { body: cat } = await http.post('/api/v1/categories').set(auth(a.accessToken)).send({ name: 'KatA' }).expect(201);

    await http.get(`/api/v1/products/${p.id}`).set(auth(b.accessToken)).expect(404);
    await http.patch(`/api/v1/products/${p.id}`).set(auth(b.accessToken)).send({ name: 'diretas' }).expect(404);
    await http.delete(`/api/v1/products/${p.id}`).set(auth(b.accessToken)).expect(404);
    await http.get(`/api/v1/modifier-groups/${g.id}`).set(auth(b.accessToken)).expect(404);
    await http.get(`/api/v1/categories/${cat.id}`).set(auth(b.accessToken)).expect(404);

    const list = await http.get('/api/v1/products').query({ limit: 100 }).set(auth(b.accessToken)).expect(200);
    expect(list.body.data.map((x: any) => x.id)).not.toContain(p.id);

    // tidak bisa menautkan kategori / grup milik tenant lain
    const c1 = await http.post('/api/v1/products').set(auth(b.accessToken)).send({ name: 'Y', price: 1, categoryId: cat.id });
    expect(c1.body.code).toBe('CATEGORY_INVALID');
    const c2 = await http.post('/api/v1/products').set(auth(b.accessToken)).send({ name: 'Y', price: 1, modifierGroupIds: [g.id] });
    expect(c2.body.code).toBe('MODIFIER_GROUP_INVALID');
  });
});
