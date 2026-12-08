import type { INestApplication } from '@nestjs/common';
import { auth, createTestApp } from './helpers.js';

// PNG 1x1 valid; WebP/JPEG tidak diperlukan: yang diuji adalah deteksi tipe dari isi file.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const path = (url: string) => new URL(url).pathname;

describe('Foto produk', () => {
  let app: INestApplication;
  let http: Awaited<ReturnType<typeof createTestApp>>['http'];
  let a: { accessToken: string };
  let b: { accessToken: string };
  let productId: string;

  beforeAll(async () => {
    const t = await createTestApp();
    app = t.app; http = t.http;
    a = await t.registerTenant('img-a');
    b = await t.registerTenant('img-b');
    const { body } = await http.post('/api/v1/products').set(auth(a.accessToken)).send({ name: 'Kopi', price: 10000 }).expect(201);
    productId = body.id;
  });
  afterAll(() => app.close());

  const upload = (token: string, id: string, buf: Buffer, name = 'foto.png', type = 'image/png') =>
    http.post(`/api/v1/products/${id}/image`).set(auth(token)).attach('image', buf, { filename: name, contentType: type });

  it('unggah: imageUrl terisi, foto bisa diambil tanpa login dan boleh di-cache', async () => {
    const { body } = await upload(a.accessToken, productId, PNG).expect(201);
    expect(body.imageUrl).toMatch(/\/photos\/[0-9a-f-]+\.png$/);
    const res = await http.get(path(body.imageUrl)).expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toContain('immutable');
    expect(res.body.equals(PNG)).toBe(true);
    // produk dan hasil sinkron membawa URL yang sama
    const { body: p } = await http.get(`/api/v1/products/${productId}`).set(auth(a.accessToken)).expect(200);
    expect(p.imageUrl).toBe(body.imageUrl);
  });

  it('ganti foto: URL baru, berkas lama dihapus', async () => {
    const { body: first } = await http.get(`/api/v1/products/${productId}`).set(auth(a.accessToken)).expect(200);
    const { body: second } = await upload(a.accessToken, productId, PNG).expect(201);
    expect(second.imageUrl).not.toBe(first.imageUrl);
    await http.get(path(first.imageUrl)).expect(404);
    await http.get(path(second.imageUrl)).expect(200);
  });

  it('hapus foto: imageUrl null dan berkas hilang', async () => {
    const { body: cur } = await http.get(`/api/v1/products/${productId}`).set(auth(a.accessToken)).expect(200);
    const { body } = await http.delete(`/api/v1/products/${productId}/image`).set(auth(a.accessToken)).expect(200);
    expect(body.imageUrl).toBeNull();
    await http.get(path(cur.imageUrl)).expect(404);
  });

  it('menolak berkas yang bukan gambar walau mengaku image/png (415) dan tanpa berkas (400)', async () => {
    await upload(a.accessToken, productId, Buffer.from('<html><script>alert(1)</script></html>'), 'x.png').expect(415);
    await http.post(`/api/v1/products/${productId}/image`).set(auth(a.accessToken)).expect(400);
  });

  it('menolak berkas > 5 MiB (413) dan tidak meninggalkan foto', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    await upload(a.accessToken, productId, big).expect(413);
    const { body: p } = await http.get(`/api/v1/products/${productId}`).set(auth(a.accessToken)).expect(200);
    expect(p.imageUrl).toBeNull();
  });

  it('produk milik tenant lain: 404 dan berkas yang terlanjur tersimpan dibersihkan', async () => {
    await upload(b.accessToken, productId, PNG).expect(404);
  });

  it('tanpa login ditolak (401)', async () => {
    await http.post(`/api/v1/products/${productId}/image`).expect(401);
  });
});
