# TermControl Bots — Systemic Reliability, Latency & Chat UX Fix Plan

**Date:** 2026-11-30  
**Repo:** `/media/endlessblink/data/my-projects/ai-development/devops/termfleet`  
**Branch:** `codex/reliable-request-boundaries` (synced with `main`)  
**Target:** Make TermControl bot chats fast, coherent, reliable, and visually polished end-to-end in daily Hebrew/bilingual use.  
**Designed for:** Execution by a cheaper coding agent (e.g., Hydrogen / Codex / Sonnet) with exact file paths, line numbers, invariants, and verification gates.

---

## 0. Hard Evidence From Live Failure Audit (`~/.config/termcontrol/bots/fd70cd089db0`)

Every item in this plan comes directly from real production bot logs (`fd70cd089db0` = `desk`, `c0075cf70f9b`):
1. **Blind Correction Loop (`bots.mjs:1763` + `reply-contract.mjs:111-116`):**
   - Noam sent 3 screenshots + `/grill-me`. The bot worked 186s and emitted an English question card.
   - `questionLanguageProblem` held the reply and called `holdForCorrection(id, { draft, instruction })`.
   - `holdForCorrection` archived `draft` via `holdReply(...)`, then called `this.queues.holdForCorrection(id, instruction)` **WITHOUT passing `draft`**!
   - The retry turn spawned a fresh thread (`brain-thread-started`) with ONLY `"Send the same reply and the same question card again now, in Hebrew only"`. Having never seen `draft`, it hallucinated: *"נוסח השאלה שביקשת לתרגם אינו מופיע כאן"*.
2. **False-Positive Reply Holds & 4-Minute Latency (`bots.mjs:3809`, `turn-timing.jsonl`):**
   - A later turn (`1796069109268`) was ALSO held by `[Reply contract]` for saying `"בוצע: מצאתי את הפרויקט וקראתי את החלטותיך..."`, burning another full 90s cycle.
   - Prompts swelled to **8,975 chars** by turn 6 due to raw JSON `item_columns`/`item_rows`/`events` dumps stuffed into the prompt, and every turn logged `brain-spawned` + `brain-thread-started`.
3. **Noisy Fast-Reply (`side-reply.mjs:111-115`):**
   - Fires on new instructions (even with 3 screenshots!), parrots Noam's words back after ~11s, and appends robotic internal plumbing: `"השאלה נשמרה בתור של העבודה; עדיין אין אישור שהעובד קרא אותה."` (32 occurrences in `c0075cf70f9b`).
4. **Chat UI Bugs (`termcontrol/app/index.html:542, 1231-1241`):**
   - `👀` (`.msg-seen`) is positioned `inset-inline-start:-10px` on a full-width user bubble, floating far away from the message text.
   - `.msg-seen.working` (`seen-blink` with `scaleY(.15)`) and working animations look clipped/broken.
   - Hebrew-dominant conversations mix misaligned LTR/RTL blocks instead of defaulting to RTL with isolated LTR spans for paths/URLs/code.
5. **Bot → Terminal Helper Orchestration Broken & Leaking (`bot-run.mjs:67` + `helpers.json`):**
   - **Instruction vs CLI Mismatch:** `bot-run.mjs:67` tells bots to run `termfleet-team start --provider <codex|claude> --why "..." --cwd ... --task ...` WITHOUT `--model` and `--effort`, even though `scripts/termfleet-team.mjs:23` **refuses to start** any fresh agent unless `--model` and `--effort` are explicitly provided!
   - **Massive Helper Leak:** Across real bots in `~/.config/termcontrol/bots/*/helpers.json`, **133 out of 245 spawned helpers (54%) are still marked `open`** (`92e6640f5c55`: 64 open / 104 total; `c0075cf70f9b`: 36 open / 62 total). Finished/dead terminals are not reliably closed or reconciled.
   - **Unclear Delegation & No Concurrency Cap:** `bot-run.mjs` lacks a crisp "Act Yourself vs Open Terminal" decision table and has no explicit cap on simultaneous parallel terminals per bot.
