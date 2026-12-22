# PromptForge — Implementation Plan

Requirements: [PRD.md](PRD.md). Design: [ARCHITECTURE.md](ARCHITECTURE.md).

**Workflow rules**
- Each phase ends with a demo and a verification report. The next phase starts only after explicit approval.
- Commit once per approved phase.
- Branch is `main`.

| Phase | Status |
|---|---|
| 0 Documentation | completed |
| 1 Scaffold and shell | completed and approved |
| 2 Secure backend core | completed and approved |
| 3 API Settings and Playground (optional execution tool) | completed and approved (manual smoke test passed with gemini-3.1-flash-lite) |
| 4 Prompt Analyzer and Scoring | completed and approved for MVP |
| 5 Structured Prompt Builder and advanced optimization | not started |
| 6 Prompt Comparison and Library | not started |
| 7 Final polish and hardening | not started |

**Product goal (revised):** PromptForge is an AI Prompt Analyzer and Optimizer; the Playground is an optional execution and testing tool. See [PRD.md](PRD.md).

## Phase 0 — Documentation
Deliver PRD, ARCHITECTURE, IMPLEMENTATION_PLAN, CLAUDE.md; rename branch to `main`.
**Accept:** files consistent, no duplicated requirements, open items listed.

## Phase 1 — Scaffold and shell
Workspaces (`client`, `server`, `shared`), Vite, Tailwind, router, AppShell + sidebar, UI primitives, dark purple theme.
**Accept:** `npm run dev` starts both, bound to loopback; all 5 routes render; type-check and lint pass; production build succeeds; client and server both import from `shared`; no external requests; `.gitignore` created (node_modules, build output, `.env*`, `server/data/`, logs, editor/OS files).

## Phase 2 — Secure backend core
Security middleware, `PromptInput` and thinking union validation, sanitized logger, key store, `/key*`, `/models`, `/generate`, `models.json` (verified), metrics and cost, usage file, two budgets, atomic reservation, in-flight lock, corrupt-file handling.
**Accept (mocked tests):**
- non-loopback host, bad origin, oversize body rejected on all `/api` routes, reads included;
- key absent from responses, logs, and usage file;
- budgets survive restart; with a budget of 30, no more than 30 provider calls are admitted under concurrent load and the excess requests are rejected;
- reservations persisted before provider calls; unresolved ones counted after restart;
- duplicate `requestId` → one provider call;
- cost tests cover cached and thinking tokens; missing metadata → `null`;
- corrupt file → backup created, AI blocked until explicit reset, block survives restart;
- usage summaries (success/failure, tokens, estimated cost, by operation, missing-metric counts) contain no prompt or response content;
- timeouts enforced, no automatic retries, locks released on failure, ambiguous timeouts counted;
- invalid thinking config for a model is rejected;
- token metadata semantics and pricing units verified against official `generateContent` docs (mocked fixtures alone do not count);
- refund only for requests confirmed not sent.

## Phase 3 — API Settings and Playground
**Status: implemented with mocked tests. Manual smoke test (user): connection test OK; generation with gemini-3.1-flash-lite succeeded (1482 ms, 28 input / 149 output / 177 total tokens; thinking and cached counts absent and shown as N/A). Earlier timeouts with gemini-3.8-flash and low thinking remain unexplained; no application defect was found.**
Modal (key, connection test, budgets), model config incl. thinking, response view, metrics panel.
**Accept:** end-to-end with mocks; system and user prompts sent separately; a result can be saved to a saved prompt; N/A and "Estimated" labels correct; controls disabled while running; connection test uses the non-generation path when available; no external calls on load/navigation; one manual real-key smoke test by the user.

