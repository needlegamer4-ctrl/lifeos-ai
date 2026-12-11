import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../server.ts';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('LIFEOS AI Backend API', () => {
  it('returns healthy status from /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('LIFEOS AI');
  });

  it('returns canonical free, monthly, and yearly plans from /api/subscriptions/plans', async () => {
    const res = await fetch(`${baseUrl}/api/subscriptions/plans`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { plans: Array<{ tier: string }> };
    expect(body.plans.map((p) => p.tier)).toEqual(['free', 'monthly', 'yearly']);
  });

  it('rejects unauthenticated access to protected AI & admin routes', async () => {
    const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Plan my day' }),
    });
    expect(chatRes.status).toBe(401);

    const adminRes = await fetch(`${baseUrl}/api/admin/diagnostics`);
    expect(adminRes.status).toBe(401);

    const verifyRes = await fetch(`${baseUrl}/api/subscriptions/verify-receipt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'stripe', planTier: 'monthly', receiptOrToken: 'tok_test_12345' }),
    });
    expect(verifyRes.status).toBe(401);
  });

  it('validates weather latitude/longitude bounds', async () => {
    const res = await fetch(`${baseUrl}/api/weather?lat=999&lon=0`);
    expect(res.status).toBe(400);
  });

  it('blocks HTTP access to server source code and environment files', async () => {
    const serverRes = await fetch(`${baseUrl}/server.ts`);
    expect(serverRes.status).toBe(404);

    const geminiRes = await fetch(`${baseUrl}/src/server/lib/gemini.ts`);
    expect(geminiRes.status).toBe(404);

    const envRes = await fetch(`${baseUrl}/.env.example`);
    expect(envRes.status).toBe(404);
  });
});
