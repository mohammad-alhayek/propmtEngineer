import express from 'express';
import type { ErrorRequestHandler, Request, Response } from 'express';
import { APP_NAME, LIMITS } from '@promptforge/shared';
import type { ApiResult, HealthInfo } from '@promptforge/shared';
import { AppError } from './errors.js';
import type { KeyStore } from './keyStore.js';
import type { Logger } from './logger.js';
import type { Registry } from './models.js';
import type { Orchestrator } from './orchestrator.js';
import { mountProjectRoutes } from './projects/routes.js';
import type { ProjectStore } from './projects/store.js';
import { LARGE_BODY_BYTES } from './routes.js';
import type { RouteDef } from './routes.js';
import { defaultAllowedOrigins, sendError, securityMiddleware } from './security.js';
import type { UsageStore } from './usageStore.js';
import { ValidationError, validateApiKey, validateConfirm, validateSettingsPatch } from './validate.js';

export interface AppDeps {
  registry: Registry;
  keys: KeyStore;
  usage: UsageStore;
  orchestrator: Orchestrator;
  projects: ProjectStore;
  logger: Logger;
  allowedOrigins?: string[];
}

const ok = <T>(res: Response, data: T): void => {
  const body: ApiResult<T> = { ok: true, data };
  res.json(body);
};

function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ValidationError) throw new AppError('INVALID_INPUT', e.message);
    throw e;
  }
}

export function createApp(deps: AppDeps): express.Express {
  const { registry, keys, usage, orchestrator, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');

  app.use(securityMiddleware({ allowedOrigins: deps.allowedOrigins ?? defaultAllowedOrigins(), logger }));
  // Routes marked `large` (knowledge, memory, report) carry long text and use the larger limit.
  const jsonSmall = express.json({ limit: LIMITS.requestBodyBytes, strict: true });
  const jsonLarge = express.json({ limit: LARGE_BODY_BYTES, strict: true });
  app.use((req, res, next) => ((res.locals['route'] as RouteDef | undefined)?.large ? jsonLarge : jsonSmall)(req, res, next));

  app.get('/api/health', (_req, res) => {
    const data: HealthInfo = { name: APP_NAME, status: 'ok' };
    ok(res, data);
  });
  app.get('/api/key/status', (_req, res) => ok(res, { configured: keys.configured }));
  app.put('/api/key', (req: Request, res) => {
    keys.set(guard(() => validateApiKey(req.body)));
    ok(res, { configured: true });
  });
  app.delete('/api/key', (_req, res) => {
    keys.clear();
    ok(res, { configured: false });
  });
  app.post('/api/key/test', async (req, res) => ok(res, await orchestrator.keyTest(req.body)));
  app.get('/api/models', (_req, res) => ok(res, registry.toPublic()));
  app.get('/api/usage', (_req, res) => ok(res, orchestrator.usageSummary()));
  app.put('/api/usage/settings', async (req, res) => {
    const patch = guard(() => validateSettingsPatch(req.body));
    await usage.updateSettings(patch);
    ok(res, orchestrator.usageSummary());
  });
  app.post('/api/usage/reset', async (req, res) => {
    guard(() => validateConfirm(req.body));
    await orchestrator.resetUsage();
    ok(res, orchestrator.usageSummary());
  });
  app.post('/api/analyze', async (req, res) => ok(res, await orchestrator.analyze(req.body)));
  app.post('/api/generate', async (req, res) => ok(res, await orchestrator.generate(req.body)));
  app.post('/api/compare/evaluate', async (req, res) => ok(res, await orchestrator.compareEvaluate(req.body)));
  app.post('/api/compare/run', async (req, res) => ok(res, await orchestrator.compareRun(req.body)));
  mountProjectRoutes(app, deps.projects, orchestrator);

  // Error responses are fixed strings: nothing from the request or the provider is echoed.
  const onError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
    void next; // Express identifies error handlers by their four-argument signature
    if (res.headersSent) return;
    if (err instanceof AppError) return sendError(res, err.code, err.message, err.reason);
    const type = (err as { type?: string } | null)?.type;
    if (type === 'entity.too.large') return sendError(res, 'PAYLOAD_TOO_LARGE', 'Request body too large.');
    if (type === 'entity.parse.failed' || type === 'encoding.unsupported' || type === 'charset.unsupported') {
      return sendError(res, 'INVALID_INPUT', 'Request body is not valid JSON.');
    }
    logger.event('unhandled route error');
    sendError(res, 'INTERNAL', 'Unexpected server error.');
  };
  app.use(onError);
  return app;
}
