import { PROJECT_LIMITS } from '@promptforge/shared';
import type { ContextPreviewRequest, GenerateProjectRequest, MemorySource, SummarizeMemoryRequest } from '@promptforge/shared';
import { ValidationError, validateRequestId } from '../validate.js';
import type { Registry } from '../models.js';
import { AppError } from '../errors.js';
import { scanSecrets } from './secrets.js';

const fail = (m: string): never => {
  throw new ValidationError(m);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
function onlyKeys(o: Record<string, unknown>, allowed: string[], where: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(`${where}: unknown field "${k}".`);
}
const obj = (v: unknown, keys: string[]): Record<string, unknown> => {
  if (!isObj(v)) return fail('Request body must be a JSON object.');
  onlyKeys(v, keys, 'request');
  return v;
};
const str = (v: unknown, name: string): string => (typeof v === 'string' ? v : fail(`${name} must be a string.`));
const bool = (v: unknown, name: string): boolean => (typeof v === 'boolean' ? v : fail(`${name} must be true or false.`));
const rev = (v: unknown, name: string): number => (isInt(v) && v >= 0 ? v : fail(`${name} must be a non-negative integer.`));

// Free text that is sent to Gemini must not carry secrets either.
function sentText(v: unknown, name: string, max: number): string {
  const t = str(v, name);
  if (t.trim() === '') return fail(`${name} must not be empty.`);
  if (t.length > max) throw new AppError('LIMIT_EXCEEDED', `${name} is over the ${max.toLocaleString('en-US')} character limit.`);
  if (scanSecrets(t)) throw new AppError('SECRET_DETECTED', `${name} looks like it contains a secret (key or token). Remove it before sending.`);
  return t;
}

export const validateCreateProject = (b: unknown): string => str(obj(b, ['name'])['name'], 'name');

export function validateUpdateProject(b: unknown): { name?: string; contextBudgetTokens?: number; baseRevision: number } {
  const o = obj(b, ['name', 'contextBudgetTokens', 'baseRevision']);
  const out: { name?: string; contextBudgetTokens?: number; baseRevision: number } = { baseRevision: rev(o['baseRevision'], 'baseRevision') };
  if (o['name'] !== undefined) out.name = str(o['name'], 'name');
  if (o['contextBudgetTokens'] !== undefined) out.contextBudgetTokens = isInt(o['contextBudgetTokens']) ? o['contextBudgetTokens'] : fail('contextBudgetTokens must be an integer.');
  if (out.name === undefined && out.contextBudgetTokens === undefined) fail('Nothing to change.');
  return out;
}

export function validateInstructionsPut(b: unknown): { content: string; baseRevision: number } {
  const o = obj(b, ['content', 'baseRevision']);
  return { content: str(o['content'], 'content'), baseRevision: rev(o['baseRevision'], 'baseRevision') };
}

export function validateKnowledgeAdd(b: unknown): { name: string; content: string; alwaysInclude: boolean } {
  const o = obj(b, ['name', 'content', 'alwaysInclude']);
  return { name: str(o['name'], 'name'), content: str(o['content'], 'content'), alwaysInclude: o['alwaysInclude'] === undefined ? false : bool(o['alwaysInclude'], 'alwaysInclude') };
}

export function validateKnowledgePut(b: unknown): { name?: string; content?: string; alwaysInclude?: boolean; baseRevision: number } {
  const o = obj(b, ['name', 'content', 'alwaysInclude', 'baseRevision']);
  const out: { name?: string; content?: string; alwaysInclude?: boolean; baseRevision: number } = { baseRevision: rev(o['baseRevision'], 'baseRevision') };
  if (o['name'] !== undefined) out.name = str(o['name'], 'name');
  if (o['content'] !== undefined) out.content = str(o['content'], 'content');
  if (o['alwaysInclude'] !== undefined) out.alwaysInclude = bool(o['alwaysInclude'], 'alwaysInclude');
  if (out.name === undefined && out.content === undefined && out.alwaysInclude === undefined) fail('Nothing to change.');
  return out;
}

function ids(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > PROJECT_LIMITS.knowledgeFiles || v.some((x) => typeof x !== 'string' || x.length > 64)) return fail('knowledgeIds must be an array of file ids.');
  return [...new Set(v as string[])];
}

export function validatePreview(b: unknown): ContextPreviewRequest {
  const o = obj(b, ['task', 'knowledgeIds']);
  return { task: sentText(o['task'], 'task', PROJECT_LIMITS.taskChars), knowledgeIds: ids(o['knowledgeIds']) };
}

export function validateGenerateProject(b: unknown, registry: Registry): GenerateProjectRequest {
  const o = obj(b, ['requestId', 'model', 'task', 'knowledgeIds', 'acceptedSnapshot']);
  const model = typeof o['model'] === 'string' ? registry.get(o['model']) : undefined;
  if (!model) return fail('Unknown model.');
  const snap = o['acceptedSnapshot'];
  if (snap !== undefined && (typeof snap !== 'string' || !/^[0-9a-f]{64}$/.test(snap))) return fail('acceptedSnapshot must be a snapshot id.');
  return {
    requestId: validateRequestId(o['requestId']),
    model: model.id,
    task: sentText(o['task'], 'task', PROJECT_LIMITS.taskChars),
    knowledgeIds: ids(o['knowledgeIds']),
    ...(snap !== undefined ? { acceptedSnapshot: snap as string } : {}),
  };
}

export function validateSummarize(b: unknown, registry: Registry): SummarizeMemoryRequest {
  const o = obj(b, ['requestId', 'model', 'report', 'baseVersion']);
  const model = typeof o['model'] === 'string' ? registry.get(o['model']) : undefined;
  if (!model) return fail('Unknown model.');
  return { requestId: validateRequestId(o['requestId']), model: model.id, report: sentText(o['report'], 'report', PROJECT_LIMITS.reportChars), baseVersion: rev(o['baseVersion'], 'baseVersion') };
}

export function validateMemoryApply(b: unknown): { baseVersion: number; content: string; source: MemorySource; note?: string } {
  const o = obj(b, ['baseVersion', 'content', 'source', 'note']);
  const source = o['source'];
  if (source !== 'manual' && source !== 'report') return fail('source must be "manual" or "report".');
  return { baseVersion: rev(o['baseVersion'], 'baseVersion'), content: str(o['content'], 'content'), source, ...(o['note'] !== undefined ? { note: str(o['note'], 'note') } : {}) };
}

export function validateMemoryRestore(b: unknown): { version: number; baseVersion: number } {
  const o = obj(b, ['version', 'baseVersion']);
  return { version: rev(o['version'], 'version'), baseVersion: rev(o['baseVersion'], 'baseVersion') };
}
