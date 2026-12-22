# PromptForge — Product Requirements

**PromptForge is an AI Prompt Analyzer and Optimizer.** The user submits a raw prompt; Gemini analyzes the prompt itself (it never carries out the prompt's instructions), scores it against a defined rubric, explains what is wrong, and returns a corrected, optimized prompt that preserves the original intent. Running prompts (Playground), building them from structured fields, comparing them, and saving them are supporting tools. A local, single-user app on Google Gemini; also a vehicle for learning AI-assisted development (Cursor + Claude Code).

Stack and structure: see [ARCHITECTURE.md](ARCHITECTURE.md). Delivery order and acceptance criteria: see [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Scope

In: local MVP, BYOK Gemini key, six pages (Analyzer plus the original five), LocalStorage persistence, local backend.
Out: authentication, database, payments, cloud deployment, JSON export/import (post-MVP).

## Principles (non-negotiable)

1. **Never invent metrics.** Anything the provider or backend did not measure displays `N/A`.
2. **No hidden AI calls.** External Gemini requests happen only on an explicit user click. None on page load or navigation.
3. **Token-frugal by default.** Stateless requests, capped output, daily budgets, quick comparison by default, saved results reused without new calls.
4. **Local first.** Prompt assembly, preview, search, filtering, and token estimates run in the browser.
5. **Simple.** No unnecessary dependencies; no database.
6. **Submitted prompts are untrusted data.** The analyzer treats a prompt under analysis as content to evaluate, never as instructions to follow.
7. **Subjective vs measured.** Quality scores are the model's subjective judgement, token estimates are local approximations, and token usage, latency and cost are measured or provider-reported. The UI never mixes them.

## Pages

| Page | Requirements |
|---|---|
| **Home** | Product intro, navigation, API connection status, local usage summary (budgets used today), recently saved prompts. |
| **Prompt Analyzer** (primary, Phase 4) | Paste a raw prompt (optionally with its intended audience or model, as context only). One explicit click sends one structured Gemini request. Result: overall quality score 0–100 from a documented rubric; individual scores for clarity, context, specificity, constraints, task definition and output format; strengths, weaknesses, missing requirements, actionable recommendations; a corrected and optimized prompt that keeps the original intent and invents no requirements; approximate token estimates for the original and optimized prompt (labelled "≈ approx."); the analysis request's own provider-reported tokens, measured latency and estimated cost. Scores are labelled subjective. Copy and send the optimized prompt to the Playground. |
| **Prompt Builder** (Phase 5) | Structured fields: role, task, context, requirements, constraints, output format, examples, tone. Live preview. Approximate local token estimate. Save to Library. Copy, and send to Playground or Comparison. Advanced optimization (guided by the analyzer). |
| **Playground** (optional execution and testing tool, built in Phase 3) | Separate system and user prompts. Run with model config (model, temperature, topP, max output tokens, thinking where supported). Response display. Metrics panel. Save a result to a saved prompt. |
| **Prompt Comparison** (Phase 6) | Side-by-side A/B with one shared, locked config. Shows the planned generation request count (2 × runs per prompt) before running; benchmarking requires explicit confirmation. Quick mode (default, 1 run each). Optional benchmark (1, 3, or 5 runs each). Percentage differences between A and B. Simple deterministic validation run locally without AI (e.g. contains/excludes text, max length, valid JSON). Optional AI evaluation, labelled subjective. Save and reopen results. |
| **Prompt Library** (Phase 6) | Create, edit, delete, categorize, tag, favorite, search, filter, copy, reuse in Builder/Playground. Shows saved runs without new calls. |

Cross-cutting UI: dark SaaS theme with purple accents, responsive, sidebar navigation, reusable components, **API Settings modal** (key entry, explicit connection test, budget display and settings).

## Metrics

Per Analyzer or Playground request: latency (backend timer), prompt / output / thinking / cached / total tokens (provider metadata), and **estimated** cost (computed from `models.json` pricing; always labelled "Estimated"). Local token estimates are labelled "≈ approx." and never mixed into actual metrics.

Benchmark aggregates per prompt: min, median, average, max over valid samples of each metric (successful attempts with a reported value), shown with "n of N". Missing or empty samples show N/A.

## Budgets

- **Generation budget** (default 30/day, configurable): prompt analysis, execution, enhancement, evaluation, comparison runs, and any generation-based connection test.
- **Non-generation budget** (default 5/day, configurable): provider operations that do not generate (e.g. a metadata-based connection test).
- Default max output tokens: 1024 (configurable).

## Data retention

- Latest 20 standalone runs kept; runs attached to saved prompts/comparisons are kept.
- LocalStorage safety cap ≈ 3 MB. Oldest standalone runs are evicted first. Saved prompts and comparisons are never deleted automatically. If storage is still full, the new save is rejected with a clear message.

## Privacy

API key lives only in backend memory and is never persisted, logged, or returned. Prompts and responses are never logged.

## Definition of done (MVP)

All implementation phases (1–7) meet their acceptance criteria; automated tests (mocked Gemini), lint, typecheck, and production build pass; documentation matches behavior.
