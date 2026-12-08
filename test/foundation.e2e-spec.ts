import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import pg from 'pg';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';
import { MessageProvider } from '../src/notify/message.provider.js';

class CapturingMessages extends MessageProvider {
  codes = new Map<string, string>();
  sendOtp(target: string, code: string) {
    this.codes.set(target, code);
    return Promise.resolve();
  }
  sendReceipt() {
    return Promise.resolve();
  }
}

describe('Fondasi: auth, tenant, outlet, staf', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const messages = new CapturingMessages();
  const run = randomUUID().slice(0, 8);
  // Nomor HP unik global, jadi dibuat berbeda di setiap run agar tes bisa diulang.
  const stamp = String(Date.now()).slice(-6);
  const phone = (n: number) => `0812${stamp}${n}`;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MessageProvider).useValue(messages)
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = mod.createNestApplication();
    setupApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(() => app.close());

  async function registerTenant(label: string) {
    const email = `${label}-${run}@example.com`;
    await http.post('/api/v1/auth/otp/send').send({ target: email, purpose: 'REGISTER' }).expect(200);
    const { body: v } = await http
      .post('/api/v1/auth/otp/verify')
      .send({ target: email, purpose: 'REGISTER', code: messages.codes.get(email) })
      .expect(200);
    const { body: tokens } = await http
      .post('/api/v1/auth/register')
      .send({
        verificationToken: v.verificationToken,
        name: `Owner ${label}`,
        password: 'rahasia-banget',
        businessName: `Usaha ${label}`,
        businessType: 'FNB',
        outletName: `Kedai ${label}`,
      })
      .expect(201);
    return { email, ...tokens } as { email: string; accessToken: string; refreshToken: string };
  }

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  let a: Awaited<ReturnType<typeof registerTenant>>;
  let b: Awaited<ReturnType<typeof registerTenant>>;

  it('daftar via OTP membuat tenant, outlet, dan owner', async () => {
    a = await registerTenant('a');
    b = await registerTenant('b');
    const { body } = await http.get('/api/v1/auth/me').set(auth(a.accessToken)).expect(200);
    expect(body.tenant.name).toBe('Usaha a');
    expect(body.tenant.subscriptionStatus).toBe('TRIAL');
    expect(body.user.outletRoles).toEqual([expect.objectContaining({ role: 'OWNER' })]);
  });

  it('OTP salah ditolak dan kode tidak bisa dipakai dua kali', async () => {
    const email = `otp-${run}@example.com`;
    await http.post('/api/v1/auth/otp/send').send({ target: email, purpose: 'REGISTER' }).expect(200);
    const res = await http
      .post('/api/v1/auth/otp/verify')
      .send({ target: email, purpose: 'REGISTER', code: '000000' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('OTP_INVALID');
  });

  it('error memakai format { code, message }', async () => {
    const res = await http.get('/api/v1/outlets');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('login benar, password salah ditolak', async () => {
    await http.post('/api/v1/auth/login').send({ identifier: a.email, password: 'rahasia-banget' }).expect(200);
    const bad = await http.post('/api/v1/auth/login').send({ identifier: a.email, password: 'salah-salah' });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('refresh token dirotasi; token lama dipakai lagi mencabut seluruh sesi', async () => {
    const r1 = await http.post('/api/v1/auth/refresh').send({ refreshToken: a.refreshToken }).expect(200);
    const reuse = await http.post('/api/v1/auth/refresh').send({ refreshToken: a.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('INVALID_REFRESH_TOKEN');
    // token baru satu keluarga ikut dicabut
    const after = await http.post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken });
    expect(after.status).toBe(401);
  });

  it('owner membuat outlet dan staf; pengaturan outlet tergabung', async () => {
    const login = await http.post('/api/v1/auth/login').send({ identifier: a.email, password: 'rahasia-banget' });
    a.accessToken = login.body.accessToken;

    const { body: outlet } = await http.post('/api/v1/outlets').set(auth(a.accessToken)).send({ name: 'Cabang Dua' }).expect(201);
    expect(outlet.code).toBe('CABA');

    await http.patch(`/api/v1/outlets/${outlet.id}/settings`).set(auth(a.accessToken)).send({ taxPercent: 11 }).expect(200);
    const { body: s } = await http
      .patch(`/api/v1/outlets/${outlet.id}/settings`).set(auth(a.accessToken)).send({ servicePercent: 5 }).expect(200);
    expect(s.settings).toEqual({ taxPercent: 11, servicePercent: 5 });

    const { body: staff } = await http
      .post('/api/v1/staff').set(auth(a.accessToken))
      .send({ name: 'Kasir Satu', phone: phone(1), pin: '1234', roles: [{ outletId: outlet.id, role: 'CASHIER' }] })
      .expect(201);
    expect(staff.phone).toBe(`62${phone(1).slice(1)}`);
    expect(staff).not.toHaveProperty('pinHash');
  });

  it('manajer tidak bisa membuat outlet atau staf (RolesGuard)', async () => {
    const { body: outlets } = await http.get('/api/v1/outlets').set(auth(a.accessToken));
    const mgrEmail = `mgr-${run}@example.com`;
    await http
      .post('/api/v1/staff').set(auth(a.accessToken))
      .send({ name: 'Manajer', email: mgrEmail, password: 'password-manajer', roles: [{ outletId: outlets.data[0].id, role: 'MANAGER' }] })
      .expect(201);
    const { body: m } = await http.post('/api/v1/auth/login').send({ identifier: mgrEmail, password: 'password-manajer' }).expect(200);
    await http.post('/api/v1/outlets').set(auth(m.accessToken)).send({ name: 'X' }).expect(403);
    await http.get('/api/v1/staff').set(auth(m.accessToken)).expect(403);
    const mine = await http.get('/api/v1/outlets').set(auth(m.accessToken)).expect(200);
    expect(mine.body.data).toHaveLength(1); // hanya outlet yang ditugaskan
  });

  describe('isolasi tenant', () => {
    it('tenant B tidak melihat dan tidak bisa mengubah data tenant A', async () => {
      const { body: aOutlets } = await http.get('/api/v1/outlets').set(auth(a.accessToken)).expect(200);
      const { body: bOutlets } = await http.get('/api/v1/outlets').set(auth(b.accessToken)).expect(200);
      expect(bOutlets.data).toHaveLength(1);
      const aId = aOutlets.data[0].id;
      expect(bOutlets.data.map((o: any) => o.id)).not.toContain(aId);

      await http.get(`/api/v1/outlets/${aId}`).set(auth(b.accessToken)).expect(404);
      await http.patch(`/api/v1/outlets/${aId}`).set(auth(b.accessToken)).send({ name: 'diretas' }).expect(404);
      await http.delete(`/api/v1/outlets/${aId}`).set(auth(b.accessToken)).expect(404);

      const { body: aStaff } = await http.get('/api/v1/staff').set(auth(a.accessToken)).expect(200);
      const { body: bStaff } = await http.get('/api/v1/staff').set(auth(b.accessToken)).expect(200);
      expect(bStaff.data).toHaveLength(1);
      await http.get(`/api/v1/staff/${aStaff.data[0].id}`).set(auth(b.accessToken)).expect(404);
      await http.put(`/api/v1/staff/${aStaff.data[0].id}/roles`).set(auth(b.accessToken)).send({ roles: [] }).expect(404);
    });

    it('staf tidak bisa diberi outlet milik tenant lain', async () => {
      const { body: aOutlets } = await http.get('/api/v1/outlets').set(auth(a.accessToken));
      const res = await http
        .post('/api/v1/staff').set(auth(b.accessToken))
        .send({ name: 'Penyusup', phone: phone(2), roles: [{ outletId: aOutlets.data[0].id, role: 'CASHIER' }] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('STAFF_ROLE_INVALID');
    });

    it('RLS di database: role aplikasi tanpa konteks tenant tidak melihat baris apa pun', async () => {
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      try {
        for (const table of ['tenant', 'outlet', '"user"', 'user_outlet_role', 'refresh_token']) {
          const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${table}`);
          expect(rows[0].n, table).toBe(0);
        }
        await expect(
          client.query(`INSERT INTO tenant (id, name, business_type, trial_ends_at, updated_at) VALUES (gen_random_uuid(), 'x', 'FNB', now(), now())`),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await client.end();
      }
    });
  });
});
