// One table drives method/endpoint validation, the per-route security class and logging.
// `external` routes may call Gemini; they are the only ones that can ever spend budget.
export type RouteId =
  | 'health'
  | 'key.status'
  | 'key.put'
  | 'key.delete'
  | 'key.test'
  | 'models'
  | 'usage.get'
  | 'usage.settings'
  | 'usage.reset'
  | 'generate'
  | 'analyze'
  | 'compare.evaluate'
  | 'compare.run'
  | 'projects.list'
  | 'projects.create'
  | 'projects.get'
  | 'projects.update'
  | 'projects.delete'
  | 'instructions.get'
  | 'instructions.put'
  | 'knowledge.list'
  | 'knowledge.add'
  | 'knowledge.get'
  | 'knowledge.put'
  | 'knowledge.delete'
  | 'context.preview'
  | 'project.generate'
  | 'history.list'
  | 'history.get'
  | 'history.delete'
  | 'memory.get'
  | 'memory.versions'
  | 'memory.version'
  | 'memory.summarize'
  | 'memory.apply'
  | 'memory.restore';

export interface RouteDef {
  id: RouteId;
  method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  class: 'local' | 'external';
  /** Carries a large text field (knowledge, memory, report): uses the larger body limit. */
  large?: boolean;
}

// Segments starting with ':' match any single non-empty segment; the handler validates the value.
export const LARGE_BODY_BYTES = 512 * 1024;

export const ROUTES: readonly RouteDef[] = [
  { id: 'health', method: 'GET', path: '/api/health', class: 'local' },
  { id: 'key.status', method: 'GET', path: '/api/key/status', class: 'local' },
  { id: 'key.put', method: 'PUT', path: '/api/key', class: 'local' },
  { id: 'key.delete', method: 'DELETE', path: '/api/key', class: 'local' },
  { id: 'key.test', method: 'POST', path: '/api/key/test', class: 'external' },
  { id: 'models', method: 'GET', path: '/api/models', class: 'local' },
  { id: 'usage.get', method: 'GET', path: '/api/usage', class: 'local' },
  { id: 'usage.settings', method: 'PUT', path: '/api/usage/settings', class: 'local' },
  { id: 'usage.reset', method: 'POST', path: '/api/usage/reset', class: 'local' },
  { id: 'generate', method: 'POST', path: '/api/generate', class: 'external' },
  { id: 'analyze', method: 'POST', path: '/api/analyze', class: 'external' },
  { id: 'compare.evaluate', method: 'POST', path: '/api/compare/evaluate', class: 'external', large: true },
  { id: 'compare.run', method: 'POST', path: '/api/compare/run', class: 'external', large: true },
  { id: 'projects.list', method: 'GET', path: '/api/projects', class: 'local' },
  { id: 'projects.create', method: 'POST', path: '/api/projects', class: 'local' },
  { id: 'projects.get', method: 'GET', path: '/api/projects/:id', class: 'local' },
  { id: 'projects.update', method: 'PATCH', path: '/api/projects/:id', class: 'local' },
  { id: 'projects.delete', method: 'DELETE', path: '/api/projects/:id', class: 'local' },
  { id: 'instructions.get', method: 'GET', path: '/api/projects/:id/instructions', class: 'local' },
  { id: 'instructions.put', method: 'PUT', path: '/api/projects/:id/instructions', class: 'local', large: true },
  { id: 'knowledge.list', method: 'GET', path: '/api/projects/:id/knowledge', class: 'local' },
  { id: 'knowledge.add', method: 'POST', path: '/api/projects/:id/knowledge', class: 'local', large: true },
  { id: 'knowledge.get', method: 'GET', path: '/api/projects/:id/knowledge/:fileId', class: 'local' },
  { id: 'knowledge.put', method: 'PUT', path: '/api/projects/:id/knowledge/:fileId', class: 'local', large: true },
  { id: 'knowledge.delete', method: 'DELETE', path: '/api/projects/:id/knowledge/:fileId', class: 'local' },
  { id: 'context.preview', method: 'POST', path: '/api/projects/:id/context/preview', class: 'local' },
  { id: 'project.generate', method: 'POST', path: '/api/projects/:id/generate-prompt', class: 'external' },
  { id: 'history.list', method: 'GET', path: '/api/projects/:id/history', class: 'local' },
  { id: 'history.get', method: 'GET', path: '/api/projects/:id/history/:entryId', class: 'local' },
  { id: 'history.delete', method: 'DELETE', path: '/api/projects/:id/history/:entryId', class: 'local' },
  { id: 'memory.get', method: 'GET', path: '/api/projects/:id/memory', class: 'local' },
  { id: 'memory.versions', method: 'GET', path: '/api/projects/:id/memory/versions', class: 'local' },
  { id: 'memory.version', method: 'GET', path: '/api/projects/:id/memory/versions/:n', class: 'local' },
  { id: 'memory.summarize', method: 'POST', path: '/api/projects/:id/memory/summarize', class: 'external', large: true },
  { id: 'memory.apply', method: 'POST', path: '/api/projects/:id/memory/apply', class: 'local', large: true },
  { id: 'memory.restore', method: 'POST', path: '/api/projects/:id/memory/restore', class: 'local' },
];

const pathMatches = (pattern: string, path: string): boolean => {
  const p = pattern.split('/');
  const a = path.split('/');
  return p.length === a.length && p.every((seg, i) => (seg.startsWith(':') ? (a[i] ?? '') !== '' : seg === a[i]));
};

export type Match =
  | { kind: 'route'; route: RouteDef }
  | { kind: 'wrong-method'; allow: string[] }
  | { kind: 'none' };

export function matchRoute(method: string, path: string): Match {
  const samePath = ROUTES.filter((r) => pathMatches(r.path, path));
  if (samePath.length === 0) return { kind: 'none' };
  const hit = samePath.find((r) => r.method === method);
  if (hit) return { kind: 'route', route: hit };
  return { kind: 'wrong-method', allow: samePath.map((r) => r.method) };
}

export const isMutating = (method: string) => method !== 'GET' && method !== 'HEAD';