6. **Project Folder Binding, Attachment Loss, Stop Clarity & Retry Amplification (Live Audit + MAST Multi-Agent Research):**
   - **Empty `cwd` Trap:** When a bot starts in default empty `BOTS_HOME/<name>` and Noam pastes a real project path (as in `desk`), `bot.cwd` stays pointing to the empty folder forever instead of binding/granting the project path cleanly.
   - **Attachment Loss on Retries:** Image attachments (`3 תמונות`) are dropped when a turn is held for correction.
   - **Stop vs Child Terminals:** `bots.stop(id)` stops the bot process but leaves active child terminals running without telling Noam or offering a 1-click stop for them.
   - **Retry Amplification & Silent Stalls:** No centralized cap preventing retry loops (Worker retry + Manager retry + Reply-Contract retry) or surfacing clear stall alerts when a helper produces zero output for >3 minutes.
   - **Legacy Bot Error Spam:** `c0075cf70f9b` logged `"This legacy bot needs an authenticated identity update..."` 7 consecutive times instead of auto-migrating or showing one clear Hebrew action.

---

## 1. Safety & Process Rules (MANDATORY — NEVER VIOLATE)

- **NEVER** kill, restart, or touch live terminals, the PTY daemon, or the running TermFleet desktop app.
- **NEVER** ship (`node scripts/tf-release.mjs ship`) or push (`git push`) without Noam's explicit approval.
- **NEVER** hand-edit `MASTER_PLAN.md` (use `node scripts/plan-door.mjs` if touching plan tasks).
- **Clean-tree shipping note:** When running `node scripts/private-check.mjs`, use a detached git worktree with `cp -al node_modules` and `mkdir -p .captures/termcontrol-mobile/dark` so untracked files in the main repo are preserved untouched.
- **Status wording:** Use ONLY `built / live / seen working` (`בנוי / חי / נראה עובד`).

---

## 2. Workstreams (Execute In Order)

### Phase 1 (P0) — Fix Blind Correction Retries & Fast Language Rewrite
**Files:**
- `termcontrol/bridge/bots.mjs` (`holdForCorrection` around line 1763, caller around lines 3797–3820)
- `termcontrol/bridge/reply-contract.mjs` (`questionLanguageProblem` lines 111–116, `replyProblem` lines 119–145)

**Required Changes:**
1. **Never drop the held `draft`:**
   - In `holdForCorrection(id, { draft, reason, stage, instruction, turnId, second })`, build a bounded `correctionPrompt` that includes BOTH `instruction` AND the exact held `draft` (capped at e.g. 2,500 chars, clearly delimited as `[HELD DRAFT — REWRITE THIS, DO NOT REPEAT TOOL WORK]\n<draft>\n[/HELD DRAFT]`).
   - In `questionLanguageProblem(ownerText, question)`, explicitly include `question.text` and every option in `question.options` inside the instruction (or ensure `draft` in `holdForCorrection` includes the serialized `[question: ...]` block).
2. **Stop wasting 2–3 minutes re-running full tool turns for pure language/format rewrites:**
   - For pure formatting/language holds (`card-language`, `language`, `labels`, `ids`), pass `--disallowedTools` / tool-free rewrite mode (or `sideCommand` style single-shot rewrite with `model_reasoning_effort="low"`) so a held Hebrew rewrite completes in **< 8 seconds** instead of spawning a new 2-minute tool session.
3. **Eliminate false-positive holds on honest read-only summaries:**
   - Audit `unprovenClaim` / `replyClaimProblem` (`bots.mjs:1777-1789`): reading a project folder or summarizing `MASTER_PLAN.md` (`"מצאתי את הפרויקט וקראתי את החלטותיך"`) is NOT a "fixed/ready" product claim and must NEVER be held.

