# PromptForge — Architecture

Product requirements live in [PRD.md](PRD.md); this file covers *how*. Phases: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Overview

npm-workspaces monorepo. The browser never talks to Gemini.

```
Browser (React SPA) ──/api (Vite proxy)──► Express @127.0.0.1 ──► Gemini (@google/genai)
  LocalStorage: prompts, runs, comparisons,    Memory: API key, in-flight locks
  UI settings                                  File: server/data/usage.json (budgets only)
```

State: React Context + local state; no state library.

## Workspaces

```
client/   React + TS + Vite + Tailwind + React Router
server/   Node + Express + TS; routes/, services/, middleware/, config/models.json, data/ (git-ignored)
shared/   @promptforge/shared — types, error codes, constants. No runtime deps.
```

Validation is hand-written, typed against `shared/` (no zod unless approved later).

## Shared contracts (summary)

```ts
ApiResult<T> = {ok:true,data:T} | {ok:false,error:{code,message}}
// codes: BUDGET_EXCEEDED, BUSY, NO_KEY, PROVIDER_ERROR, PROVIDER_TIMEOUT, INVALID_INPUT, USAGE_FILE_CORRUPT,
//        USAGE_UNRELIABLE, IDEMPOTENCY_CONFLICT, FORBIDDEN, NOT_FOUND, METHOD_NOT_ALLOWED,
//        PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE, INTERNAL

PromptInput { systemPrompt?: string, userPrompt: string }
ThinkingConfig = {mode:'off'} | {mode:'level', level} | {mode:'budget', budgetTokens}   // discriminated union, validated against model capabilities
ModelConfig { model, temperature, topP, maxOutputTokens, thinking?: ThinkingConfig }
Metrics { latencyMs, promptTokens|null, outputTokens|null, thinkingTokens|null,
          cachedTokens|null, totalTokens|null, estimatedCostUsd|null, costBreakdown? }
RunResult { id, input: PromptInput, config, responseText, metrics, createdAt }
BuilderFields { role, task, context, requirements, constraints, outputFormat, examples, tone }
SavedPrompt { id, title, prompt: PromptInput, fields?, category, tags[], favorite, createdAt, updatedAt, lastRun? }
RunAttempt { id, status:'success'|'failed', result?, error?, startedAt, order }
PromptSide { label, prompt: PromptInput, attempts: RunAttempt[] }
Comparison { id, mode:'quick'|'benchmark', runsPerPrompt:1|3|5, sharedConfig,
             sides:[PromptSide,PromptSide], status:'complete'|'partial'|'failed',
             aggregates?: per side, per metric {n, min, median, avg, max}, checks?: per side local validation results,
             evaluation?, createdAt }
```

Cost: `(prompt − cached)·inRate + cached·cachedRate + (output + thinking)·outRate`. `totalTokens` is provider-reported only, never summed locally. Missing input ⇒ affected value `null` ⇒ UI `N/A`. Cached tokens are treated as a subset of prompt tokens; this is pinned by a unit test.

## API

| Endpoint | Class | Notes |
|---|---|---|
| `GET /api/key/status`, `GET /api/models`, `GET /api/usage` | local | No external call. |
| `PUT /api/key`, `DELETE /api/key` | local | Key kept in memory only. |
| `POST /api/usage/reset` | local | Requires explicit confirm flag; only path out of corrupt state. |
| `PUT /api/usage/settings` | local | Budgets, default max output tokens. |
| `POST /api/key/test` | external | Non-generation check (e.g. model metadata lookup) preferred; if unsupported, a minimal generation call counted against the generation budget. |
| `POST /api/generate` | external, generation | Playground run (optional execution tool). |
| `POST /api/analyze` | external, generation | **Phase 4, primary feature.** One structured Gemini request that analyzes a prompt; see Prompt analysis. |
| `POST /api/compare` | external, generation | Runs one attempt at a time; see below. |
| `POST /api/enhance`, `POST /api/evaluate` | external, generation | Optional, explicit. |

