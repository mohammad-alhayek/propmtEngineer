// The git hooks' scanner, run as the hooks run it, against a throwaway repository.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAKE } from './fakeSecrets.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/secret-scan.mjs', import.meta.url));
let repo: string;

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo }).toString().trim();
const scan = (args: string[], input = '') => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
const write = async (path: string, content: string | Buffer) => {
  await mkdir(join(repo, path, '..'), { recursive: true });
  await writeFile(join(repo, path), content);
};
const commit = () => (git('add', '-A', '-f'), git('commit', '-qm', 'change'), git('rev-parse', 'HEAD'));

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'pf-scan-'));
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', 'no-hooks');
});
afterEach(() => rm(repo, { recursive: true, force: true }));

describe('secret scanner', () => {
  it('passes a clean repository', async () => {
    await write('a.ts', 'const model = "gemini-3.8-flash";\n');
    git('add', '-A');
    expect(scan(['--staged']).code).toBe(0);
  });

  it.each(Object.entries(FAKE))('blocks a staged %s without printing it', async (_name, secret) => {
    await write('src/config.ts', `// line 1\n${secret}\n`);
    git('add', '-A');
    const r = scan(['--staged']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('src/config.ts:2');
    expect(r.out).not.toContain(secret);
  });

  it('reads the staged version, not the cleaned-up working copy', async () => {
    await write('a.txt', FAKE.google);
    git('add', '-A');
    await write('a.txt', 'clean');
    expect(scan(['--staged']).code).toBe(1);
  });

  it('finds a key in a UTF-16 file', async () => {
    await write('a.txt', Buffer.from(FAKE.google, 'utf16le'));
    git('add', '-A');
    expect(scan(['--staged']).code).toBe(1);
  });

  it.each(['.env', 'server/.env.local', 'server/data/usage.json', 'private.pem', 'debug.log'])('blocks %s even when it looks harmless', async (path) => {
    await write(path, 'nothing secret\n');
    git('add', '-A', '-f');
    expect(scan(['--staged']).out).toContain('forbidden-file');
  });

  it('blocks a push whose earlier commit added a key that a later commit removed', async () => {
    await write('a.txt', 'start');
    commit();
    await write('a.txt', FAKE.google);
    commit();
    await write('a.txt', 'removed');
    const head = commit();
    const r = scan(['--push', 'origin'], `refs/heads/main ${head} refs/heads/main ${'0'.repeat(40)}\n`);
    expect(r.code).toBe(1);
    expect(r.out).not.toContain(FAKE.google);
    expect(scan(['--history']).code).toBe(1);
  });

  it('allows deleting a remote branch, and fails closed on a bad invocation', () => {
    expect(scan(['--push', 'origin'], `(delete) ${'0'.repeat(40)} refs/heads/x ${'1'.repeat(40)}\n`).code).toBe(0);
    expect(scan(['--push', 'origin'], `refs/heads/main ${'1'.repeat(40)} refs/heads/main ${'0'.repeat(40)}\n`).code).toBe(2);
    expect(scan(['--nonsense']).code).toBe(2);
  });
});