**Verification (Phase 1):**
- Add unit tests in `termcontrol/test/reply-contract-correction.test.mjs`:
  - English question card in Hebrew chat → `holdForCorrection` queued instruction MUST contain the exact held question text and all option labels.
  - Honest read-only summary (`"בוצע: מצאתי את הפרויקט וקראתי את החלטותיך"`) → `replyClaimProblem` returns `null` (not held).
- Run `node --test termcontrol/test/reply-contract-correction.test.mjs` → must pass 100%.

---

### Phase 2 (P0) — Cut Prompt Bloat & Fix Thread Continuity (Latency)
**Files:**
- `termcontrol/bridge/bots.mjs` (prompt builder & session resume logic)
- `termcontrol/bridge/compact-action-evidence.mjs`

**Required Changes:**
1. **Audit why every turn in `fd70cd089db0/turn-timing.jsonl` logged `brain-thread-started`:**
   - Check why provider session resume (`sessionId` / Codex thread ID / Claude `--resume`) was not reused on turns 2–6 of `fd70cd089db0`. Fix session persistence so follow-up turns resume the existing thread instead of cold-starting and re-reading the repo.
2. **Slim down injected structured action evidence:**
   - In `compact-action-evidence.mjs` / prompt assembly, stop dumping raw JSON `event_rows` for completed tool calls (`command_execution`, `tool_returned_success`). Keep only open requests + last 3 high-signal state transitions. Target prompt overhead **< 2,500 chars** on normal turns.

**Verification (Phase 2):**
- Add a unit test verifying prompt size stays bounded (`< 3,500 chars` of system/evidence overhead even after 20 tool events) and that session resume ID is passed on turn 2+.

---

### Phase 3 (P1) — Clean Up Fast-Reply (`side-reply.mjs`) Noise
**Files:**
- `termcontrol/bridge/side-reply.mjs` (lines 26–115)
- `termcontrol/bridge/bots.mjs` (call site that triggers `side-reply`)

**Required Changes:**
1. **Stop triggering a slow parroting LLM `side-reply` on new work instructions / image attachments:**
   - If the incoming message contains attachments (images/files) OR is a new work directive (e.g., `/grill-me`, bug report, feature request) while a turn is busy, do **NOT** spawn an LLM side-responder that just paraphrases Noam's message back to him.
   - Instead, queue it directly and let the UI show a clean, instant, non-LLM status pill (`בתור · יטופל מיד`).
   - Reserve LLM `side-reply` strictly for short status/factual questions (`מה המצב?`, `איפה זה עומד?`, `למה...?`).
2. **Remove robotic internal plumbing from `withPassedOn()` (`side-reply.mjs:111-115`):**
   - Replace `"השאלה נשמרה בתור של העבודה; עדיין אין אישור שהעובד קרא אותה."` with a concise, human 1-line note (`"נכנס לתור העבודה."` / `"Queued for the worker."`) or omit when already shown in the UI badge.

**Verification (Phase 3):**
- Update/add unit tests in `termcontrol/test/side-reply*.test.mjs` verifying:
  - Message with attachments or `/grill-me` instruction skips LLM side-reply and queues cleanly.
  - Status question (`"מה המצב?"`) still gets an instant side answer.
  - No output contains `"עדיין אין אישור שהעובד קרא אותה"`.

---

### Phase 4 (P1) — Fix Chat UI: RTL Layout, `👀` Eyes Badge & Working Animation
**Files:**
- `termcontrol/app/index.html` (CSS around lines 542, 1231–1241, and message rendering around line 5132)

**Required Changes:**
1. **Fix detached `👀` badge (`.msg-seen`):**
   - Make `main .msg.user` align cleanly to the start/end with `main .msg.user .bubble { width: fit-content; max-width: min(82%, 640px); margin-inline-start: auto; }` so the bubble hugs the actual text.
   - Anchor `.msg-seen` cleanly right at the bubble corner (`inset-block-end: -10px; inset-inline-start: -8px;` or inline footer right under the bubble) so it is ALWAYS attached to the message, never floating in empty space.
