import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createGeminiGateway, ProviderFailure } from '../src/gateway.js';
import { LARGE_BODY_BYTES } from '../src/routes.js';
import { H, SECRET_KEY, makeHarness, type Harness } from './helpers.js';

// The real gateway and SDK against a stubbed transport: nothing leaves the process.
const gatewayFor = (respond: () => Promise<Response>) =>
  createGeminiGateway({ apiVersion: 'v1beta', deadlineMs: 1_000, fetch: respond as never, baseUrl: 'https://stub.invalid' });
const json = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const check = (respond: () => Promise<Response>) =>
  gatewayFor(respond).checkKey({ apiKey: SECRET_KEY, model: 'gemini-3.8-flash', signal: new AbortController().signal });

describe('connection check classification', () => {
  const badKey = { error: { code: 400, message: `API key not valid. ${SECRET_KEY}`, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } };
  it.each([
    ['invalid key reported as HTTP 400', json(400, badKey), 'invalid_key'],
    ['HTTP 401', json(401, {}), 'invalid_key'],
    ['HTTP 403', json(403, {}), 'permission'],
    ['HTTP 404', json(404, {}), 'model_unavailable'],
    ['HTTP 429', json(429, {}), 'rate_limited'],
    ['HTTP 503', json(503, {}), 'unavailable'],
    ['any other HTTP 400', json(400, { error: { message: 'something else' } }), 'rejected'],
    ['network failure', () => Promise.reject(new TypeError(`fetch failed ${SECRET_KEY}`)), 'network'],
  ] as const)('%s → %s, without provider text', async (_n, respond, reason) => {
    const error = (await check(respond).then(() => null, (e: unknown) => e)) as ProviderFailure;
    expect(error).toBeInstanceOf(ProviderFailure);
    expect(error.reason).toBe(reason);
    expect(error.message).not.toContain(SECRET_KEY);
    expect(error.message).not.toContain('something else');
  });

  it('a 200 that is not a model record is not a successful connection', async () => {
    await expect(check(json(200, { hello: 'captive portal' }))).rejects.toMatchObject({ reason: 'bad_response' });
    await expect(check(json(200, { name: 'models/gemini-3.8-flash' }))).resolves.toBeUndefined();
  });
});

describe('POST /api/key/test failures', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await makeHarness({ deadlineMs: 50 });
    h.keys.set(SECRET_KEY);
  });
  afterEach(async () => h.cleanup());
  const test = () => request(h.app).post('/api/key/test').set(H).send({});

  it('returns the reason, releases the lock, and an explicit retest can succeed', async () => {
    h.gateway.checkImpl = async () => { throw new ProviderFailure(401, 'The provider did not accept the API key.'); };
    const bad = await test();
    expect(bad.body).toEqual({ ok: false, error: { code: 'PROVIDER_ERROR', message: 'The provider did not accept the API key.', reason: 'invalid_key' } });
    h.gateway.checkImpl = async () => undefined;
    expect((await test()).body).toMatchObject({ ok: true, data: { reachable: true } });
    expect(h.gateway.generateCalls).toHaveLength(0);
  });

  it('a timeout recovers the lock', async () => {
    h.gateway.checkImpl = () => new Promise(() => undefined);
    expect((await test()).body.error.code).toBe('PROVIDER_TIMEOUT');
    h.gateway.checkImpl = async () => undefined;
    expect((await test()).status).toBe(200);
  });

  it('a used-up local budget is its own error and reaches no provider', async () => {
    await h.usage.updateSettings({ nonGenerationBudget: 0 });
    expect((await test()).body.error.code).toBe('BUDGET_EXCEEDED');
    expect(h.gateway.checkCalls).toBe(0);
  });

  it('an oversize body is always answered with 413, never a connection reset', async () => {
    const huge = JSON.stringify({ big: 'x'.repeat(LARGE_BODY_BYTES + 10) });
    // Before the body was drained, roughly 8% of these ended in ECONNRESET.
    for (let i = 0; i < 100; i++) {
      expect((await request(h.app).post('/api/compare/run').set(H).send(huge)).status).toBe(413);
    }
  }, 60_000);
});
