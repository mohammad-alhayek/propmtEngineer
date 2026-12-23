import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename as fsRename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PROJECT_LIMITS } from '@promptforge/shared';
import type { HistoryEntry, HistoryMeta, KnowledgeFile, KnowledgeMeta, MemorySource, MemoryVersion, MemoryVersionMeta, Project, ProjectInstructions } from '@promptforge/shared';
import { AppError } from '../errors.js';
import { scanSecrets } from './secrets.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const VERSION_FILE = /^(\d{1,9})\.json$/;
const HISTORY_RESERVE_BYTES = 80 * 1024; // room kept free so a paid generation can always be stored

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

interface ProjectFile {
  name: string;
  createdAt: string;
  updatedAt: string;
  contextBudgetTokens: number;
  revision: number;
}
interface InstructionsFile {
  content: string;
  revision: number;
  updatedAt: string;
}
type KnowledgeRecord = Omit<KnowledgeFile, 'id' | 'chars'>;

const okProject = (v: unknown): v is ProjectFile => isObj(v) && isStr(v['name']) && isStr(v['createdAt']) && isStr(v['updatedAt']) && isInt(v['contextBudgetTokens']) && isInt(v['revision']);
const okInstructions = (v: unknown): v is InstructionsFile => isObj(v) && isStr(v['content']) && isInt(v['revision']) && isStr(v['updatedAt']);
const okKnowledge = (v: unknown): v is KnowledgeRecord => isObj(v) && isStr(v['name']) && isStr(v['content']) && typeof v['alwaysInclude'] === 'boolean' && isInt(v['revision']) && isStr(v['createdAt']) && isStr(v['updatedAt']);
const okMemory = (v: unknown): v is MemoryVersion => isObj(v) && isInt(v['version']) && isStr(v['content']) && isStr(v['createdAt']) && (v['source'] === 'manual' || v['source'] === 'report' || v['source'] === 'restore');
const okHistory = (v: unknown): v is HistoryEntry => isObj(v) && isStr(v['id']) && isStr(v['createdAt']) && isStr(v['model']) && isStr(v['task']) && isStr(v['prompt']) && Array.isArray(v['notes']) && isObj(v['context']);

class Mutex {
  #tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(fn);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}

export interface ProjectStoreOptions {
  dir: string;
  now?: () => Date;
  /** Test seam: inject a failing rename to prove a failed commit leaves the previous state intact. */
  rename?: typeof fsRename;
}

export interface ProjectList {
  projects: Project[];
  corruptIds: string[];
}

export interface ContextInputs {
  project: Project;
  instructions: ProjectInstructions;
  memory: MemoryVersion | null;
  knowledge: KnowledgeFile[];
}

const notFound = (): never => {
  throw new AppError('NOT_FOUND', 'Not found.');
};
const corrupt = (): never => {
  throw new AppError('PROJECT_DATA_CORRUPT', 'A stored project file could not be read. It was not changed. Other projects are unaffected.');
};

// File-based project storage. Every logical change is ONE atomic rename of one file, so there is no
// multi-file commit to tear. All access for a project goes through its mutex and re-checks that the
// project still exists, so a concurrent deletion cannot be undone by a late write.
export class ProjectStore {
  readonly #root: string;
  readonly #now: () => Date;
  readonly #rename: typeof fsRename;
  readonly #locks = new Map<string, Mutex>();
  readonly #global = new Mutex();

  private constructor(o: ProjectStoreOptions) {
    this.#root = resolve(o.dir);
    this.#now = o.now ?? (() => new Date());
    this.#rename = o.rename ?? fsRename;
  }

