import type { Express, Request, Response } from 'express';
import type { ApiResult } from '@promptforge/shared';
import { AppError } from '../errors.js';
import type { Orchestrator } from '../orchestrator.js';
import { ValidationError } from '../validate.js';
import { assemble, buildContext } from './context.js';
import type { ProjectStore } from './store.js';
import { isId } from './store.js';
import * as v from './validate.js';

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
const param = (req: Request, name: string): string => {
  const p = req.params[name];
  return typeof p === 'string' ? p : '';
};
const pid = (req: Request): string => {
  const id = param(req, 'id');
  if (!isId(id)) throw new AppError('NOT_FOUND', 'Not found.');
  return id;
};

// Local project routes never call the provider. Only generate-prompt and memory/summarize are external.
export function mountProjectRoutes(app: Express, projects: ProjectStore, orchestrator: Orchestrator): void {
  app.get('/api/projects', async (_req, res) => ok(res, await projects.list()));
  app.post('/api/projects', async (req, res) => ok(res, await projects.create(guard(() => v.validateCreateProject(req.body)))));
  app.get('/api/projects/:id', async (req, res) => ok(res, await projects.get(pid(req))));
  app.patch('/api/projects/:id', async (req, res) => ok(res, await projects.update(pid(req), guard(() => v.validateUpdateProject(req.body)))));
  app.delete('/api/projects/:id', async (req, res) => {
    const confirm = req.query['confirm'];
    await projects.remove(pid(req), typeof confirm === 'string' ? confirm : '');
    ok(res, { deleted: true });
  });

  app.get('/api/projects/:id/instructions', async (req, res) => ok(res, await projects.getInstructions(pid(req))));
  app.put('/api/projects/:id/instructions', async (req, res) => {
    const b = guard(() => v.validateInstructionsPut(req.body));
    ok(res, await projects.setInstructions(pid(req), b.content, b.baseRevision));
  });

  app.get('/api/projects/:id/knowledge', async (req, res) => ok(res, await projects.listKnowledge(pid(req))));
  app.post('/api/projects/:id/knowledge', async (req, res) => ok(res, await projects.addKnowledge(pid(req), guard(() => v.validateKnowledgeAdd(req.body)))));
  app.get('/api/projects/:id/knowledge/:fileId', async (req, res) => ok(res, await projects.getKnowledge(pid(req), param(req, 'fileId'))));
  app.put('/api/projects/:id/knowledge/:fileId', async (req, res) => ok(res, await projects.updateKnowledge(pid(req), param(req, 'fileId'), guard(() => v.validateKnowledgePut(req.body)))));
  app.delete('/api/projects/:id/knowledge/:fileId', async (req, res) => {
    await projects.deleteKnowledge(pid(req), param(req, 'fileId'));
    ok(res, { deleted: true });
  });

  // Local only: assembles and measures the context, never contacts the provider.
  app.post('/api/projects/:id/context/preview', async (req, res) => {
    const b = guard(() => v.validatePreview(req.body));
    const inputs = await projects.contextInputs(pid(req));
    if (inputs.instructions.revision === 0) throw new AppError('PROJECT_INCOMPLETE', 'Set the project instructions before generating prompts.');
    const build = buildContext(inputs, b.task, b.knowledgeIds);
    ok(res, { plan: build.plan, text: assemble(build.sections, { nonce: 'PREVIEW' }) });
  });
  app.post('/api/projects/:id/generate-prompt', async (req, res) => ok(res, await orchestrator.projectGenerate(pid(req), req.body)));

  app.get('/api/projects/:id/history', async (req, res) => ok(res, await projects.listHistory(pid(req))));
  app.get('/api/projects/:id/history/:entryId', async (req, res) => ok(res, await projects.getHistory(pid(req), param(req, 'entryId'))));
  app.delete('/api/projects/:id/history/:entryId', async (req, res) => {
    await projects.deleteHistory(pid(req), param(req, 'entryId'));
    ok(res, { deleted: true });
  });

  app.get('/api/projects/:id/memory', async (req, res) => ok(res, await projects.getMemory(pid(req))));
  app.get('/api/projects/:id/memory/versions', async (req, res) => ok(res, await projects.listMemoryVersions(pid(req))));
  app.get('/api/projects/:id/memory/versions/:n', async (req, res) => {
    const n = param(req, 'n');
    ok(res, await projects.getMemoryVersion(pid(req), /^\d{1,9}$/.test(n) ? Number(n) : 0));
  });
  app.post('/api/projects/:id/memory/summarize', async (req, res) => ok(res, await orchestrator.summarizeMemory(pid(req), req.body)));
  app.post('/api/projects/:id/memory/apply', async (req, res) => ok(res, await projects.applyMemory(pid(req), guard(() => v.validateMemoryApply(req.body)))));
  app.post('/api/projects/:id/memory/restore', async (req, res) => {
    const b = guard(() => v.validateMemoryRestore(req.body));
    ok(res, await projects.restoreMemory(pid(req), b.version, b.baseVersion));
  });
}
