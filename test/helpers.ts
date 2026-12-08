import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup-app.js';
import { MessageProvider } from '../src/notify/message.provider.js';

class CapturingMessages extends MessageProvider {
  codes = new Map<string, string>();
  receipts: { channel: string; target: string; url: string; text: string; receiptNo: string }[] = [];
  sendOtp(target: string, code: string) {
    this.codes.set(target, code);
    return Promise.resolve();
  }
  sendReceipt(channel: string, target: string, url: string, text: string, receiptNo: string) {
    this.receipts.push({ channel, target, url, text, receiptNo });
    return Promise.resolve();
  }
}

export const run = randomUUID().slice(0, 8);
export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function createTestApp() {
  process.env.QUEUE_PREFIX = `test-${run}`;
  const messages = new CapturingMessages();
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MessageProvider).useValue(messages)
    .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
    .compile();
  const app: INestApplication = mod.createNestApplication();
  setupApp(app);
  await app.init();
  const http = request(app.getHttpServer());

  async function registerTenant(label: string) {
    const email = `${label}-${run}@example.com`;
    await http.post('/api/v1/auth/otp/send').send({ target: email, purpose: 'REGISTER' }).expect(200);
    const { body: v } = await http.post('/api/v1/auth/otp/verify')
      .send({ target: email, purpose: 'REGISTER', code: messages.codes.get(email) }).expect(200);
    const { body } = await http.post('/api/v1/auth/register').send({
      verificationToken: v.verificationToken, name: `Owner ${label}`, password: 'rahasia-banget',
      businessName: `Usaha ${label}`, businessType: 'FNB', outletName: `Kedai ${label}`,
    }).expect(201);
    return { email, accessToken: body.accessToken as string, refreshToken: body.refreshToken as string };
  }

  return { app, http, registerTenant, messages };
}
