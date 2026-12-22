import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@promptforge/shared';
import { isAllowedHost, isLoopbackAddress, securityMiddleware, defaultAllowedOrigins } from '../src/security.js';
import { silentLogger } from '../src/logger.js';
import { ROUTES, LARGE_BODY_BYTES } from '../src/routes.js';
import { H, makeHarness, genBody, SECRET_KEY } from './helpers.js';
import type { Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => (h = await makeHarness()));
afterEach(async () => h.cleanup());

describe('loopback / Host / Origin on every /api route (reads included)', () => {
  it('unit: only loopback peers and loopback host names pass', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.5')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
    expect(isAllowedHost('localhost:5173')).toBe(true);
    expect(isAllowedHost('127.0.0.1')).toBe(true);
    expect(isAllowedHost('evil.example.com')).toBe(false);
    expect(isAllowedHost('127.0.0.1.evil.com')).toBe(false);
    expect(isAllowedHost(undefined)).toBe(false);
  });

  it('a non-loopback peer is rejected before any route logic', () => {
    const mw = securityMiddleware({ allowedOrigins: defaultAllowedOrigins(), logger: silentLogger });
    let status = 0;
    const res = { locals: {}, on() {}, setHeader() {}, status(s: number) { status = s; return this; }, json() {} };
    let nexted = false;
    mw({ method: 'GET', path: '/api/health', headers: { host: '127.0.0.1:3001' }, socket: { remoteAddress: '10.0.0.7' } } as never, res as never, () => (nexted = true));
    expect(status).toBe(403);
    expect(nexted).toBe(false);
  });

  it.each(ROUTES.map((r) => [r.method, r.path] as const))('%s %s rejects a bad Host', async (method, path) => {
    const res = await request(h.app)[method.toLowerCase() as 'get'](path).set(H).set('Host', 'evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it.each(ROUTES.map((r) => [r.method, r.path] as const))('%s %s rejects a bad Origin', async (method, path) => {
    const res = await request(h.app)[method.toLowerCase() as 'get'](path).set(H).set('Origin', 'http://evil.example.com');
    expect(res.status).toBe(403);
  });

  it('allows the dev origin', async () => {
    const res = await request(h.app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
  });
});

describe('method, route and header rules', () => {
  it('unknown route 404, wrong method 405 with Allow', async () => {
    expect((await request(h.app).get('/api/nope')).status).toBe(404);
    const r = await request(h.app).post('/api/health').set(H);
    expect(r.status).toBe(405);
    expect(r.headers['allow']).toBe('GET');
  });
  it('mutating requests need X-PromptForge and a JSON content type', async () => {
    const noHeader = await request(h.app).put('/api/key').set('Content-Type', 'application/json').send({ apiKey: SECRET_KEY });
    expect(noHeader.status).toBe(403);
    const wrongType = await request(h.app).put('/api/key').set('X-PromptForge', '1').set('Content-Type', 'text/plain').send('x');
    expect(wrongType.status).toBe(415);
  });
  it('responses are not cacheable and carry no x-powered-by', async () => {
    const r = await request(h.app).get('/api/health');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});

describe('body size limit applies to all routes', () => {
  const big = 'x'.repeat(LIMITS.requestBodyBytes + 10);
  const huge = 'x'.repeat(LARGE_BODY_BYTES + 10);
  it.each(ROUTES.map((r) => [r.method, r.path, r.large === true] as const))('%s %s rejects an oversize body', async (method, path, large) => {
    const res = await request(h.app)[method.toLowerCase() as 'get'](path).set(H).send(JSON.stringify({ big: large ? huge : big }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('malformed JSON is INVALID_INPUT and echoes nothing', async () => {
    const res = await request(h.app).put('/api/key').set(H).send('{"apiKey": SENTINEL-BAD');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('SENTINEL');
  });
});

describe('key handling', () => {
  it('the key is never returned, logged, or persisted', async () => {
    const put = await request(h.app).put('/api/key').set(H).send({ apiKey: SECRET_KEY });
    expect(JSON.stringify(put.body)).not.toContain(SECRET_KEY);
    const status = await request(h.app).get('/api/key/status');
    expect(status.body).toEqual({ ok: true, data: { configured: true } });
    await request(h.app).post('/api/generate').set(H).send(genBody());
    const usage = await request(h.app).get('/api/usage');
    expect(JSON.stringify(usage.body)).not.toContain(SECRET_KEY);
    expect(h.lines.join('\n')).not.toContain(SECRET_KEY);
    const { readFile, readdir } = await import('node:fs/promises');
    for (const f of await readdir(h.dir)) expect(await readFile(`${h.dir}/${f}`, 'utf8')).not.toContain(SECRET_KEY);
    expect(JSON.stringify(h.keys)).not.toContain(SECRET_KEY);
  });
  it('rejects invalid keys and DELETE clears', async () => {
    expect((await request(h.app).put('/api/key').set(H).send({ apiKey: 'short' })).status).toBe(400);
    expect((await request(h.app).put('/api/key').set(H).send({ apiKey: 'has space inside key' })).status).toBe(400);
    await request(h.app).put('/api/key').set(H).send({ apiKey: SECRET_KEY });
    const del = await request(h.app).delete('/api/key').set('X-PromptForge', '1');
    expect(del.body).toEqual({ ok: true, data: { configured: false } });
  });
});