The route table (`server/src/routes.ts`) drives method validation, the local/external class and request logging. `/api/generate` returns `ok:true` with `outcome` = completed | truncated | incomplete | blocked; a blocked result has empty text and a `blockReason`/`finishReason`, and is never a usable success. All external endpoints are tagged in code. A guard test fails if any is called on load/navigation.

## Prompt analysis (Phase 4, implemented)

The product's primary flow reuses the Phase 2 backend: key store, reserve-then-settle budgets, deadline, idempotency, sanitized errors, metrics and cost.

- **One request per analysis.** A single generateContent call returns structured JSON (analysis and optimized prompt together). No automatic retries, no second "fix-up" call.
- **Untrusted input.** The submitted prompt is passed as delimited data inside the user turn (never as the system instruction) with a fixed system instruction that says to evaluate, not obey, it. Output is parsed and validated by a hand-written validator; instructions inside the prompt must not change the schema, scores or behavior. A response that fails validation is shown as a failed analysis, not repaired with invented values.
- **Rubric.** Six sub-scores (clarity, context, specificity, constraints, task definition, output format), each 0–100 with a defined meaning per band, documented in code and shown in the UI. The overall score is computed locally from the sub-scores by fixed weights, not taken from the model. All scores are labelled subjective.
- **Optimized prompt.** Must preserve intent and add no requirements the user did not state; assumptions or missing information are listed as questions/recommendations instead.
- **Three kinds of numbers, kept apart:** subjective scores (model judgement); token estimates for the original and optimized prompt (local, "≈ approx.", not provider counts); the analysis request's usage, latency and estimated cost (provider-reported or measured, N/A when unavailable).
- Analysis counts against the generation budget; usage operation `analyze`. It shares the single in-flight lock with `/api/generate`. Request: `{requestId, prompt (≤20,000 chars), model}`. Provider call: documented `responseMimeType: application/json`, temperature 0.2 (omitted for models that ignore sampling), up to 8,192 output tokens, provider-default thinking. Blocked output returns `ok:true` with `outcome: blocked` and no analysis; output that fails the strict validator (exact keys, integer 0–100 scores, bounded lists; only one surrounding json fence tolerated) returns `ANALYSIS_INVALID`, is counted with its tokens, is stored for idempotent replay, and is never repaired or retried. Code: `server/src/analysis.ts`; rubric, weights and `computeOverallScore` in `shared/`.

## Budget & concurrency

- `server/data/usage.json` holds settings, pending reservations, and a per-day record: `generation` and `nonGeneration` counters, success/failure counts, token totals (prompt/output/thinking/cached/total), estimated-cost totals, usage by operation (generate, compare, enhance, evaluate, keyTest), and missing-metric counts per metric. It never stores API keys, prompts, or responses.
- Defaults: 30 generation and 5 non-generation requests per day; default max output tokens 1024. A stored settings triple equal to the previous defaults (30/20/2048) is treated as never edited and moved to the current defaults; any other stored values are kept. History is never touched.
- Writes: temp file + atomic rename, under one in-process mutex.
- **Reserve then settle.** Generation requests reserve before the provider call. Comparison reserves `2 × runsPerPrompt` up front, and is rejected whole if it does not fit. Refund only requests confirmed not to have reached the provider (e.g. local validation failure, connection refused before send); anything ambiguous stays counted. Reservations are persisted before the provider call; after a restart, unresolved reservations are conservatively counted as used.
- Idempotency: client `requestId`; duplicate → `BUSY` or the original result. One in-flight external request per action; UI also disables the control.
- **Corrupt file:** back it up (`usage.json.corrupt-<ts>`), then block all AI execution with `USAGE_FILE_CORRUPT` until the user explicitly approves a reset via `POST /api/usage/reset`. The blocked state is persisted (marker file `server/data/usage.blocked`) so it survives restarts until that reset.
- **Degraded state:** if usage cannot be persisted, the store becomes `degraded` and refuses all provider calls (`USAGE_UNRELIABLE`). Like `blocked`, it is left only through `POST /api/usage/reset` (never while requests are in flight). Fixing the disk alone does not re-enable calls.
- Idempotency: scope = operation + API-key generation + requestId; the request fingerprint (SHA-256) decides replay vs `IDEMPOTENCY_CONFLICT`. Limits: 50 entries, 10 min, 4 MB; in-flight entries are never evicted; outcomes (including failures) are stored once a provider call may have happened.
- Provider calls: application deadline 60 s (the SDK timeout and AbortSignal are only requests; they do not prove the provider stopped). After a deadline the reservation settles as ambiguous and the call is tracked as an orphan (max 2, then BUSY) until its promise really settles. Original note: fixed timeout (default 60 s, configurable) via `AbortSignal`; automatic retries disabled, including SDK retries where configurable (verify the option in Phase 2). Locks are released in `finally`. Ambiguous outcomes (timeout, drop after send) count against the budget.
- Day rollover uses the server's local date. Single server instance assumed.