## Phase 4 — Prompt Analyzer and Scoring (primary feature)
**Status: completed and approved for MVP. Automated tests are mocked. The manual real-key smoke test was run by the user and accepted; no per-run figures were supplied for this record.**
**Known limitation (accepted for MVP):** scores are subjective model judgements, so re-analyzing an optimized prompt may produce a lower score than the original, and the optimized prompt is not guaranteed to be better. Improving optimization quality is deferred to Phase 5.
Analyzer page; `POST /api/analyze` (one structured Gemini request per analysis); hand-written validator for the model's JSON; documented rubric and local overall score; strengths, weaknesses, missing requirements, recommendations; optimized prompt; local approximate token estimates; analysis metrics (usage, latency, estimated cost); copy/send optimized prompt to the Playground.
**Accept (mocked tests):** exactly one provider request per analysis and none on load/navigation; the submitted prompt is sent as delimited data and a prompt containing instructions ("ignore previous instructions", fake JSON) cannot change the schema, scores or behavior; invalid or partial model output is rejected or shown as failed without invented values; overall score is computed locally from the six sub-scores; scores labelled subjective, token estimates labelled "≈ approx." and never mixed with provider-reported usage; N/A for missing usage; cost labelled Estimated; budgets, deadline, idempotency and blocked-response handling as in Phase 2; optimized prompt shown with an intent-preservation note; controls disabled while running.

## Phase 5 — Structured Prompt Builder and advanced optimization
Structured fields (incl. requirements), live preview, approximate token estimate, advanced optimization (builds on the analyzer; includes improving optimization quality and score consistency on re-analysis, deferred from Phase 4), save, copy and send to Analyzer/Playground.
**Accept:** preview is network-free; estimate labelled approximate; any AI step only on click and counted against the generation budget; saved prompt reopens with fields intact.

## Phase 6 — Prompt Comparison and Library
Comparison: Quick (default) and Benchmark (1/3/5), locked shared config, alternating A/B order, multi-attempt model, partial/failed handling, aggregates (min/median/avg/max), optional evaluation, save/reopen. Library: CRUD, categories, tags, favorites, search/filter, reuse, 20-run cap, 3 MB guard (builds on the Phase 3 saved-prompt storage).
**Accept (Comparison):** planned request count shown and benchmarking requires confirmation; A and B config identical; order alternates and is recorded; reserve `2 × runsPerPrompt` up front and reject if it doesn't fit; mid-run failure saves `partial`; aggregates use valid samples per metric, with N/A for empty samples and for percentage differences against a missing or zero baseline; local deterministic validation makes no call; AI evaluation is a separate click and labelled subjective; reopening makes no call.
**Accept (Library):** persistence across reload; favorites filter; oldest standalone runs evicted first (run 21, size cap); saved prompts and comparisons never auto-deleted; if storage remains full the save is rejected with a clear message; copy works; viewing saved runs makes no call.

## Phase 7 — Final polish and hardening
Home (analyzer-first intro, connection status, usage summary, recent analyses/prompts), responsive pass, empty/error states, accessibility check, README, docs sync.
**Accept:** tests, lint, typecheck, and production build all pass; guard tests pass; layouts work phone→desktop; security checklist signed off (loopback, Host/Origin, logging, key handling); documentation consistent with behavior.

## Deferred review findings (from the Phase 1 review)
- Server tests (including `/api/health`), security middleware, and server error handling (e.g. a failed `listen`): Phase 2, within the criteria above.
- Separate test-specific TypeScript config (vitest globals currently share the app tsconfig): Phase 7.
- Temporary placeholders (planned-page bodies, the static "Not available yet" API status, the API Settings dialog): kept until their features land in Phases 3–6.

## Open items
- Phase 2 (done, awaiting approval): `models.json` populated and verified; connection test is `models.get` (non-generation); SDK retries and continuation disabled and test-pinned.
- Phase 3 smoke test must confirm: account-level model availability, whether an absent `cachedContentTokenCount`/`thoughtsTokenCount` means zero (cost stays N/A until then), per-model thinking levels, the time zone of the 2027-01-01 price change, whether `models.get` consumes quota.
