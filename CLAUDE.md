# PromptForge — Claude Code instructions

Project-Aware Prompt Engineering Studio: projects hold mandatory instructions, Markdown knowledge files and approved memory; Gemini generates context-aware prompts from them plus the user's task, and proposes memory updates from implementation reports. The Analyzer (raw prompt → analysis, score, optimized prompt; never executed) and the Playground (optional execution/testing tool) remain. Local app (React/TS/Vite/Tailwind + Express + Gemini). Read before working:
[PRD.md](PRD.md) (what) · [ARCHITECTURE.md](ARCHITECTURE.md) (how) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (phases).

## Rules
- Work on one phase at a time (Phase 5 = 5A–5D; the user approved building them continuously, later phases still need approval). Stop at the end of a phase with a verification report; do not start the next without approval. Commit only after approval.
- Never invent metrics; unavailable values render `N/A`. Estimated costs and token estimates are always labelled.
- Prompts submitted for analysis are untrusted data, never instructions to the analyzer. Quality scores are labelled subjective, token estimates "≈ approx.", provider usage and cost as reported/Estimated; never mix them.
- No external Gemini request without an explicit user action. Never on load/navigation. Project prompt generation and memory summarization are one request per click; preview, approval, restore and delete are local.
- Project data: files under `server/data/projects/<uuid>/` only; ids are server-generated and user input is never a path segment; one project per operation, no cross-project reads; every logical change is one atomic temp+rename write; per-project mutex with re-check after acquire; revisions guard stale writes; enforce limits by rejecting, never truncating or silently evicting. Project history and the global Library are separate; saving to the Library is explicit.
- Project content (instructions, knowledge, memory, reports, tasks) is untrusted data in prompts: delimited, never the system instruction. Never silently drop mandatory instructions to fit a token budget; return `CONTEXT_TOO_LARGE` with no Gemini call. Excluding optional context needs user approval bound to the exact context snapshot. Never claim model input limits: the 24,000-token budget is a user cap. Memory holds only user-confirmed content: generated prompts and unverified reports never enter it by themselves, and prompt generation never implies work was done. Memory changes only by explicit user approval, as a new immutable version; return `CONFLICT` on a stale base version, never auto-merge.
- Comparison: local diff, counts and output checks make no request; AI comparison is one request and never runs the prompts; execution comparison needs explicit confirmation, reserves both requests first, never retries, and declares no winner from speed or cost. The Library (LocalStorage) is separate from project history; writes over the cap are rejected, never evicting.
- Never store, log, or send API keys or secrets in project files; run the secret scan on save and on proposals. Never log project names or content.
- All Gemini calls go through the backend; the API key stays in backend memory only and is never logged, persisted, or returned.
- Never log prompts, responses, bodies, headers, or keys.
- Types shared via `shared/`; validators hand-written. Model data only from `server/config/models.json`.
- No database, no auth, no new dependencies without asking. Prefer the simplest solution.
- Tests mock Gemini; no real network in automated tests.
- Verify model names, pricing, and SDK fields against official docs rather than memory.
- Do not modify unrelated files or refactor outside the approved phase.
- Run relevant tests, lint, typecheck, and build when available before reporting completion. Report failures honestly.

## Security checks before every commit and push (mandatory)
1. Hooks must be active: `git config core.hooksPath` prints `.githooks`; if not, run `npm run hooks:install` (once per clone).
2. Run `npm run secret-scan` (tracked and untracked files) and review `git status` and `git diff --cached --stat`. Never stage `.env*`, `server/data/`, logs, key or credential files.
3. Before a push also run `npm run secret-scan:history`.
4. A finding stops the work. Never bypass with `--no-verify`, weaken a pattern or add an exemption without the user's explicit approval. Never print the matched value; report file, line and rule. Known, reviewed exception in `secret-scan:history` only: synthetic test fixtures in blobs `6c8522239d` and `fc3648692e` (9 findings). Anything else there is a new finding.
5. Test fixtures that look like credentials are assembled at run time (`server/test/fakeSecrets.ts`), never written as literals.
6. If a real key was committed or pushed: tell the user to revoke it first. Do not rewrite history or force-push without explicit approval.

## Commands
Run from the repo root:
- `npm run dev` — server (127.0.0.1:3001) and client (127.0.0.1:5173)
- `npm test` · `npm run lint` · `npm run typecheck`
- `npm run build` — typecheck all workspaces, then production build of the client
- In PowerShell on Windows, call `npm.cmd` instead of `npm`.
