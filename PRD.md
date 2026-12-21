# PromptForge — Product Requirements

A local, single-user studio to build, run, compare, and save prompts against Google Gemini. Also a vehicle for learning AI-assisted development (Cursor + Claude Code).

Stack and structure: see [ARCHITECTURE.md](ARCHITECTURE.md). Delivery order and acceptance criteria: see [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Scope

In: local MVP, BYOK Gemini key, five pages, LocalStorage persistence, local backend.
Out: authentication, database, payments, cloud deployment, JSON export/import (post-MVP).

## Principles (non-negotiable)

1. **Never invent metrics.** Anything the provider or backend did not measure displays `N/A`.
2. **No hidden AI calls.** External Gemini requests happen only on an explicit user click. None on page load or navigation.
3. **Token-frugal by default.** Stateless requests, capped output, daily budgets, quick comparison by default, saved results reused without new calls.
4. **Local first.** Prompt assembly, preview, search, filtering, and token estimates run in the browser.
5. **Simple.** No unnecessary dependencies; no database.

## Pages

| Page | Requirements |
|---|---|
| **Home** | Product intro, navigation, API connection status, local usage summary (budgets used today), recently saved prompts. |
| **Prompt Builder** | Structured fields: role, task, context, requirements, constraints, output format, examples, tone. Live preview. Approximate local token estimate. Save to Library. Copy, and send to Playground or Comparison. Optional "Enhance with AI". |
| **Playground** | Separate system and user prompts. Run with model config (model, temperature, topP, max output tokens, thinking where supported). Response display. Metrics panel. Save a result to a saved prompt. |
| **Prompt Comparison** | Side-by-side A/B with one shared, locked config. Shows the planned generation request count (2 × runs per prompt) before running; benchmarking requires explicit confirmation. Quick mode (default, 1 run each). Optional benchmark (1, 3, or 5 runs each). Percentage differences between A and B. Simple deterministic validation run locally without AI (e.g. contains/excludes text, max length, valid JSON). Optional AI evaluation, labelled subjective. Save and reopen results. |
| **Prompt Library** | Create, edit, delete, categorize, tag, favorite, search, filter, copy, reuse in Builder/Playground. Shows saved runs without new calls. |

Cross-cutting UI: dark SaaS theme with purple accents, responsive, sidebar navigation, reusable components, **API Settings modal** (key entry, explicit connection test, budget display and settings).

## Metrics

Per run: latency (backend timer), prompt / output / thinking / cached / total tokens (provider metadata), and **estimated** cost (computed from `models.json` pricing; always labelled "Estimated"). Local token estimates are labelled "≈ approx." and never mixed into actual metrics.

Benchmark aggregates per prompt: min, median, average, max over valid samples of each metric (successful attempts with a reported value), shown with "n of N". Missing or empty samples show N/A.

## Budgets

- **Generation budget** (default 30/day, configurable): execution, enhancement, evaluation, comparison runs, and any generation-based connection test.
- **Non-generation budget** (default 5/day, configurable): provider operations that do not generate (e.g. a metadata-based connection test).
- Default max output tokens: 1024 (configurable).

## Data retention

- Latest 20 standalone runs kept; runs attached to saved prompts/comparisons are kept.
- LocalStorage safety cap ≈ 3 MB. Oldest standalone runs are evicted first. Saved prompts and comparisons are never deleted automatically. If storage is still full, the new save is rejected with a clear message.

## Privacy

API key lives only in backend memory and is never persisted, logged, or returned. Prompts and responses are never logged.

## Definition of done (MVP)

All implementation phases (1–7) meet their acceptance criteria; automated tests (mocked Gemini), lint, typecheck, and production build pass; documentation matches behavior.
