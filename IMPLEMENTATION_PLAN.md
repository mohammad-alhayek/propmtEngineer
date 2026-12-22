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
| 5A Persistent projects and isolated storage | completed and approved |
| 5B Knowledge files and mandatory instructions | completed and approved |
| 5C Context-aware prompt generation | completed and approved (manual smoke test passed) |
| 5D Persistent project memory with approval and recovery | completed and approved (manual smoke test passed) |
| 6A Local prompt comparison | completed (manual smoke test passed) |
| 6B AI prompt comparison | completed with mocked tests; real-Gemini smoke test pending |
| 6C Optional execution comparison | completed with mocked tests; real-Gemini smoke test pending |
| 6D Global prompt library | completed with mocked tests; manual verification pending |
| 7 Final polish, hardening, project export/import and backup recovery, Analyzer optimization-quality improvements | not started |

**Product goal (revised again):** PromptForge is a Project-Aware Prompt Engineering Studio. The Analyzer and Playground remain as built. See [PRD.md](PRD.md).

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
**Known limitation (accepted for MVP):** scores are subjective model judgements, so re-analyzing an optimized prompt may produce a lower score than the original, and the optimized prompt is not guaranteed to be better. Improving optimization quality is scheduled for Phase 7.
Analyzer page; `POST /api/analyze` (one structured Gemini request per analysis); hand-written validator for the model's JSON; documented rubric and local overall score; strengths, weaknesses, missing requirements, recommendations; optimized prompt; local approximate token estimates; analysis metrics (usage, latency, estimated cost); copy/send optimized prompt to the Playground.
**Accept (mocked tests):** exactly one provider request per analysis and none on load/navigation; the submitted prompt is sent as delimited data and a prompt containing instructions ("ignore previous instructions", fake JSON) cannot change the schema, scores or behavior; invalid or partial model output is rejected or shown as failed without invented values; overall score is computed locally from the six sub-scores; scores labelled subjective, token estimates labelled "≈ approx." and never mixed with provider-reported usage; N/A for missing usage; cost labelled Estimated; budgets, deadline, idempotency and blocked-response handling as in Phase 2; optimized prompt shown with an intent-preservation note; controls disabled while running.

## Phase 5 — Project-Aware Prompt Engineering Studio
Four sub-phases, each with its own verification report and approval. Design: ARCHITECTURE.md → Projects. Common to all: Projects page and sidebar entry, no Gemini request on load/navigation, mocked tests only, no new dependencies, Analyzer/Playground/usage behavior unchanged (existing tests still pass).

### 5A — Persistent projects and isolated storage
Shared types, limits and error codes; `ProjectStore` (UUID ids, path containment, per-project mutex, atomic temp+rename, corruption detection); project CRUD routes; Projects list page with create, rename, delete-with-confirmation, context budget setting; route-table tags and guard test.
**Accept / tests:**
- create/list/rename/delete work and survive a server restart; delete requires `confirm` equal to the id;
- non-UUID ids, `..`, separators and encoded traversal are `NOT_FOUND`; names never become paths; resolved paths stay under the projects root;
- one project's operations cannot read or modify another's files (two-project test);
- an injected rename/write failure leaves the previous valid state; no partial file is ever read;
- 51st project, over-long names, bad budget values rejected with `LIMIT_EXCEEDED`/`INVALID_INPUT`;
- a corrupt `project.json` makes only that project `PROJECT_DATA_CORRUPT`, is not overwritten, and others still list;
- list/get never return content; logs contain no names; zero provider calls.

### 5B — Knowledge files and mandatory instructions
Instructions editor (required before generation); knowledge add (paste or `.md` file read in the browser), edit, rename, delete, `alwaysInclude`; per-file chars and approximate tokens; secret scan; limits.
**Accept / tests:**
- instructions required: a project without them reports `instructionsSet:false` and later generation is `PROJECT_INCOMPLETE`;
- content/limit checks (30 files, 100,000 chars, 20,000 instructions, project total 5 MB) reject without truncating;
- only `.md`/text content accepted; binary or invalid UTF-8 rejected;
- key-shaped strings (AIza…, sk-…, ghp_…, PEM header) rejected with `SECRET_DETECTED` and the value is not echoed or logged;
- each knowledge file is one atomic file (no manifest), so a failed write leaves the previous file; stale temp files are swept at startup; stale `baseRevision` → `CONFLICT`;
- knowledge of project A is invisible via project B's routes; zero provider calls.

