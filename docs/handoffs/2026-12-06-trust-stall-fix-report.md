# Trust-stall fix report — 6 Dec 2026 (TF-231, S2.106)

Builder session on branch `claude/trust-stall-fix-bf86b9` (worktree `.claude/worktrees/trust-stall-fix-bf86b9`), based on
`cab0b61fb` (the live release `unify-cab0b61fbf`). Not shipped, not pushed, not merged; `main` not moved.

## Outcome in one line

A helper stuck before its first turn now ends, within the 2-minute stall window, in exactly one of two outcomes: a logged
automatic answer (only for a prompt on Noam's existing approved list), or one "Needs you" card that says the question, the
folder and offers Stop. A refused write shows its reason on that card. An unknown or unreadable start screen still gets
the card.

## What was wrong (measured)

The last `not-started` entry of `~/.config/termcontrol/startup-watch.jsonl` (Income-Zen helper, 6 Dec) shows Codex's
screen: `Trust this folder? …` / `› 1. Trust and continue` / `2. Back to Agent Command Center` / `enter continue · esc back`.
Both readers of that screen were tied to the wording of lines other than the question:

1. `codexFolderTrustPrompt` (delivery.mjs) required option 2 to read exactly `Quit` → no decision.
2. `screenPromptAsk` (asks.mjs) required the footer to read `esc skip|esc quit|Esc to cancel` → no menu, so no card in
   Needs you, no card in the bot chat, nothing for the watch to answer.
3. TF-231: when an answer was decided and its write refused, the refusal ended as a log line only.

So the watch wrote `waitingFor: "unknown"` and nothing else happened (23 times, 15 on 6 Dec).

## What changed (rule replaced, not a wording patch)

| File | Change |
| --- | --- |
| `termcontrol/bridge/startup-stall.mjs` (new, 21 lines) | One record of agents that stalled before their first turn (since, refusal reason). |
| `termcontrol/bridge/asks.mjs` | `startupCard(pane, screen)`: the single card for a not-begun agent — question (cut at its `?`), `Folder: <path>` (path line on screen, else the pane's folder), the menu's own choices, plus `Stop this helper`; with no readable menu but a recorded stall, a card with the question its screen shows (or "has not started") and Stop. `pendingAsk` returns it. `screenPromptAsk`: for an agent that has not begun, a one-line footer of any wording is accepted, but then the question itself must be a startup question (`STARTUP_HEADING`). Panes with a conversation are unchanged. |
| `termcontrol/bridge/delivery.mjs` | `codexFolderTrustPrompt` recognises the question plus its drawn `Trust and continue` choice; the other choice's wording no longer matters. The approved list (`trustDecision`, `trustedFolderRoots`) is unchanged — `~/TermFleet/bots/` was NOT added anywhere. |
| `termcontrol/bridge/startup-watch.mjs` | At the stall mark every not-begun terminal is recorded in the stall record and its log entry carries the `card` (id, title, detail, options). A failed answer marks the stall with its reason and puts the card on the `answered` entry; a gate refusal (nothing typed) is not retried. A blank/unreadable screen still reaches its card. Stall records are cleared when the terminal begins or closes. |
| `termcontrol/bridge/send.mjs` | `answerScreenChoice`: `stop` on a startup card closes that terminal (`killSession`, user-requested) and types nothing; the cursor-row check no longer needs a known footer; an input-gate refusal returns its `reason` and `notSent` (only when no key was typed). |
| `termcontrol/bridge/agent-input.mjs` | Plain words for the start-screen gate's refusal codes; `refusalWords()`. |
| `termcontrol/bridge/bot-events.mjs` | The helper card in the bot chat uses the same `startupCard` (one line). |

No change to `bots.mjs` or `server.mjs`. No new screen design: the card is the existing terminal-question card / Needs-you
state with one more button (`Stop this helper`) and a `Folder:` line in its detail text.

## Commits

- `144059979` fix(bots): a helper stuck before its first turn always ends in a logged answer or one card (TF-231, S2.106)
- `8084272f3` fix(bots): the startup card only takes over for an agent that has not begun (TF-231)
- (this report) docs commit — the branch tip

Bookkeeping: `npm run issues -- show TF-231` read; S2.106 named; cause recorded with `termfleet-plan cause … --test
termcontrol/test/startup-stall-card.test.mjs`; TF-231 moved reproducing → guarded → fixing → verifying with evidence.
The plan-door note on S2.106 was REFUSED with `DRIFT` (MASTER_PLAN.md differs from plan database generation 1183 on the
S1.7 line) — not caused by this work and not repaired here; the manager should record the note after the drift is fixed.

## Proof

New test `termcontrol/test/startup-stall-card.test.mjs`, 5 cases, all on stand-in Codex panes with no conversation id:

1. Today's exact Income-Zen screen, folder not approved → no answer; one `not-started` entry with a card: title
   `Trust this folder?`, detail with the folder path, a Stop; `pendingAsk` returns the same card id.
2. Today's screen in an approved folder (test-only approved root) → exactly one logged answer (`choice 1`) through the real
   `answerScreenChoice`; no card.
3. TF-231: approved answer whose write the real `startupMenuInputRequest` refuses → one card whose detail says
   "TermFleet could not answer it automatically: it was not started by TermFleet…"; Needs you shows it.
4. A different, unknown start screen → one card with its question, the folder, and only Stop.
5. Stop on that card closes the terminal and types nothing.

- On `cab0b61fb` (extracted tree + this test file): 5/5 fail with `ERR_ASSERTION` (no crash, no missing import, no timeout).
- On the branch: 5/5 pass.
- Existing startup-watch, startup-menu, folder-trust, screen-prompt-trust, agent-input, delivery tests: 80/80 pass.
- Full suite `node --test --test-concurrency=4 termcontrol/test/*.test.mjs` (4113 tests), run in this worktree on
  `cab0b61fb` (+ the new test file) and on the branch:
  - `cab0b61fb`: 46 fail, 3 cancelled (includes the 5 new cases).
  - First branch run: 7 new-only failures. Re-run alone: `stuck-reaches-chat` "a menu on screen gets its card even when
    the status never said waiting" was real (a working agent with no recorded conversation got the startup card) →
    fixed in `8084272f3`; `engine-restart-correlation` (4), `bot-message-delete` (1), `owner-assignment-review-process`
    (1) pass alone (load flakes).
  - Final branch run at `8084272f3`: 42 fail, 4 cancelled. New-only vs `cab0b61fb`: `bot-browser` "a bot that cannot
    start Chrome itself…", `start-door` "an unconfirmed intent prevents native request publication", `new-bot-steps`
    "small 320…" — each file passes alone (7/7, 7/7, 4/4); none touches the changed modules. No new failure remains.
  - Focused set after the last commit (startup-*, stuck-reaches-chat, folder-trust, screen-prompt-trust, agent-input,
    delivery-*, site-consent, saved-project-hooks, engine-restart-correlation, bot-message-delete): 141/141 pass.

## Deviations

- Two existing assertions changed on purpose (Stop added to every startup card, per D88):
  `startup-watch-card.test.mjs` (keys now end with `stop`) and `startup-menu-end-to-end.test.mjs` (labels end with
  `Stop this helper`).
- The stall log entry keeps `action: "not-started"` (other readers use it) and adds a `card` field instead of a new action.
- A working agent (turn `working` or producing) that has no recorded conversation keeps its ordinary prompt card, without
  Stop or the folder line; only an agent that has not begun gets the startup card.
- The first attempt at a baseline in an extracted copy of `cab0b61fb` hung on `desk-http.test.mjs` (no git checkout) and
  was stopped; the baseline used above was run inside this worktree with `termcontrol/` switched to `cab0b61fb` and
  restored afterwards (worktree clean apart from this report).

## Not proven

- Not run against the live bridge or a real Codex terminal (freeze rules: no live bridge, no headed runs). Whether the live
  daemon accepts `writeStartupMenuInput` for a bot-started Income-Zen helper is not shown here; if it refuses, the card now
  says why instead of staying silent.
- The phone rendering of the extra `Stop this helper` button and the `Folder:` line was not looked at.
- "Fixed in Noam's real chats" needs the scorecard after a ship: the count of `not-started` entries without a `card`
  should go to zero, and each stalled helper should show one card.
- Whether bot folders under `~/TermFleet/bots/` should be auto-trusted stays Noam's open decision; today they get the card.