  static async open(o: ProjectStoreOptions): Promise<ProjectStore> {
    const s = new ProjectStore(o);
    await mkdir(s.#root, { recursive: true });
    await s.#sweep();
    return s;
  }

  // ---- paths and low-level io ----
  #dir(id: string): string {
    if (!isId(id)) return notFound();
    const d = resolve(this.#root, id);
    if (!d.startsWith(this.#root + sep)) return notFound();
    return d;
  }
  #iso = (): string => this.#now().toISOString();

  async #sweep(): Promise<void> {
    for (const name of await readdir(this.#root).catch(() => [] as string[])) {
      const p = join(this.#root, name);
      if (name.startsWith('.deleted-')) await rm(p, { recursive: true, force: true }).catch(() => undefined);
      else if (isId(name) && !(await stat(join(p, 'project.json')).then(() => true, () => false))) await rm(p, { recursive: true, force: true }).catch(() => undefined);
      else if (isId(name)) await this.#sweepTmp(p);
    }
  }
  async #sweepTmp(dir: string): Promise<void> {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await this.#sweepTmp(p);
      else if (e.name.includes('.tmp-')) await unlink(p).catch(() => undefined);
    }
  }

  async #read<T>(file: string, ok: (v: unknown) => v is T): Promise<T | null> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return corrupt();
    }
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      return corrupt();
    }
    return ok(v) ? v : corrupt();
  }

