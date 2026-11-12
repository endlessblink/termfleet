# Agent terminals started by other agents get stuck before they begin

Date: 2026-11-12. Investigation only; no product code changed.

## Issue (Noam's words)

"right now each request of codex or claude in termfleet by external agents gets stuck on review hooks
apporval or something else. we need to make sure it never gets stuck for any reason relaiably."
(R-27297, R-27298)

## What happens vs expected

Expected: when an agent or a service (the Watchpost build manager, a bot, another terminal) starts a Codex
or Claude terminal with a task, the agent begins that task, or Noam gets one clear question.

What happens: the terminal opens and sits on a startup screen forever. Nobody is asked in a way that
reaches him, and each new request opens another terminal that stops at the same place.

## Reproduction (live state, 12 Nov 08:04, read-only)

`termfleet-team list` shows 15 agent terminals. `termfleet-team read <id>` on each:

- 13 show Codex's screen "Hooks need review / 2 hooks are new or changed / 1. Review hooks /
  2. Trust all and continue / 3. Continue without trusting". 12 of them are in the Freelance Desk folder;
  9 are titled "You are the release fixer for…" (started by the Watchpost build manager).
- 1 is a Desk helper whose last answer says the release owner "is still paused at Hooks need review".
- 1 is unrelated and idle.

Their cards read "unknown", not "waiting for you".

## End-to-end trace

| Hop | Where | What crosses it |
|---|---|---|
| Trigger | Watchpost `modules/build-manager.js:564-593` (`launchFixer`) | A failed release queues a fixer; settings say start Claude first, Codex as fallback (`view.json`, `projects.freelance-desk.fixer`) |
| Start | `scripts/termfleet-team.mjs:689-700` → `termfleet-child spawn` | Provider, folder, title, task file |
| Launch line | `src/lib/childTerminals.ts` `childStartupCommand` | The terminal runs plainly `claude '<task>'` or `codex '<task>'`; no startup flags |
| Claude attempt | `termcontrol/bridge/delivery.mjs:220-243` (`confirmStarted`) | After 90 s: "has not started its task: nothing is in its conversation yet". No screen is kept. Watchpost then closes that terminal (`build-manager.js:586`) |
| Codex attempt | Codex 0.164.0 startup | Two Desk hooks have no trust record in `~/.codex/config.toml` → "Hooks need review" |
| Auto-answer | `delivery.mjs:116-127` (`trustDecision`) | Only TermFleet's own hooks are answered; the Desk's are "foreign" → error "waiting for Noam to review 3 unknown hooks" |
| Result | `termfleet-team.mjs:731-733`, `build-manager.js:584-591` | Exit 3; fixer saved as "waiting"; the terminal is left open on the prompt |
| What Noam sees | The card | "unknown". No single question in his Waiting list |

## Root causes

1. **Hook approval is per terminal and can only be given inside a stuck terminal.** Codex stores a
   `trusted_hash` per hook entry under `[hooks.state."<file>:<event>:<group>:<index>"]` in
   `~/.codex/config.toml`. Two entries in `freelance-desk/.codex/hooks.json` have none:
   `PreToolUse 2 0` (`scripts/hooks/stash_guard.py`, commit a604e829, 10 Nov 08:42, plan 8.131) and
   `SessionStart 3 0` (`scripts/context_pack.py`, commit c6262ad9, 10 Nov 21:26, plan 5.4). Both were saved
   by agents doing work Noam approved. `~/.codex/config.toml` was last written on 9 Nov, so no approval has
   been recorded since. TermFleet's own Notification hook in `~/.codex/hooks.json` is also unrecorded.
   Every Codex terminal in that folder has stopped at the prompt since 10 Nov.
2. **The launch does not check before opening.** `childStartupCommand` starts the agent with no knowledge
   of whether a startup screen will block it; the check happens only after the terminal exists
   (`confirmStarted`), and its only outcomes are "press" or "error".
3. **The Claude attempt fails first, every time, for a reason nobody recorded** (unconfirmed). All 8 fixer
   records in the build manager's `queue.sqlite` start with the Claude line "did NOT start its task … nothing
   is in its conversation yet" and then fall back to Codex. No Claude session record containing the fixer task
   exists for those attempts. The screen is not saved and the terminal is closed, so the cause is lost.
   Candidates: a startup screen `trustDecision` does not recognise, a slow start under load (load average 12
   at the time of this check; four SessionStart hooks in that folder), or the usage gate.
