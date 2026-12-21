import express from 'express';
import { APP_NAME, DEFAULT_SERVER_PORT, LOOPBACK_HOST } from '@promptforge/shared';
import type { ApiResult, HealthInfo } from '@promptforge/shared';

// Phase 1 skeleton: loopback-only bind and a local health route.
// Host/Origin checks, size limits, the logger, error handling, server tests and all
// Gemini routes arrive in Phase 2.
// The port is deliberately not overridable by environment: the Vite proxy targets the
// same shared constant, and a silent mismatch would break the client.
const app = express();
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  const body: ApiResult<HealthInfo> = { ok: true, data: { name: APP_NAME, status: 'ok' } };
  res.json(body);
});

app.listen(DEFAULT_SERVER_PORT, LOOPBACK_HOST, () => {
  console.log(`[server] ${APP_NAME} API listening on http://${LOOPBACK_HOST}:${DEFAULT_SERVER_PORT}`);
});