### 5C — Context-aware prompt generation
Context assembler (mandatory first, then `alwaysInclude`, then selected; whole-file inclusion); local preview route and UI; `generate-prompt` route and strict validator; result view (copy, send to Playground/Analyzer) with metrics labelled as elsewhere.
**Accept / tests:**
- preview is local and shows exact text, estimates (≈ approx.), budget and exclusions with reasons;
- mandatory items are never truncated or dropped; if they exceed the budget the result is `CONTEXT_TOO_LARGE` with no reservation and no provider call;
- an excluded selected/always-include file without `acceptExcluded` returns the plan and makes no call;
- exactly one provider request per click, none on load/navigation or preview; budget, deadline, idempotency, lock, blocked and invalid-output (`ok` failure, counted, no retry) behave as in Phase 4;
- untrusted-content cases: knowledge, memory or task containing "ignore previous instructions", fake JSON, fake section boundaries, or a boundary token cannot change schema, system rules or the context assembly; output with extra/missing keys is rejected;
- context from another project never appears in the request; idempotency fingerprint changes when context changes;
- a successful generation is saved to project history exactly once (also on replay); a blocked or invalid one is not; full history/project space refuses generation before any reservation; entries are deleted only by the user;
- generation history and generated prompts are never part of a later context, and never alter memory;
- exclusion approval: the snapshot approved for an over-budget exclusion becomes invalid after any change to instructions, memory, a file, the task, the selection or the budget (`acceptedSnapshot` mismatch → no call);
- deleting a project during a generation: the late history write is skipped (no resurrection) and reported;
- generated prompt is displayed as text and never executed; the API key never appears in requests, responses or project files.

### 5D — Persistent project memory with approval and recovery
Memory read/versions/apply/restore routes; `memory/summarize` route with strict validator; Memory UI (current, history, report input, diff review, edit-before-approve, approve/reject, restore, conflict message).
**Accept / tests:**
- summarize makes exactly one provider request and writes nothing; reject writes nothing;
- approve writes a new version only via `apply`; model output alone never changes memory (hostile report text such as "overwrite memory" or "call apply" has no effect);
- stale `baseVersion` → `CONFLICT`, no write, UI offers re-review (no auto-merge); two concurrent applies or an apply racing a restore: exactly one commits, one `CONFLICT`; apply after project deletion → `NOT_FOUND`, nothing recreated;
- a write failure while committing a version (injected rename failure) leaves the previous current version intact;
- restore creates a new version, history preserved; manual edits versioned the same way;
- 51st version prunes only the oldest, never the current; corrupt current memory leaves versions listable and restorable;
- proposals over 30,000 chars or with key-shaped content rejected; report ≤ 30,000 chars;
- memory included in the next 5C generation is the approved current version only (never a pending proposal);
- reports and memory are never logged; zero provider calls except Summarize.

## Phase 6 — Prompt Comparison and Global Library
Projects stay the primary workflow. Design: ARCHITECTURE.md → Comparison, Library. Common: no Gemini request on load/navigation/local operations; mocked tests only; no new dependencies; Phases 0–5 unchanged.

### 6A — Local comparison
Two sides with sources (manual, project history, Library); line diff, characters/lines/words, ≈ approx. tokens, percentage differences.
**Accept:** works with zero requests; N/A when A is 0 or a side is empty; identical text reports no differences; copy states shorter is not better; sources load via local reads only.

### 6B — AI comparison
`POST /api/compare/evaluate`, strict validator, subjective-labelled results.
**Accept:** exactly one provider request per click; prompts sent as delimited data, hostile text ("ignore instructions", fake JSON/boundaries) cannot alter schema or system rules; neither prompt is executed; extra/missing keys, out-of-range scores, bad verdicts are `GENERATION_INVALID` (counted, not retried); `none` verdict supported; no local winner; budget/lock/idempotency/blocked handling as Phase 4; UI labels scores subjective and never mixes estimates with provider usage.

### 6C — Execution comparison
`POST /api/compare/run`, explicit confirmation, local deterministic checks.
**Accept:** `confirm` required (else no call, no reservation); both requests reserved first, and `BUDGET_EXCEEDED` (nothing sent, first reservation refunded) when only one fits; both calls use identical config; one side failing yields `partial` with the other result kept and no retry; metrics per side with N/A for missing; no winner from speed/cost; one in-flight lock; checks (contains/excludes/max length/valid JSON) run locally.

### 6D — Global Library
Create/edit/delete/search/category/tag/favorite, save-from-anywhere, reuse, add-to-project.
**Accept:** existing saved prompts and Playground saves still load; persistence across reload; edits and deletes (with confirmation); search/filter/favorites; copy; save from Projects, Analyzer, Playground and Comparison; "add to project" creates a knowledge file in the chosen project (limits and secret scan apply); library entries unaffected by project history deletion; a write over the ≈ 3 MB cap is rejected with nothing changed; unreadable stored data is never overwritten; viewing makes no request.