4. **Stuck terminals pile up.** Fixers 5, 6, 7 are "resolved" and 1-4 "failed", yet their terminals are still
   open on the prompt; `endFixers` (`build-manager.js:598+`) closes only terminals of fixers in status
   "waiting". A new fixer is opened whenever the previous one is resolved or three hours old.

## Why nothing caught it

- This is a repeat. S2.82 noted it on 10 Nov 10:34; S2.100-S2.103 were planned on 11 Nov (R-26960) and none
  is built. Those tasks make the stop visible and ask once; none makes a start succeed.
- The card state for a terminal on a startup screen is "unknown" (S2.100, not built).
- A not-started helper keeps no picture of its screen, so the Claude cause cannot be read afterwards.
- The real-chat scorecard counts failed hand-offs in bot chats; starts made by a service (Watchpost) are
  outside it.
- No test starts a helper in a folder whose hooks changed.

## Research

- Codex 0.164.0, `codex --help` (installed binary): `--dangerously-bypass-hook-trust` — "Run enabled hooks
  without requiring persisted hook trust for this invocation. DANGEROUS. Intended only for automation that
  already vets hook sources." This is the vendor's own route for automated launches; it needs TermFleet to
  do the vetting.
- [Codex hooks documentation](https://developers.openai.com/codex/hooks): trust is recorded against the
  hook's current hash; new or changed hooks are skipped until reviewed; review is done with `/hooks`.
- [sidekick `codex_trust.rs`](https://docs.rs/crate/sidekick/0.7.0/source/src/codex_trust.rs) (third party):
  confirms the `[hooks.state."<key>"] trusted_hash = "sha256:…"` storage seen in the local config.
- [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp-servers): a project cannot approve its
  own servers in an untrusted folder; approval waits for the folder-trust dialog. So Claude has its own
  family of startup screens beyond folder trust (project server approval, permission-mode warning).
- Already in this codebase: `trustDecision` answers Claude's and Codex's folder-trust question when the
  folder sits inside a parent where Noam already trusts projects (`delivery.mjs:162-184`). The same idea
  (vet, then answer) applies to hooks.

## Decision needed from Noam

S2.101 (11 Nov) says "never auto-trust without Noam". Today's request says a start must never get stuck.
Both hold only under one of these rules:

- A. A hook saved in the project's own history by his agents counts as vetted; agent-started Codex terminals
  run with Codex's automation flag and never stop. A hook that is not saved, or sits outside the project and
  TermFleet, still asks him once.
- B. Every hook change asks him once (one card, not one per terminal); until he answers, no Codex terminal is
  opened in that folder and the work goes to Claude.

**Decided by Noam, 12 Nov (button answer): rule A.** Recorded as a note on S2.104.

## Follow-up the same day

**Codex (S2.104), shipped 08:47.** The hook review is answered when every waiting hook is TermFleet's own,
is in a trusted project's saved hooks file, or runs a script saved in a trusted project. Checked with the
real Codex opened privately in the Freelance Desk, with no task so no AI request: the review was shown, the
live rule answered it, Codex reached its prompt, trust records went from 84 to 86, and a second start showed
no review. The first real check, on the first shipped version, was still refused and exposed a second cause:
the installed copy did not recognise TermFleet's own status hook, because that hook lives in the project
folder and not in the installed copy.

**Claude (S2.105), cause found 09:01 with one real start Noam approved.** The app answered
`ok:false, "Claude launch denied: owner-approval-required"`. Two launch rules disagree:

- The start command's rule (`scripts/lib/provider-launch-policy.mjs`, decision D86 of 31 Oct: "Claude is always
  available; only a real, still-running 85% window holds it") allows the start.
- The terminal service's rule (`src-tauri/src/provider_launch_policy.rs`, from 28 Oct, extended 9 Nov by
  R-25659 "Allow resume only") refuses every new `claude` start and allows only the resume of a conversation
  that was live when the service stopped.

The launch records (`provider-policy/audit.jsonl`) show it one to one: 11 Nov, 11 Claude helper starts allowed
by the first rule and 11 refused by the second; 12 Nov, 4 and 4. The start command then ignored the refusal,
waited 90 seconds and said only "did NOT start its task"; that part is fixed (the reason is reported at once).
The rule itself lives in the terminal service: changing it needs a new build, and it takes effect only when
the terminal service is replaced, which stops the programs running in the open terminals.

## Tasks created

See MASTER_PLAN.md: S2.104 to S2.108.
