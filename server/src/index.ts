import { fileURLToPath } from 'node:url';
import { APP_NAME, DEFAULT_SERVER_PORT, LOOPBACK_HOST } from '@promptforge/shared';
import { createApp } from './app.js';
import { createGeminiGateway } from './gateway.js';
import { KeyStore } from './keyStore.js';
import { createLogger } from './logger.js';
import { loadRegistry } from './models.js';
import { DEFAULT_DEADLINE_MS, Orchestrator } from './orchestrator.js';
import { ProjectStore } from './projects/store.js';
import { UsageStore } from './usageStore.js';

// The port is deliberately not overridable by environment: the Vite proxy targets the
// same shared constant, and a silent mismatch would break the client.
const logger = createLogger();
const registry = loadRegistry(); // throws on an invalid models.json: fail at startup, not at first use
const usage = await UsageStore.open({ dir: fileURLToPath(new URL('../data', import.meta.url)), logger });
const projects = await ProjectStore.open({ dir: fileURLToPath(new URL('../data/projects', import.meta.url)) });
const keys = new KeyStore();
const gateway = createGeminiGateway({ apiVersion: registry.apiVersion, deadlineMs: DEFAULT_DEADLINE_MS });
const orchestrator = new Orchestrator({ registry, keys, usage, gateway, projects, deadlineMs: DEFAULT_DEADLINE_MS });
const app = createApp({ registry, keys, usage, orchestrator, projects, logger });

const server = app.listen(DEFAULT_SERVER_PORT, LOOPBACK_HOST, () => {
  logger.event(`${APP_NAME} API listening on http://${LOOPBACK_HOST}:${DEFAULT_SERVER_PORT} (usage: ${usage.state})`);
});
server.on('error', (e: NodeJS.ErrnoException) => {
  logger.event(e.code === 'EADDRINUSE' ? `port ${DEFAULT_SERVER_PORT} is already in use` : `failed to start (${e.code ?? 'error'})`);
  process.exit(1);
});

let stopping = false;
const shutdown = (): void => {
  if (stopping) return;
  stopping = true;
  logger.event('shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref(); // do not wait on a hung provider call
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', () => logger.event('unhandled rejection'));