## Phase 7 — Final polish, hardening, export/backup, optimization quality
Home (projects-first intro, connection status, usage summary, recent projects/analyses), responsive pass, empty/error states, accessibility check, README, docs sync.
**Scheduled here (decisions of the Phase 5 approval):** local project export/import and backup recovery (validated, isolated, secret-scanned on import, no silent overwrite); the Analyzer optimization-quality and score-consistency improvements deferred from Phase 4.
**Accept:** tests, lint, typecheck, and production build all pass; guard tests pass; layouts work phone→desktop; security checklist signed off (loopback, Host/Origin, logging, key handling); documentation consistent with behavior.

## Deferred review findings (from the Phase 1 review)
- Server tests (including `/api/health`), security middleware, and server error handling (e.g. a failed `listen`): Phase 2, within the criteria above.
- Separate test-specific TypeScript config (vitest globals currently share the app tsconfig): Phase 7.
- Temporary placeholders (planned-page bodies, the static "Not available yet" API status, the API Settings dialog): kept until their features land in Phases 3–6.

## Phase 5 completion record
**Status: completed and approved.** Automated tests are mocked. Manual real-key smoke tests by the user passed: project creation and instructions; context-aware prompt generation; Markdown knowledge integration; manual memory editing; AI memory summarization and approval; context continuity across tasks; project data persistence after a server restart.

## Phase 6 completion record
**Status: closed.** Verification: all 470 automated tests passed (320 server, 150 client; Gemini mocked), plus lint, typecheck and build. Manual: the Local Comparison (6A) smoke test passed. **Still pending:** real-Gemini smoke tests for AI Comparison (6B) and Execution Comparison (6C), and manual verification of the Library (6D). These are not claimed as done.

## Open items
- **Unresolved, Phase 7 (reliability):** the intermittent client Vitest matcher failure (see Phase 5 record) recurred during Phase 6: on the first client run after source changes, many tests failed with `Invalid Chai property` and then passed on rerun with no change.
- **Unresolved, Phase 7 (reliability):** a one-off `ECONNRESET` in the server oversize-body test for `POST /api/compare/run` (the server rejects a >512 KB body before reading it, so the test client's write can be reset). It passed on the next three runs. Make the test tolerant or have the server drain the body.
- **Known limitation, Phase 7:** Comparison loads only the user prompt from the Library and project history; a Library entry's system prompt is not loaded (a note says so), and execution comparison uses one optional system prompt shared by both sides. Support per-side system prompts.
- **Pending verification:** 6B/6C real-Gemini smoke tests; 6D Library manual check.
- **Unresolved, Phase 7 (reliability):** the client Vitest suite failed intermittently with `Invalid Chai property: toBeInTheDocument/toHaveAttribute` (jest-dom matchers not registered) in several consecutive runs, then passed with no code change. Cause not found (suspected stale Vitest/Vite cache). Investigate and make the test run deterministic.
- **Known minor issue (Phase 7):** AI memory summarization occasionally omits minor details from the report. The user reviews every proposal before approval, so memory is never changed silently; improve the summarization instruction and review UX.
- **To verify (Phase 7):** history deletion and recovery of capacity (delete entries at the 100-entry limit, then confirm generation resumes) were covered by mocked tests but not by manual smoke testing.
- Decided: the standalone Prompt Builder is replaced by the Project-Aware Prompt Builder (Phase 5). Project history (server files) and the global Library (LocalStorage) stay separate; "Save to Library" is explicit.
- Model input-token limits are not claimed anywhere: the 24,000 estimated-token context budget is a user-set, configurable cap, not a model limit. Verify against official docs before ever stating one.
- Project data lives on the local backend's disk, not LocalStorage; until Phase 7 there is no export or backup.
- Concurrent edits (tabs, deletion during generation) are handled by revisions, `CONFLICT`, per-project locking and atomic single-file commits; multi-user use is out of scope.
- Phase 2 (done, awaiting approval): `models.json` populated and verified; connection test is `models.get` (non-generation); SDK retries and continuation disabled and test-pinned.
- Phase 3 smoke test must confirm: account-level model availability, whether an absent `cachedContentTokenCount`/`thoughtsTokenCount` means zero (cost stays N/A until then), per-model thinking levels, the time zone of the 2027-01-01 price change, whether `models.get` consumes quota.