2. **Fix clipped working animation:**
   - Replace the jarring `seen-blink` `scaleY(.15)` squish with a smooth, unclipped subtle pulse (`opacity: 0.65 ↔ 1` or gentle 3-dot wave) and ensure parent message containers have `overflow: visible` where badges sit.
3. **Fix Hebrew RTL + English path/code mixing:**
   - When the message text is predominantly Hebrew (or the chat locale is Hebrew), set `dir="rtl"` on the message bubble and `text-align: start`, while explicitly wrapping paths (`/media/...`, `~/...`), URLs, and slash commands (`/grill-me`) in `<bdi dir="ltr">` / `unicode-bidi: isolate; direction: ltr;` so they never flip Hebrew punctuation or shift the whole paragraph left.

**Verification (Phase 4):**
- Add a Playwright test (`tests/termcontrol-chat-ux.spec.ts`) rendering `termcontrol/app/index.html` with Hebrew + `/path/...` + `/grill-me` + working `👀` state:
  - Assert `bubbleBox.width < containerBox.width * 0.85` (hugs content).
  - Assert `👀` `.msg-seen` bounding box is within `<= 16px` of the user bubble's edge and is NOT clipped (`width >= 20 && height >= 20`).
  - Assert Hebrew paragraph has computed `direction === "rtl"` while path `<bdi>` has `direction === "ltr"`.
- Take before/after screenshots and visually inspect them.

---

### Phase 5 (P0) — Bot → Terminal Helper Orchestration (Start, Bidirectional Comms, Concurrency & Auto-Close)
**Files:**
- `termcontrol/bridge/bot-run.mjs` (lines 60–95 — standing delegation instructions)
- `scripts/termfleet-team.mjs` (`start`, `send`, `read`, `close`)
- `termcontrol/bridge/bot-events.mjs` (lines 315–350 — wake + close lifecycle)
- `termcontrol/bridge/bots.mjs` (helper reconciliation in `helpers.json`)

**Required Changes:**
1. **Fix `bot-run.mjs:67` ↔ `termfleet-team start` CLI mismatch:**
   - Update `bot-run.mjs` standing instructions so the exact required flags (`--provider`, `--model`, `--effort`, `--why`, `--cwd`, `--task`) match `scripts/termfleet-team.mjs` 100%, with concrete copy-pasteable examples for both Codex and Claude (and explicit guidance on when to pick Codex vs Claude and low/medium/high effort).
2. **Add crisp "Act Yourself vs Open Terminal" rules + concurrency cap:**
   - Clearly define in `bot-run.mjs`:
     - **Do yourself directly (no terminal):** quick read-only questions, checking status/git/files, 1-file tiny edits (< 10 lines).
     - **Open a terminal agent (`termfleet-team start`):** multi-file code changes, builds/tests, long investigations, or parallel independent workstreams.
     - **Concurrency limit:** Default to **1** terminal per task; open **2–3 max** ONLY for truly independent parallel tracks (enforce a soft/hard guard or clear warning in `termfleet-team start` if a bot already has `>= 4` live open helpers).
3. **Fix bidirectional communication & eliminate the 54% zombie helper leak:**
   - Audit why `133 / 245` helpers stayed `open` in `helpers.json`.
   - Reconcile stale/dead pane IDs automatically (`ended: true, endedReason: 'pane-gone'`) whenever `helpers()` or `bot-events.mjs` sees a pane no longer exists in the PTY daemon.
   - Ensure `bot-events.mjs` wake message after helper completion reliably triggers `termfleet-team read <pane>` → report to Noam → `termfleet-team close <pane>` (and verify `close` actually updates `helpers.json` to `ended: true`).

