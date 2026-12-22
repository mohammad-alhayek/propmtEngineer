import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import type { Gateway, GenerateParams, RawGeneration } from '../src/gateway.js';
import { KeyStore } from '../src/keyStore.js';
import { createLogger } from '../src/logger.js';
import { loadRegistry } from '../src/models.js';
import { Orchestrator } from '../src/orchestrator.js';
import { ProjectStore } from '../src/projects/store.js';
import { UsageStore } from '../src/usageStore.js';

export const SECRET_KEY = 'AIzaSENTINEL-SECRET-KEY-123456';
export const SECRET_PROMPT = 'SENTINEL-PROMPT-TEXT-xyz';
export const H = { 'X-PromptForge': '1', 'Content-Type': 'application/json' };
export const MODEL = 'gemini-3.1-flash-lite';

export const okRaw = (over: Partial<RawGeneration> = {}): RawGeneration => ({
  text: 'SENTINEL-RESPONSE-TEXT',
  finishReason: 'STOP',
  blockReason: null,
  usage: { promptTokenCount: 100, cachedContentTokenCount: 20, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 160 },
  ...over,
});

export class MockGateway implements Gateway {
  generateCalls: GenerateParams[] = [];
  checkCalls = 0;
  generateImpl: (p: GenerateParams) => Promise<RawGeneration> = async () => okRaw();
  checkImpl: () => Promise<void> = async () => undefined;
  generate(p: GenerateParams) {
    this.generateCalls.push(p);
    return this.generateImpl(p);
  }
  checkKey() {
    this.checkCalls++;
    return this.checkImpl();
  }
}

export const genBody = (over: Record<string, unknown> = {}, id = 'req-00000001') => ({
  requestId: id,
  input: { userPrompt: SECRET_PROMPT, systemPrompt: 'be brief' },
  config: { model: MODEL, temperature: 0.5, topP: 0.9, maxOutputTokens: 256 },
  ...over,
});

export async function makeHarness(opts: { deadlineMs?: number; now?: () => Date; maxOrphans?: number } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'pf-usage-'));
  const lines: string[] = [];
  const logger = createLogger((l) => lines.push(l));
  const registry = loadRegistry();
  const keys = new KeyStore();
  const usage = await UsageStore.open({ dir, logger, ...(opts.now ? { now: opts.now } : {}) });
  const projectsDir = await mkdtemp(join(tmpdir(), 'pf-projects-'));
  const projects = await ProjectStore.open({ dir: projectsDir });
  const gateway = new MockGateway();
  const orchestrator = new Orchestrator({
    registry, keys, usage, gateway, projects,
    deadlineMs: opts.deadlineMs ?? 5_000,
    ...(opts.maxOrphans !== undefined ? { maxOrphans: opts.maxOrphans } : {}),
    ...(opts.now ? { now: opts.now } : {}),
  });
  const app = createApp({ registry, keys, usage, orchestrator, projects, logger });
  return {
    dir, lines, logger, registry, keys, usage, gateway, orchestrator, projects, app,
    reopen: () => UsageStore.open({ dir, logger, ...(opts.now ? { now: opts.now } : {}) }),
    projectsDir,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
      await rm(projectsDir, { recursive: true, force: true });
    },
  };
}
export type Harness = Awaited<ReturnType<typeof makeHarness>>;
