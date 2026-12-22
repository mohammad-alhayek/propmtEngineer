import type { ContextPlan, ContextPreview, HistoryEntry, KnowledgeFile, MemoryVersion, Project, ProjectGenerateResult, SummarizeMemoryResult } from '@promptforge/shared';

// In-memory stand-in for the project routes of the local backend. Gemini is never contacted.
export interface ProjectsMock {
  projects: Map<string, { name: string; revision: number; budget: number; instructions: { content: string; revision: number }; files: KnowledgeFile[]; memory: MemoryVersion[]; history: HistoryEntry[] }>;
  plan: Partial<ContextPlan>;
  generate: (body: Record<string, unknown>) => unknown;
  summarize: (body: Record<string, unknown>) => unknown;
  applyError: { code: string; message: string } | null;
}

const metrics = { latencyMs: 2100, promptTokens: 300, outputTokens: 400, thinkingTokens: null, cachedTokens: null, totalTokens: 700, estimatedCostUsd: null, costIsEstimate: true } as const;
const basePlan = (over: Partial<ContextPlan> = {}): ContextPlan => ({ items: [{ kind: 'system', chars: 100, estTokens: 30, mandatory: true, status: 'included' }], estTokensTotal: 30, budgetTokens: 24000, fits: true, needsApproval: false, snapshot: 'a'.repeat(64), ...over });

export function makeProjectsMock(): ProjectsMock {
  const m: ProjectsMock = {
    projects: new Map(),
    plan: {},
    applyError: null,
    generate: (b) => ({
      ok: true,
      data: { requestId: String(b['requestId']), projectId: '', outcome: 'generated', model: String(b['model']), generated: { prompt: 'Generated prompt for [table].', notes: ['Applied rule'] }, historyEntryId: 'h1', historySaved: true, historyNote: null, plan: basePlan(m.plan), finishReason: 'STOP', blockReason: null, metrics, replayed: false } satisfies ProjectGenerateResult,
    }),
    summarize: (b) => ({
      ok: true,
      data: { requestId: String(b['requestId']), projectId: '', outcome: 'proposed', model: String(b['model']), proposal: { baseVersion: b['baseVersion'] as number, proposedContent: '# Memory\n- login done (reported)', summary: ['Added login'] }, finishReason: 'STOP', blockReason: null, metrics, replayed: false } satisfies SummarizeMemoryResult,
    }),
  };
  return m;
}

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 1;
export const newProjectId = () => uuid(counter++);

function summary(id: string, p: ProjectsMock['projects'] extends Map<string, infer V> ? V : never): Project {
  return { id, name: p.name, createdAt: 'x', updatedAt: 'x', revision: p.revision, contextBudgetTokens: p.budget, instructionsSet: p.instructions.revision > 0, knowledgeCount: p.files.length, memoryVersion: p.memory.length, historyCount: p.history.length };
}