**Verification (Phase 5):**
- Add end-to-end orchestration test (`tests/termcontrol-bot-orchestration-e2e.test.mjs`) verifying:
  1. `bot-run.mjs` standing instructions include all flags required by `termfleet-team start` (`--provider`, `--model`, `--effort`, `--why`, `--task`).
  2. Full lifecycle: `start` → bidirectional `send` + `read` → `close` marks helper `ended: true` (0 leaks).
  3. Dead/gone pane reconciliation automatically marks orphaned helpers `ended: true` instead of leaving zombie `open` entries in `helpers.json`.

---

### Phase 6 (P1) — Project Auto-Binding, Attachment Persistence, Clean `Stop` & Stall/Quota Guardrails
**Files:**
- `termcontrol/bridge/bots.mjs` (`cwd` / `extraRoots`, `stop(id)`, attachment queueing, retry caps)
- `termcontrol/bridge/bot-events.mjs` (helper stall detection)
- `termcontrol/app/index.html` (Stop confirmation + optional "עצור גם טרמינלים" button)

**Required Changes:**
1. **Auto-bind project folder when owner pastes a valid project path:**
   - When a bot is in its default empty `BOTS_HOME/<name>` folder and the owner sends a message containing a valid existing project directory path (via `validAccessPath`), automatically add it to `extraRoots` (and update `cwd` if the bot has no other bound project yet) + confirm in one quiet line so the bot never asks "where is the project?" again.
2. **Preserve image/file attachments across retries and handoffs:**
   - Ensure `holdForCorrection` keeps the turn's attachment paths available if needed, and verify `termfleet-team start/send --image <path>` passes pictures cleanly to terminal helpers.
3. **Make `Stop` crystal-clear and safe:**
   - When `stop(id)` is triggered, clear pending correction/queued turns, post a clean Hebrew note (`"נעצר."`), and if the bot has live child terminals still running, explicitly note how many are running with a 1-click button to stop them too.
4. **Centralized retry budget & silent-stall surfacing (MAST guardrail):**
   - Cap automatic retries per owner message to **1** fast rewrite (never a loop-of-loops).
   - If a provider hits quota/rate-limit or a helper has no progress for > 3 minutes, surface a single plain Hebrew status line with the exact fallback action (never silent spinning or raw English error spam like `"This legacy bot needs an authenticated identity update"` repeated 7 times).

**Verification (Phase 6):**
- Add unit tests in `tests/termcontrol-bot-guardrails.test.mjs` verifying:
  - Pasting a valid project path to a fresh default-folder bot binds `extraRoots`/`cwd` automatically.
  - `stop(id)` cancels pending retries and reports live child terminals cleanly.
  - Automatic retries are strictly capped at 1 per turn (no retry amplification).

---

### Phase 7 (P2) — Final Full Gate & Handoff for Approval
1. Run all new unit + Playwright tests (`reply-contract-correction`, `side-reply`, `termcontrol-chat-ux`, `termcontrol-bot-orchestration-e2e`, `termcontrol-bot-guardrails`, `termcontrol-primary-buttons`).
2. Commit each phase cleanly on `codex/reliable-request-boundaries` and sync `main`.
3. Run `node scripts/verify-fix.mjs <regression-test>` and `node scripts/private-check.mjs` (from a clean worktree with `cp -al node_modules` and `mkdir -p .captures/termcontrol-mobile/dark`).
4. **STOP and ask Noam for explicit approval** before running `node scripts/tf-release.mjs ship --yes` (which will ship all 6 phases + the already-committed Option B button fix `73119acc` in ONE clean release!).

---

## 3. Ready-to-Paste Prompt for a Cheaper Agent

```text
Read and execute the systemic fix plan in:
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/docs/handoffs/2026-11-30-termcontrol-bots-systemic-fix-plan.md

Work phase by phase (Phases 1 → 2 → 3 → 4 → 5 → 6 → 7).
Verify each phase with real tests and screenshots before committing.
Follow all Safety & Process Rules in Section 1 strictly:
- Never touch live terminals or the PTY daemon.
- Stop before running `tf-release.mjs ship --yes` and report all verified results + screenshots to Noam for final ship approval.
```
