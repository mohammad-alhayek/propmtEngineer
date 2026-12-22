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
  | 'analyze';

export interface RouteDef {
  id: RouteId;
  method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  path: string;
  class: 'local' | 'external';
}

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
];

export type Match =
  | { kind: 'route'; route: RouteDef }
  | { kind: 'wrong-method'; allow: string[] }
  | { kind: 'none' };

export function matchRoute(method: string, path: string): Match {
  const samePath = ROUTES.filter((r) => r.path === path);
  if (samePath.length === 0) return { kind: 'none' };
  const hit = samePath.find((r) => r.method === method);
  if (hit) return { kind: 'route', route: hit };
  return { kind: 'wrong-method', allow: samePath.map((r) => r.method) };
}

export const isMutating = (method: string) => method !== 'GET' && method !== 'HEAD';
