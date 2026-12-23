// Regression guard: the API key must not leave backend memory, and secrets must not be stored.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAKE } from './fakeSecrets.js';
import { H, makeHarness, MODEL, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await makeHarness();
});
afterEach(() => h.cleanup());

async function dump(dir: string): Promise<string> {
  let out = '';
  for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) out += e.name + (await readFile(join(e.parentPath, e.name), 'utf8'));
  }
  return out;
}

describe('the API key stays in backend memory', () => {
  it('appears in no response, header, log line or stored file, even when the provider echoes it', async () => {
    const key = FAKE.google;
    const seen: string[] = [];
    const keep = (r: request.Response) => (seen.push(JSON.stringify(r.headers), r.text), r);
    const get = (path: string) => request(h.app).get(path).then(keep);
    const post = (path: string, body: object) => request(h.app).post(path).set(H).send(body).then(keep);
    const put = (path: string, body: object) => request(h.app).put(path).set(H).send(body).then(keep);

    expect((await put('/api/key', { apiKey: key })).body.ok).toBe(true);
    await get('/api/key/status');
    await post('/api/key/test', {});

    const id = (await post('/api/projects', { name: 'P' })).body.data.id as string;
    await put(`/api/projects/${id}/instructions`, { content: 'Be brief.', baseRevision: 0 });
    await post(`/api/projects/${id}/knowledge`, { name: 'a.md', content: 'notes' });
    await post(`/api/projects/${id}/context/preview`, { task: 'do it', knowledgeIds: [] });

    // A hostile provider error carrying the key must be replaced, not forwarded or logged.
    h.gateway.checkImpl = async () => Promise.reject(new Error(`rejected ${key}`));
    h.gateway.generateImpl = async () => Promise.reject(new Error(`rejected ${key}`));
    await post('/api/key/test', {});
    await post('/api/generate', { requestId: 'leak-gen-01', input: { userPrompt: 'hi' }, config: { model: MODEL, temperature: 1, topP: 1, maxOutputTokens: 64 } });
    await post('/api/analyze', { requestId: 'leak-ana-01', prompt: 'hi', model: MODEL });
    await post(`/api/projects/${id}/generate-prompt`, { requestId: 'leak-prj-01', task: 'do it', knowledgeIds: [], model: MODEL });
    await post(`/api/projects/${id}/memory/summarize`, { requestId: 'leak-mem-01', report: 'done', baseVersion: 0, model: MODEL });
    expect(h.gateway.generateCalls.length).toBeGreaterThan(0);
    await get('/api/usage');
    await get(`/api/projects/${id}/history`);

    expect(seen.join('\n')).not.toContain(key);
    expect(h.lines.join('\n')).not.toContain(key);
    expect((await dump(h.dir)) + (await dump(h.projectsDir))).not.toContain(key);
  });

  it.each([
    ['Google key', FAKE.google],
    ['Google auth key', FAKE.googleAuth],
  ])('refuses to store a %s in any project field, names included', async (_n, key) => {
    const post = (path: string, body: object) => request(h.app).post(path).set(H).send(body);
    const id = (await post('/api/projects', { name: 'P' })).body.data.id as string;
    const results = [
      await post('/api/projects', { name: key }),
      await request(h.app).patch(`/api/projects/${id}`).set(H).send({ name: key, baseRevision: 1 }),
      await post(`/api/projects/${id}/knowledge`, { name: key, content: 'x' }),
      await post(`/api/projects/${id}/knowledge`, { name: 'a.md', content: key }),
      await request(h.app).put(`/api/projects/${id}/instructions`).set(H).send({ content: key, baseRevision: 0 }),
      await post(`/api/projects/${id}/memory/apply`, { content: key, baseVersion: 0, source: 'manual' }),
    ];
    for (const r of results) {
      expect(r.body.error.code).toBe('SECRET_DETECTED');
      expect(r.text).not.toContain(key);
    }
    expect(await dump(h.projectsDir)).not.toContain(key);
  });
});
