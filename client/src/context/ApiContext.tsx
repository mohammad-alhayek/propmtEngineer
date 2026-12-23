import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AnalysisResult, AnalyzeRequest, CompareEvaluationRequest, CompareEvaluationResult, CompareRunRequest, CompareRunResult, GenerateProjectRequest, GenerateRequest, ProjectGenerateResult, SummarizeMemoryRequest, SummarizeMemoryResult, GenerateResult, ModelsInfo, UsageSettings, UsageSummary } from '@promptforge/shared';
import { api, type ClientResult } from '../api/client';
import type { ShownError } from '../lib/errors';

export type ConnectionTest = { ok: true; model: string } | { ok: false; error: ShownError };

interface ApiState {
  /** null until the first local status read completes. */
  keyConfigured: boolean | null;
  /** false when the local server could not be reached. */
  serverReachable: boolean | null;
  models: ModelsInfo | null;
  usage: UsageSummary | null;
  /** Result of the last explicit connection test for the current key; null if none. */
  lastTest: ConnectionTest | null;
  /** true while a connection test is in flight; a second one cannot start. */
  testing: boolean;
  refresh: () => Promise<void>;
  saveKey: (key: string) => Promise<ClientResult<unknown>>;
  removeKey: () => Promise<ClientResult<unknown>>;
  testConnection: (model?: string) => Promise<void>;
  saveSettings: (s: Partial<UsageSettings>) => Promise<ClientResult<unknown>>;
  resetUsage: () => Promise<ClientResult<unknown>>;
  analyze: (req: AnalyzeRequest) => Promise<ClientResult<AnalysisResult>>;
  generate: (req: GenerateRequest) => Promise<ClientResult<GenerateResult>>;
  generateProjectPrompt: (projectId: string, req: GenerateProjectRequest) => Promise<ClientResult<ProjectGenerateResult>>;
  summarizeMemory: (projectId: string, req: SummarizeMemoryRequest) => Promise<ClientResult<SummarizeMemoryResult>>;
  compareEvaluate: (req: CompareEvaluationRequest) => Promise<ClientResult<CompareEvaluationResult>>;
  compareRun: (req: CompareRunRequest) => Promise<ClientResult<CompareRunResult>>;
}

const Ctx = createContext<ApiState | null>(null);

export function useApi(): ApiState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApi must be used inside <ApiProvider>');
  return v;
}

// On mount this reads LOCAL state only (key status, model list, usage). It never calls Gemini:
// the two external actions, testConnection and generate, run only from explicit button handlers.
export function ApiProvider({ children }: { children: ReactNode }) {
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const [models, setModels] = useState<ModelsInfo | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [lastTest, setLastTest] = useState<ConnectionTest | null>(null);
  const [testing, setTesting] = useState(false);
  const mounted = useRef(true);
  const testLock = useRef(false);
  // Advances whenever the stored key changes, so a result for an earlier key is discarded.
  const keyEpoch = useRef(0);

  const refreshUsage = useCallback(async () => {
    const r = await api.getUsage();
    if (mounted.current && r.ok) setUsage(r.data);
  }, []);

  const refresh = useCallback(async () => {
    const [k, m, u] = await Promise.all([api.getKeyStatus(), api.getModels(), api.getUsage()]);
    if (!mounted.current) return;
    setServerReachable(k.ok || k.error.code !== 'UNREACHABLE');
    if (k.ok) {
      setKeyConfigured(k.data.configured);
      if (!k.data.configured) {
        keyEpoch.current++; // e.g. the server restarted and forgot the key
        setLastTest(null);
      }
    }
    if (m.ok) setModels(m.data);
    if (u.ok) setUsage(u.data);
  }, []);

  useEffect(() => {
    mounted.current = true;
    // Deferred so the state updates happen in a callback, not synchronously in the effect body.
    const t = setTimeout(() => void refresh(), 0);
    return () => {
      clearTimeout(t);
      mounted.current = false;
    };
  }, [refresh]);

  const value = useMemo<ApiState>(
    () => ({
      keyConfigured,
      serverReachable,
      models,
      usage,
      lastTest,
      testing,
      refresh,
      async saveKey(key) {
        const r = await api.putKey(key);
        if (r.ok) {
          keyEpoch.current++;
          setKeyConfigured(true);
          setLastTest(null); // a new key has not been verified
        }
        return r;
      },
      async removeKey() {
        const r = await api.deleteKey();
        if (r.ok) {
          keyEpoch.current++;
          setKeyConfigured(false);
          setLastTest(null);
        }
        return r;
      },
      async testConnection(model) {
        if (testLock.current) return;
        testLock.current = true;
        setTesting(true);
        setLastTest(null); // an earlier verdict says nothing about this attempt
        const epoch = keyEpoch.current;
        try {
          const r = await api.testKey(model);
          if (epoch !== keyEpoch.current || !mounted.current) return;
          // Success only when the server says the provider was reached.
          if (r.ok && r.data.reachable === true) setLastTest({ ok: true, model: r.data.model });
          else setLastTest({ ok: false, error: r.ok ? { code: 'INTERNAL', message: 'Unexpected server error.' } : r.error });
        } finally {
          testLock.current = false;
          setTesting(false);
          void refreshUsage();
        }
      },
      async saveSettings(s) {
        const r = await api.putSettings(s);
        if (r.ok) setUsage(r.data);
        return r;
      },
      async resetUsage() {
        const r = await api.resetUsage();
        if (r.ok) setUsage(r.data);
        return r;
      },
      async analyze(req) {
        const r = await api.analyze(req);
        await refreshUsage();
        return r;
      },
      async generate(req) {
        const r = await api.generate(req);
        await refreshUsage();
        return r;
      },
      async generateProjectPrompt(projectId, req) {
        const r = await api.generatePrompt(projectId, req);
        await refreshUsage();
        return r;
      },
      async compareEvaluate(req) {
        const r = await api.compareEvaluate(req);
        await refreshUsage();
        return r;
      },
      async compareRun(req) {
        const r = await api.compareRun(req);
        await refreshUsage();
        return r;
      },
      async summarizeMemory(projectId, req) {
        const r = await api.summarizeMemory(projectId, req);
        await refreshUsage();
        return r;
      },
    }),
    [keyConfigured, serverReachable, models, usage, lastTest, testing, refresh, refreshUsage],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