  async #size(dir: string): Promise<number> {
    let n = 0;
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = join(dir, e.name);
      n += e.isDirectory() ? await this.#size(p) : (await stat(p).catch(() => ({ size: 0 }))).size;
    }
    return n;
  }
  async #room(dir: string, delta: number): Promise<void> {
    if (delta > 0 && (await this.#size(dir)) + delta > PROJECT_LIMITS.projectBytes) {
      throw new AppError('LIMIT_EXCEEDED', 'This project has reached its 5 MB storage limit. Nothing was saved. Delete files, history entries or old content first.');
    }
  }

  // Temp file in the same directory, then one rename: readers see the old file or the new one, never a partial one.
  async #put(dir: string, rel: string, data: unknown): Promise<void> {
    const file = join(dir, rel);
    const json = JSON.stringify(data);
    const old = await stat(file).then((s) => s.size, () => 0);
    await this.#room(dir, Buffer.byteLength(json) - old);
    await mkdir(join(file, '..'), { recursive: true });
    const tmp = `${file}.tmp-${randomUUID()}`;
    try {
      await writeFile(tmp, json, 'utf8');
      await this.#rename(tmp, file);
    } catch (e) {
      await unlink(tmp).catch(() => undefined);
      throw e;
    }
  }

  #lock(id: string): Mutex {
    let m = this.#locks.get(id);
    if (!m) this.#locks.set(id, (m = new Mutex()));
    return m;
  }

  // Runs `fn` under the project's mutex after re-checking that the project exists.
  async #with<T>(id: string, fn: (dir: string, meta: ProjectFile) => Promise<T>): Promise<T> {
    const dir = this.#dir(id);
    return this.#lock(id).run(async () => {
      const meta = await this.#read(join(dir, 'project.json'), okProject);
      if (!meta) return notFound();
      return fn(dir, meta);
    });
  }

  // ---- limits and content checks ----
  static text(v: string, what: string, max: number, allowEmpty = false): string {
    if (!allowEmpty && v.trim() === '') throw new AppError('INVALID_INPUT', `${what} must not be empty.`);
    if (v.length > max) throw new AppError('LIMIT_EXCEEDED', `${what} is over the ${max.toLocaleString('en-US')} character limit. Nothing was saved or truncated.`);
    const hit = scanSecrets(v);
    if (hit) throw new AppError('SECRET_DETECTED', `${what} looks like it contains ${hit}. Secrets must not be stored in a project. Remove it and try again. (This check is best-effort.)`);
    return v;
  }
  static cleanName(v: string, what: string): string {
    const t = v.trim();
    ProjectStore.text(t, what, Number.MAX_SAFE_INTEGER, true); // names are stored too: same secret check
    if (t === '' || t.length > PROJECT_LIMITS.nameChars || /[\r\n\0]/.test(t)) throw new AppError('INVALID_INPUT', `${what} must be 1-${PROJECT_LIMITS.nameChars} characters on one line.`);
    return t;
  }

  // ---- projects ----
  async #ids(): Promise<string[]> {
    return (await readdir(this.#root).catch(() => [] as string[])).filter(isId);
  }
  async #versions(dir: string): Promise<number[]> {
    return (await readdir(join(dir, 'memory', 'versions')).catch(() => [] as string[]))
      .map((n) => VERSION_FILE.exec(n)?.[1])
      .filter((n): n is string => n !== undefined)
      .map(Number)
      .sort((a, b) => b - a);
  }
  async #count(dir: string, sub: string): Promise<number> {
    return (await readdir(join(dir, sub)).catch(() => [] as string[])).filter((n) => n.endsWith('.json')).length;
  }
  async #summary(id: string, dir: string, m: ProjectFile): Promise<Project> {
    return {
      id,
      name: m.name,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      revision: m.revision,
      contextBudgetTokens: m.contextBudgetTokens,
      instructionsSet: await stat(join(dir, 'instructions.json')).then(() => true, () => false),
      knowledgeCount: await this.#count(dir, 'knowledge'),
      memoryVersion: (await this.#versions(dir))[0] ?? 0,
      historyCount: await this.#count(dir, 'history'),
    };
  }

  async list(): Promise<ProjectList> {
    const projects: Project[] = [];
    const corruptIds: string[] = [];
    for (const id of await this.#ids()) {
      try {
        const p = await this.get(id);
        projects.push(p);
      } catch (e) {
        if (e instanceof AppError && e.code === 'PROJECT_DATA_CORRUPT') corruptIds.push(id);
        else if (!(e instanceof AppError && e.code === 'NOT_FOUND')) throw e;
      }
    }
    projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    return { projects, corruptIds };
  }

  get(id: string): Promise<Project> {
    return this.#with(id, (dir, m) => this.#summary(id, dir, m));
  }

  create(name: string): Promise<Project> {
    const clean = ProjectStore.cleanName(name, 'Project name');
    return this.#global.run(async () => {
      if ((await this.#ids()).length >= PROJECT_LIMITS.projects) throw new AppError('LIMIT_EXCEEDED', `The limit of ${PROJECT_LIMITS.projects} projects is reached. Delete a project first.`);
      const id = randomUUID();
      const dir = this.#dir(id);
      await mkdir(dir, { recursive: true });
      const now = this.#iso();
      const meta: ProjectFile = { name: clean, createdAt: now, updatedAt: now, contextBudgetTokens: PROJECT_LIMITS.contextBudgetDefault, revision: 1 };
      try {
        await this.#put(dir, 'project.json', meta);
      } catch (e) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw e;
      }
      return this.#summary(id, dir, meta);
    });
  }

  update(id: string, patch: { name?: string; contextBudgetTokens?: number; baseRevision: number }): Promise<Project> {
    return this.#with(id, async (dir, m) => {
      if (patch.baseRevision !== m.revision) throw new AppError('CONFLICT', 'This project was changed elsewhere. Reload it and try again.');
      const next: ProjectFile = { ...m, revision: m.revision + 1, updatedAt: this.#iso() };
      if (patch.name !== undefined) next.name = ProjectStore.cleanName(patch.name, 'Project name');
      if (patch.contextBudgetTokens !== undefined) {
        const b = patch.contextBudgetTokens;
        if (!Number.isInteger(b) || b < PROJECT_LIMITS.contextBudgetMin || b > PROJECT_LIMITS.contextBudgetMax) {
          throw new AppError('INVALID_INPUT', `Context budget must be an integer from ${PROJECT_LIMITS.contextBudgetMin} to ${PROJECT_LIMITS.contextBudgetMax} estimated tokens.`);
        }
        next.contextBudgetTokens = b;
      }
      await this.#put(dir, 'project.json', next);
      return this.#summary(id, dir, next);
    });
  }

  // Deletion is a single atomic rename: the project vanishes at once, then the files are removed.
  remove(id: string, confirm: string): Promise<void> {
    return this.#with(id, async (dir) => {
      if (confirm !== id) throw new AppError('INVALID_INPUT', 'Deletion must be confirmed with the project id.');
      const tomb = join(this.#root, `.deleted-${randomUUID()}`);
      await this.#rename(dir, tomb);
      await rm(tomb, { recursive: true, force: true }).catch(() => undefined); // an inert tombstone is swept at startup
    });
  }

  // ---- instructions ----
  getInstructions(id: string): Promise<ProjectInstructions> {
    return this.#with(id, (dir) => this.#instructions(dir));
  }
  async #instructions(dir: string): Promise<ProjectInstructions> {
    const f = await this.#read(join(dir, 'instructions.json'), okInstructions);
    return f ?? { content: '', revision: 0, updatedAt: null };
  }
  setInstructions(id: string, content: string, baseRevision: number): Promise<ProjectInstructions> {
    ProjectStore.text(content, 'Instructions', PROJECT_LIMITS.instructionsChars);
    return this.#with(id, async (dir, m) => {
      const cur = await this.#instructions(dir);
      if (cur.revision !== baseRevision) throw new AppError('CONFLICT', 'The instructions were changed elsewhere. Reload and review before saving.');
      const next: InstructionsFile = { content, revision: cur.revision + 1, updatedAt: this.#iso() };
      await this.#put(dir, 'instructions.json', next);
      await this.#touch(dir, m);
      return next;
    });
  }
  // Best-effort: bumps the project's updatedAt for sorting. Not part of the consistency of the change itself.
  async #touch(dir: string, m: ProjectFile): Promise<void> {
    await this.#put(dir, 'project.json', { ...m, updatedAt: this.#iso() }).catch(() => undefined);
  }

  // ---- knowledge ----
  static #meta(id: string, k: KnowledgeRecord): KnowledgeMeta {
    return { id, name: k.name, chars: k.content.length, alwaysInclude: k.alwaysInclude, revision: k.revision, createdAt: k.createdAt, updatedAt: k.updatedAt };
  }
  async #knowledge(dir: string): Promise<KnowledgeFile[]> {
    const out: KnowledgeFile[] = [];
    for (const n of await readdir(join(dir, 'knowledge')).catch(() => [] as string[])) {
      const id = n.endsWith('.json') ? n.slice(0, -5) : '';
      if (!isId(id)) continue;
      const k = await this.#read(join(dir, 'knowledge', n), okKnowledge);
      if (k) out.push({ ...ProjectStore.#meta(id, k), content: k.content });
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }
  listKnowledge(id: string): Promise<KnowledgeMeta[]> {
    return this.#with(id, async (dir) => (await this.#knowledge(dir)).map(({ content, ...m }) => (void content, m)));
  }
  getKnowledge(id: string, fileId: string): Promise<KnowledgeFile> {
    if (!isId(fileId)) return Promise.reject(new AppError('NOT_FOUND', 'Not found.'));
    return this.#with(id, async (dir) => {
      const k = await this.#read(join(dir, 'knowledge', `${fileId}.json`), okKnowledge);
      return k ? { ...ProjectStore.#meta(fileId, k), content: k.content } : notFound();
    });
  }
  addKnowledge(id: string, input: { name: string; content: string; alwaysInclude: boolean }): Promise<KnowledgeMeta> {
    const name = ProjectStore.cleanName(input.name, 'File name');
    ProjectStore.text(input.content, 'Knowledge file', PROJECT_LIMITS.knowledgeFileChars);
    return this.#with(id, async (dir, m) => {
      if ((await this.#count(dir, 'knowledge')) >= PROJECT_LIMITS.knowledgeFiles) throw new AppError('LIMIT_EXCEEDED', `A project can hold ${PROJECT_LIMITS.knowledgeFiles} knowledge files. Delete one first.`);
      const fileId = randomUUID();
      const now = this.#iso();
      const rec: KnowledgeRecord = { name, content: input.content, alwaysInclude: input.alwaysInclude, revision: 1, createdAt: now, updatedAt: now };
      await this.#put(dir, join('knowledge', `${fileId}.json`), rec);
      await this.#touch(dir, m);
      return ProjectStore.#meta(fileId, rec);
    });
  }
  updateKnowledge(id: string, fileId: string, patch: { name?: string; content?: string; alwaysInclude?: boolean; baseRevision: number }): Promise<KnowledgeMeta> {
    if (!isId(fileId)) return Promise.reject(new AppError('NOT_FOUND', 'Not found.'));
    const name = patch.name === undefined ? undefined : ProjectStore.cleanName(patch.name, 'File name');
    if (patch.content !== undefined) ProjectStore.text(patch.content, 'Knowledge file', PROJECT_LIMITS.knowledgeFileChars);
    return this.#with(id, async (dir, m) => {
      const rel = join('knowledge', `${fileId}.json`);
      const k = await this.#read(join(dir, rel), okKnowledge);
      if (!k) return notFound();
      if (k.revision !== patch.baseRevision) throw new AppError('CONFLICT', 'This file was changed elsewhere. Reload it and review before saving.');
      const next: KnowledgeRecord = { ...k, revision: k.revision + 1, updatedAt: this.#iso() };
      if (name !== undefined) next.name = name;
      if (patch.content !== undefined) next.content = patch.content;
      if (patch.alwaysInclude !== undefined) next.alwaysInclude = patch.alwaysInclude;
      await this.#put(dir, rel, next);
      await this.#touch(dir, m);
      return ProjectStore.#meta(fileId, next);
    });
  }
  deleteKnowledge(id: string, fileId: string): Promise<void> {
    if (!isId(fileId)) return Promise.reject(new AppError('NOT_FOUND', 'Not found.'));
    return this.#with(id, async (dir, m) => {
      try {
        await unlink(join(dir, 'knowledge', `${fileId}.json`));
      } catch {
        return notFound();
      }
      await this.#touch(dir, m);
    });
  }

  // ---- memory: current = highest version file; each commit is one atomic file ----
  async #memVersion(dir: string, n: number): Promise<MemoryVersion | null> {
    return this.#read(join(dir, 'memory', 'versions', `${n}.json`), okMemory);
  }
  getMemory(id: string): Promise<{ version: number; current: MemoryVersion | null }> {
    return this.#with(id, async (dir) => {
      const top = (await this.#versions(dir))[0] ?? 0;
      return { version: top, current: top === 0 ? null : (await this.#memVersion(dir, top)) ?? corrupt() };
    });
  }
  listMemoryVersions(id: string): Promise<{ versions: MemoryVersionMeta[]; unreadable: number[] }> {
    return this.#with(id, async (dir) => {
      const versions: MemoryVersionMeta[] = [];
      const unreadable: number[] = [];
      for (const n of await this.#versions(dir)) {
        try {
          const v = await this.#memVersion(dir, n);
          if (v) {
            const { content, ...rest } = v;
            versions.push({ ...rest, chars: content.length });
          }
        } catch {
          unreadable.push(n);
        }
      }
      return { versions, unreadable };
    });
  }
  getMemoryVersion(id: string, n: number): Promise<MemoryVersion> {
    return this.#with(id, async (dir) => (Number.isInteger(n) && n > 0 ? await this.#memVersion(dir, n) : null) ?? notFound());
  }

  async #commitMemory(dir: string, base: number, v: { content: string; source: MemorySource; note?: string; restoredFrom?: number }): Promise<MemoryVersion> {
    const top = (await this.#versions(dir))[0] ?? 0;
    if (base !== top) throw new AppError('CONFLICT', 'The project memory changed since you started. Nothing was saved. Review the latest memory and try again.');
    const rec: MemoryVersion = {
      version: top + 1,
      content: v.content,
      createdAt: this.#iso(),
      source: v.source,
      ...(v.note ? { note: v.note } : {}),
      ...(v.restoredFrom !== undefined ? { restoredFrom: v.restoredFrom } : {}),
    };
    await this.#put(dir, join('memory', 'versions', `${rec.version}.json`), rec); // the commit
    // Best-effort retention after the commit: only the oldest, never the current version.
    for (const n of (await this.#versions(dir)).filter((n) => n <= rec.version - PROJECT_LIMITS.memoryVersions)) {
      await unlink(join(dir, 'memory', 'versions', `${n}.json`)).catch(() => undefined);
    }
    return rec;
  }
  applyMemory(id: string, input: { baseVersion: number; content: string; source: MemorySource; note?: string }): Promise<MemoryVersion> {
    ProjectStore.text(input.content, 'Memory', PROJECT_LIMITS.memoryChars);
    const note = input.note === undefined ? undefined : ProjectStore.text(input.note, 'Note', PROJECT_LIMITS.noteChars, true);
    return this.#with(id, (dir, m) =>
      this.#commitMemory(dir, input.baseVersion, { content: input.content, source: input.source, ...(note ? { note } : {}) }).then(async (r) => (await this.#touch(dir, m), r)),
    );
  }
  restoreMemory(id: string, version: number, baseVersion: number): Promise<MemoryVersion> {
    return this.#with(id, async (dir, m) => {
      const old = (Number.isInteger(version) && version > 0 ? await this.#memVersion(dir, version) : null) ?? notFound();
      const r = await this.#commitMemory(dir, baseVersion, { content: old.content, source: 'restore', restoredFrom: version });
      await this.#touch(dir, m);
      return r;
    });
  }

  // ---- history (generated prompts; never read back into context or memory) ----
  async #history(dir: string): Promise<HistoryEntry[]> {
    const out: HistoryEntry[] = [];
    for (const n of await readdir(join(dir, 'history')).catch(() => [] as string[])) {
      if (!n.endsWith('.json') || !isId(n.slice(0, -5))) continue;
      const h = await this.#read(join(dir, 'history', n), okHistory);
      if (h) out.push(h);
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }
  listHistory(id: string): Promise<HistoryMeta[]> {
    return this.#with(id, async (dir) => (await this.#history(dir)).map(({ prompt, notes, ...rest }) => (void notes, { ...rest, promptChars: prompt.length })));
  }
  getHistory(id: string, entryId: string): Promise<HistoryEntry> {
    if (!isId(entryId)) return Promise.reject(new AppError('NOT_FOUND', 'Not found.'));
    return this.#with(id, async (dir) => (await this.#read(join(dir, 'history', `${entryId}.json`), okHistory)) ?? notFound());
  }
  deleteHistory(id: string, entryId: string): Promise<void> {
    if (!isId(entryId)) return Promise.reject(new AppError('NOT_FOUND', 'Not found.'));
    return this.#with(id, async (dir) => {
      try {
        await unlink(join(dir, 'history', `${entryId}.json`));
      } catch {
        return notFound();
      }
    });
  }
  // Checked BEFORE a generation is reserved, so a paid result can always be stored.
  ensureHistoryRoom(id: string): Promise<void> {
    return this.#with(id, async (dir) => {
      if ((await this.#count(dir, 'history')) >= PROJECT_LIMITS.historyEntries) {
        throw new AppError('LIMIT_EXCEEDED', `Project history is full (${PROJECT_LIMITS.historyEntries} entries). Delete entries you no longer need before generating more.`);
      }
      await this.#room(dir, HISTORY_RESERVE_BYTES);
    });
  }
  addHistory(id: string, e: Omit<HistoryEntry, 'id' | 'createdAt'>): Promise<HistoryEntry> {
    return this.#with(id, async (dir) => {
      if ((await this.#count(dir, 'history')) >= PROJECT_LIMITS.historyEntries) throw new AppError('LIMIT_EXCEEDED', 'Project history is full.');
      const entry: HistoryEntry = { id: randomUUID(), createdAt: this.#iso(), ...e };
      await this.#put(dir, join('history', `${entry.id}.json`), entry);
      return entry;
    });
  }

  // One consistent read of everything a generation needs, under the project's lock.
  contextInputs(id: string): Promise<ContextInputs> {
    return this.#with(id, async (dir, m) => {
      const top = (await this.#versions(dir))[0] ?? 0;
      return {
        project: await this.#summary(id, dir, m),
        instructions: await this.#instructions(dir),
        memory: top === 0 ? null : (await this.#memVersion(dir, top)) ?? corrupt(),
        knowledge: await this.#knowledge(dir),
      };
    });
  }
}