export function handleProjects(m: ProjectsMock, method: string, rawPath: string, body: Record<string, unknown> | undefined): { ok: boolean; data?: unknown; error?: { code: string; message: string } } | null {
  const url = new URL(rawPath, 'http://x');
  const seg = url.pathname.split('/').filter(Boolean); // api projects [id] [part] [x]
  if (seg[0] !== 'api' || seg[1] !== 'projects') return null;
  const ok = (data: unknown) => ({ ok: true, data });
  const err = (code: string, message: string) => ({ ok: false, error: { code, message } });
  if (seg.length === 2) {
    if (method === 'GET') return ok({ projects: [...m.projects].map(([id, p]) => summary(id, p)), corruptIds: [] });
    const id = newProjectId();
    m.projects.set(id, { name: String(body?.['name']), revision: 1, budget: 24000, instructions: { content: '', revision: 0 }, files: [], memory: [], history: [] });
    return ok(summary(id, m.projects.get(id)!));
  }
  const id = seg[2]!;
  const p = m.projects.get(id);
  if (!p) return err('NOT_FOUND', 'Not found.');
  const part = seg[3];
  if (!part) {
    if (method === 'GET') return ok(summary(id, p));
    if (method === 'PATCH') {
      if (body?.['baseRevision'] !== p.revision) return err('CONFLICT', 'This project was changed elsewhere.');
      if (typeof body['name'] === 'string') p.name = body['name'];
      if (typeof body['contextBudgetTokens'] === 'number') p.budget = body['contextBudgetTokens'];
      p.revision++;
      return ok(summary(id, p));
    }
    m.projects.delete(id);
    return ok({ deleted: true });
  }
  switch (part) {
    case 'instructions':
      if (method === 'GET') return ok({ ...p.instructions, updatedAt: null });
      if (body?.['baseRevision'] !== p.instructions.revision) return err('CONFLICT', 'The instructions were changed elsewhere.');
      p.instructions = { content: String(body['content']), revision: p.instructions.revision + 1 };
      return ok({ ...p.instructions, updatedAt: 'x' });
    case 'knowledge': {
      const fid = seg[4];
      if (!fid) {
        if (method === 'GET') return ok(p.files.map(({ content, ...meta }) => (void content, meta)));
        const f: KnowledgeFile = { id: uuid(900 + p.files.length), name: String(body?.['name']), content: String(body?.['content']), chars: String(body?.['content']).length, alwaysInclude: body?.['alwaysInclude'] === true, revision: 1, createdAt: 'x', updatedAt: 'x' };
        p.files.push(f);
        return ok(f);
      }
      const f = p.files.find((x) => x.id === fid);
      if (!f) return err('NOT_FOUND', 'Not found.');
      if (method === 'GET') return ok(f);
      if (method === 'DELETE') {
        p.files = p.files.filter((x) => x !== f);
        return ok({ deleted: true });
      }
      Object.assign(f, body, { revision: f.revision + 1 });
      return ok(f);
    }
    case 'context':
      return ok({ plan: basePlan(m.plan), text: 'PREVIEW-TEXT' } satisfies ContextPreview);
    case 'generate-prompt': {
      const r = m.generate(body ?? {}) as { ok: boolean; data?: ProjectGenerateResult };
      if (r.ok && r.data?.outcome === 'generated' && r.data.generated) {
        p.history.unshift({ id: 'h' + (p.history.length + 1), createdAt: 'x', model: r.data.model, task: String(body?.['task']), prompt: r.data.generated.prompt, notes: r.data.generated.notes, context: { memoryVersion: p.memory.length, knowledge: [], estTokens: 30 } });
      }
      return r;
    }
    case 'history': {
      const eid = seg[4];
      if (!eid) return ok(p.history.map(({ prompt, notes, ...rest }) => (void notes, { ...rest, promptChars: prompt.length })));
      const e = p.history.find((x) => x.id === eid);
      if (!e) return err('NOT_FOUND', 'Not found.');
      if (method === 'DELETE') {
        p.history = p.history.filter((x) => x !== e);
        return ok({ deleted: true });
      }
      return ok(e);
    }
    case 'memory': {
      const sub = seg[4];
      const cur = p.memory.at(-1) ?? null;
      if (!sub) return ok({ version: p.memory.length, current: cur });
      if (sub === 'versions') return ok({ versions: [...p.memory].reverse().map(({ content, ...meta }) => ({ ...meta, chars: content.length })), unreadable: [] });
      if (sub === 'summarize') return m.summarize(body ?? {}) as never;
      if (sub === 'apply' || sub === 'restore') {
        if (m.applyError) return err(m.applyError.code, m.applyError.message);
        if (body?.['baseVersion'] !== p.memory.length) return err('CONFLICT', 'The project memory changed since you started.');
        const content = sub === 'apply' ? String(body['content']) : (p.memory[Number(body['version']) - 1]?.content ?? '');
        const v: MemoryVersion = { version: p.memory.length + 1, content, createdAt: 'x', source: sub === 'apply' ? (body['source'] as 'manual') : 'restore' };
        p.memory.push(v);
        return ok(v);
      }
      return err('NOT_FOUND', 'Not found.');
    }
    default:
      return err('NOT_FOUND', 'Not found.');
  }
}
