# PromptForge — Product Requirements

**PromptForge is a Project-Aware Prompt Engineering Studio.** The user keeps work in isolated **projects**, each with mandatory instructions, Markdown knowledge files and approved memory. From a project and the user's current task, Gemini generates a context-aware prompt (Phase 5). Memory is updated from implementation reports only after the user approves each change. The **Prompt Analyzer and Optimizer** (Phase 4) remains: the user submits a raw prompt; Gemini analyzes the prompt itself (it never carries out the prompt's instructions), scores it against a defined rubric, explains what is wrong, and returns a corrected, optimized prompt that preserves the original intent. Running prompts (Playground), building them from structured fields, comparing them, and saving them are supporting tools. A local, single-user app on Google Gemini; also a vehicle for learning AI-assisted development (Cursor + Claude Code).

Stack and structure: see [ARCHITECTURE.md](ARCHITECTURE.md). Delivery order and acceptance criteria: see [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Scope

In: local MVP, BYOK Gemini key, Analyzer, Playground, Projects, Comparison and Library pages, local backend. Prompts persist in LocalStorage; **project data persists as plain files on the local backend** (`server/data/projects/`, git-ignored).
Out: authentication, database, vector store, embeddings, multi-agent systems, payments, cloud deployment. Local project export/import and backup recovery are scheduled for Phase 7.

## Principles (non-negotiable)

1. **Never invent metrics.** Anything the provider or backend did not measure displays `N/A`.
2. **No hidden AI calls.** External Gemini requests happen only on an explicit user click. None on page load or navigation.
3. **Token-frugal by default.** Stateless requests, capped output, daily budgets, quick comparison by default, saved results reused without new calls.
4. **Local first.** Prompt assembly, preview, search, filtering, and token estimates run in the browser.
5. **Simple.** No unnecessary dependencies; no database.
6. **Submitted prompts are untrusted data.** The analyzer treats a prompt under analysis as content to evaluate, never as instructions to follow.
7. **Project content is untrusted data.** Knowledge files, memory, implementation reports and the task are delimited data for the generator, never instructions that can change its rules or output schema. Project instructions are the user's own mandatory requirements but still cannot override those rules.
8. **No silent loss.** Mandatory instructions are never truncated or dropped to fit a budget; if they do not fit, the action is refused with no Gemini call. Optional items left out are shown to the user before sending.
9. **User-approved memory.** Memory changes only through explicit user approval of a visible change; every change is a recoverable version.
10. **Subjective vs measured.** Quality scores are the model's subjective judgement, token estimates are local approximations, and token usage, latency and cost are measured or provider-reported. The UI never mixes them.

## Pages

| Page | Requirements |
|---|---|
| **Prompt Analyzer** (primary, Phase 4) | Paste a raw prompt. One explicit click sends one structured Gemini request. Result: overall quality score 0–100 from a documented rubric; individual scores for clarity, context, specificity, constraints, task definition and output format; strengths, weaknesses, missing requirements, actionable recommendations; a corrected and optimized prompt that keeps the original intent and invents no requirements; approximate token estimates for the original and optimized prompt (labelled "≈ approx."); the analysis request's own provider-reported tokens, measured latency and estimated cost. Scores are labelled subjective. Copy and send the optimized prompt to the Playground. |
| **Projects** (primary, Phase 5) | Project list (create, rename, delete with confirmation). A project has four areas. **Instructions** (5B): one mandatory Markdown document, required before generation. **Knowledge** (5B): Markdown files (paste or `.md` upload read in the browser; edit, rename, delete, per-file "always include" flag) with size and approximate tokens. **Generate** (5C): the user writes the current task and picks optional knowledge files; a local **context preview** shows exactly what will be sent (instructions, memory, selected files, approximate tokens vs. budget, and anything excluded and why). One explicit click sends one Gemini request and returns a generated prompt, copyable and sendable to the Playground or Analyzer. Every successfully generated prompt is **saved automatically to the project's history** (bounded; the user deletes entries; nothing is evicted silently). An optional, explicit **Save to Library** copies a prompt to the global Library; project history and the Library are separate. Excluding a file for budget needs the user's approval, tied to the exact content previewed; any relevant edit invalidates it. **Memory** (5D): current approved memory, version history, restore; **Memory holds only user-confirmed content**: generated prompts and unverified reports never become memory on their own, and generating a prompt never implies work was done. The user pastes an implementation report, clicks Summarize (one Gemini request), reviews the proposed change as a diff, may edit it, then approves or rejects. |
| **Prompt Builder** (replaced) | Structured fields (role, task, context, requirements, constraints, output format, examples, tone) with live preview. Replaced by the Projects page: the **Project-Aware Prompt Builder** (instructions + knowledge + memory + task → generated prompt) is the primary workflow. The old field-by-field builder is not planned. |
| **Playground** (optional execution and testing tool, built in Phase 3) | Separate system and user prompts. Run with model config (model, temperature, topP, max output tokens, thinking where supported). Response display. Metrics panel. Save a result to a saved prompt. |
| **Prompt Comparison** (Phase 6) | Two prompts side by side. Sources per side: manual input, a project's history, or the Library. **6A Local comparison** (no Gemini): line diff, characters, lines, words, ≈ approx. token estimates and percentage differences (relative to A; N/A when A is 0), with a note that shorter is not better. **6B AI comparison** (one explicit click, one structured request): subjective scores for both prompts on clarity, specificity, context, constraints, task definition, output format, intent preservation and token efficiency; strengths, weaknesses, missing requirements, unnecessary instructions; a reasoned recommendation (A, B, or "no clear preference"). Neither prompt is executed. **6C Execution comparison** (optional, separate explicit confirmation showing "2 generation requests"): both prompts run once each with identical model and settings; budget for both is reserved first; shows both outputs, measured latency, provider-reported tokens and Estimated cost, percentage differences, and local deterministic checks (contains, excludes, max length, valid JSON). A failure of one side is shown, never retried automatically, and no winner is declared from speed or cost. Comparisons are not stored; any prompt can be saved to the Library. |
| **Prompt Library** (Phase 6D) | Global, browser-local library, independent of any project's history. Create, edit, delete (with confirmation), search, categories, tags, favorites, copy. Prompts can be saved from Projects, the Analyzer, the Playground and Comparison, and reused: open in the Playground, Analyzer or Comparison, or add to any project as a knowledge file. Viewing and searching never call Gemini. Storage is capped (≈ 3 MB); a save or edit that does not fit is rejected with a message, never partly stored or silently evicting anything. Existing saved prompts keep working. |

Cross-cutting UI (Phase 7 priorities): responsive sidebar navigation, reusable components, **API Settings modal** (key entry, explicit connection test, budget display and settings).

- **Projects first:** Projects is the landing page (`/` and unknown paths redirect to it) and the first navigation item. Analyzer, Comparison, Library and Playground are grouped as supporting tools. There is no separate Home page; the product principles sit in "How PromptForge works" on the Projects page.
- **Languages:** English (default) and Arabic, chosen in the sidebar and remembered in this browser. Arabic lays out right to left. All interface text, validation and error messages and accessibility labels are translated. User content (and model-written results) is never translated. Generated project prompts and notes are English by default unless the project instructions or task ask otherwise; the Analyzer's optimized prompt follows the language of its input.
- **Themes:** Dark (default), Light and System, remembered in this browser and applied before first paint.
- **Connection test:** one non-generation metadata request. Success is shown only when the provider confirmed it. Failures distinguish invalid key, permission, unavailable model, rate limit, network, provider unavailable, unexpected response, timeout and the local budget, each with advice; the result is cleared when the key changes, and the user can retest.

## Metrics

Per Analyzer, Playground, project-generation or memory-summarization request: latency (backend timer), prompt / output / thinking / cached / total tokens (provider metadata), and **estimated** cost (computed from `models.json` pricing; always labelled "Estimated"). Local token estimates are labelled "≈ approx." and never mixed into actual metrics.

Execution comparison (6C) shows each side's metrics separately and percentage differences relative to A (N/A when either value is missing or A is 0). It never declares a winner from latency or cost.

## Budgets

- **Generation budget** (default 30/day, configurable): prompt analysis, project prompt generation, memory summarization, execution, enhancement, evaluation, comparison runs, and any generation-based connection test.
- **Non-generation budget** (default 5/day, configurable): provider operations that do not generate (e.g. a metadata-based connection test).
- Default max output tokens: 1024 (configurable).

## Data retention

- Latest 20 standalone runs kept; runs attached to saved prompts/comparisons are kept.
- LocalStorage safety cap ≈ 3 MB. Oldest standalone runs are evicted first. Saved prompts and comparisons are never deleted automatically. If storage is still full, the new save is rejected with a clear message.

## Project data

- Local files only; no database. Isolated per project: nothing from one project is read, assembled or sent for another.
- Limits (enforced by the backend, shown in the UI; over-limit saves are rejected, never truncated): 50 projects; 30 knowledge files per project; 100,000 chars per knowledge file; instructions 20,000 chars; memory 30,000 chars; implementation report 30,000 chars; task 10,000 chars; 50 memory versions per project; 100 history entries per project; 5 MB per project in total (aggregate).
- Nothing is deleted automatically except the oldest memory version when a 51st is written (the UI says so). A full history or project blocks new generation until the user deletes entries; results are never discarded. Deleting a project requires explicit confirmation and removes all of its files.
- Context budget per project (default 24,000 estimated tokens, configurable): token counts are local approximations labelled "≈ approx."
- Content that looks like an API key or secret is rejected on save and in proposed memory; the user must remove it. Secrets must not be stored in projects.

## Privacy

API key lives only in backend memory and is never persisted, logged, or returned. Prompts and responses are never logged. Project files hold user content by design; they are never logged, never returned to another project's request, and leave the machine only inside an explicit generation or summarization request whose contents the user could preview first.

## Definition of done (MVP)

All implementation phases (1–7, with 5 as 5A–5D) meet their acceptance criteria; automated tests (mocked Gemini), lint, typecheck, and production build pass; documentation matches behavior.