## Comparison execution

- Shared config is identical and locked for A and B.
- Execution order alternates per run index (run 1: A→B, run 2: B→A, …) to spread warm-up/time-of-day bias; `order` is recorded per attempt.
- Statistics are computed per metric over valid (non-null, finite) samples, with `n` shown per metric; an empty sample gives `N/A`. Percentage difference is relative to A and is `N/A` when either value is missing or the baseline is 0. Attempts execute sequentially. A budget/auth error stops the benchmark and saves a `partial` result. Failed attempts are kept and shown; aggregates use successes only.

## Security

- Bind both the Express and Vite dev servers to `127.0.0.1`; reject non-loopback `remoteAddress`; validate `Host` (DNS-rebinding defense) and `Origin` against an allowlist on all `/api` routes, reads included.
- Mutating requests require `Content-Type: application/json` and header `X-PromptForge: 1`.
- `express.json({limit:'100kb'})`; range-validate temperature/topP/tokens/run counts; model must be in `models.json`; cap prompt length.
- Logger records method, path, status, duration, error code only — never bodies, headers, prompts, responses, or keys. Provider errors are sanitized.

## Model data (`server/config/models.json`)

Single source of model list, capabilities (thinking support/levels), and pricing, with `lastVerified`. Validated at startup. Unknown model or missing rate ⇒ cost `N/A`.

Verified against Google docs on 2026-12-21 (increment 2A; evidence per field in `models.json`). Registry: gemini-3.8-flash, gemini-3.6-flash, gemini-3.5-flash-lite, gemini-3.1-flash-lite (all stable); the gateway sets `apiVersion: v1beta`, `retryOptions.attempts = 1` and `automaticContinuation: false` (pinned by tests against @google/genai 3.12.0). Thinking control is enabled only for gemini-3.8-flash (low/medium/high); budget mode is rejected everywhere. Cost is null unless prompt, output, thinking and cached counts are all reported. Earlier provisional notes:
- Pricing is per 1M tokens; output price includes thinking tokens; only `gemini-3.1-pro-preview` has prompt-size tiers (≤/> 200k); `gemini-3.8-flash` and `gemini-3.6-flash` prices change on 2027-01-01.
- Thinking is configured via `thinking_level` (levels vary per model; "minimal" is near-off, not off). Only `gemini-2.5-flash-lite` defaults to off. No documented numeric budget for levels.
- **Unverified:** the fetched thinking page described the Interactions API, and the pricing page was truncated. In Phase 2, verify token metadata semantics (field names, whether output excludes thinking, cached as subset of prompt) and pricing units against the official `generateContent` documentation and `@google/genai` types. Mocked fixtures are not evidence of provider semantics. Until verified, affected fields stay `null` and costs `N/A`.

## Client storage

Phase 3 adds only `promptforge.savedPrompts` (versioned; saved by the Playground "Save to saved prompts" action; 3 MB guard; unreadable data is never overwritten). The Library UI, run cap and eviction arrive in Phase 6. The API key is never stored client-side.

Typed LocalStorage wrapper with schema version, ≈3 MB size guard, standalone-run cap of 20.

## Testing

Vitest + React Testing Library + MSW (client); Vitest + supertest with a mocked Gemini service (server). No real network in automated tests. No E2E framework. A guard test asserts no external route is called on load/navigation and that no token-counting call exists.
