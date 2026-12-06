# S2.160 / TF-252 — a held owner message never rests in silence: build report (6 Dec 2026)

Branch `claude/vigorous-curie-9668c2`, based on `structural_failure_fix` @ `8b6c1d953`.
Commits: `b49638658` (the fix), `c08c86bf1` (regressions found by the existing admission suite, fixed), and this report.
Not shipped, not pushed, not merged; no live bot file, bridge, daemon or app was touched.

## What changed

- **Typed hold** (`termcontrol/bridge/owner-request-admission.mjs`). `hold()` records `holdKind`, `heldAt`, and for a temporary hold `holdUntil` (the condition that ends it).
  - Temporary: "waiting for the current blocker" and "admission is unavailable" (an error caught by `catch`). Re-checked on every drain. If one rests past 3 minutes while nothing runs and no real question is open, the sweep turns it into a question.
  - Judgement: missing authority, changed identity, unconfirmed receipt, "cannot be renewed". Exactly one question card is created at once, with his words and two answers: "Yes, send it anyway" / "No, drop it". These are consent options, so text he types never closes the card.
- **His answer** (`answerHeldOwner`, called from `Bots.send`):
  - Send: the saved words run once as an ordinary turn tied to his answer (`ownerRelease`). No task grant is minted.
  - Drop: the row is cancelled.
  - His own typed words on the card: the row is cancelled and his words go on as his answer.
  - Dismissing the card from the phone counts as drop, and the message is never asked about again.
- **Sweep invariant** (`Bots.kick`). The 5 Dec `runnable` filter is removed. Escalation runs first, then the drain. A held row that has its own card raises no alarm. A temporary hold counts for the 3-minute alarm unless he has a real question open.
- **Visibility**:
  - `summary()` reports `heldOwnerMessages`, and shows "Needs you" whenever it is above 0.
  - `npm run doctor` adds a "Held owner messages" line. It fails when a held message has no question to him.
  - The real-use scorecard adds `held` and `held_silent` columns. `held_silent` counts toward "Things Noam would have hit".
- **Cards stay out of other work**. A held-message card is the bridge's question about one waiting row, not the bot's question. It is excluded from:
  - `pendingChatQuestions`, so later owner requests still start;
  - the prompt's open-question list and the saved question states, because without this, held message B's words leaked into turn C and the fake model did B's work.
- **Batch integrity**. A batch leader on a temporary hold keeps its batch together. The gate no longer re-tries the rest alone, which would hold a member only because its batch was incomplete.
- No new screen design: the existing question card and the existing "Needs you" state.

## Two deviations from the brief (on purpose)

1. **A judgement-held row is still re-checked by the same exact gate on every drain.** If it re-admits unchanged, it runs and the bridge withdraws its card (an internal dismissal).
   - Why: `ownerReturnScope` turns a read error into `false`, so "identity changed" can be a passing read failure. The existing restart and recovery tests depend on this re-check.
   - Nothing held runs on anything weaker than the original exact admission or his tap.
2. **An error caught by `catch` is a temporary hold, not an immediate question.** It becomes a question after 3 minutes if it does not clear. Same reason: the existing batch-restart recovery tests.

## Proof

- **Proof test, written first**: `termcontrol/test/held-owner-message-never-silent.test.mjs`.
  - It covers one case per hold reason (authority, identity, an unannotated open row, blocker, receipt, error), plus send-anyway, drop, exact re-admission, dismissal, and a typed message that must not release the held one.
  - Old code: 0/11 pass. Every hold case fails by assertion with "rests in silence after 3+ minutes (no reply, no question, no visible failure)". None fails by crash or timeout.
  - This branch: 11/11 pass.
- **`queued-owner-admission.test.mjs`**: 86/86 on the old code; 22 failures on the first commit; 86/86 after `c08c86bf1`.
- **Full bot-layer suite**: `node --test --test-concurrency=4 termcontrol/test/*.test.mjs`, run on this branch and on a `git archive` copy of the base commit, same machine.

  | Run | Tests | Pass | Fail |
  |---|---|---|---|
  | New (this branch, 11 more tests) | 4107 | 4055 | 44 |
  | Old (base commit) | 4096 | 4044 | 44 |

  - Every failing test fails on both except one on each side.
  - New-only: "the existing quiet sweep delivers a later provider completion without another owner message". It passes alone on both old and new code (31/31): load-sensitive.
  - Old-only: "tool calls become plain actions; reads and checks are not recorded".
  - The 44 shared failures are mostly browser and screen tests that also fail on the old code in this environment.
- **Income-Zen replay on a copy.** The copy holds the bot folder, `provider-state.json` and the requirements ledger. The owner-words signing key was not copied. Start-up and sweep were driven by the real `Bots` class with a fake engine.
  - Before: 8 held, 0 asked. After: 8 held, 8 asked, 0 silent.
  - 0 model turns ran.
  - The live `chat.jsonl` is byte-identical before and after (same SHA-256).
- **Doctor on the live data today** (read-only): "8 message(s) of Noam's held with no question to him (99d8f8a371b9: 8)".
- Evidence files are in the shared notes folder of the manager session: `s2160-proof-test-on-old-code.txt`, `s2160-proof-test-on-fix.txt`, `s2160-income-zen-replay.txt`, `s2160-replay-held.mjs`, `s2160-handover.md`.

## Not proven / open

- Not shipped, so there is no real-chat proof. Per the repo rule the fix is "built, not yet proven" until the scorecard for the week after ship shows no held message without a question.
- Card text is English with his Hebrew words quoted. The wording is not reviewed by Noam.
- If a bot is no longer on Codex, `missingOwnerIntent` passes a legacy "authority" row as ordinary. This rule existed before this change. In that state a held authority row could run without his tap. It showed up only when the replay copy lacked `provider-state.json`.
- Other conservative gates still count held cards as open questions: coordination readiness, the continuation-file runner, and the server's `questionsClear`. They wait for his answer rather than block silently.
- Issue TF-252 has no evidence or state change recorded yet. That is the manager's registry step.
