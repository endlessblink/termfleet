# Chat blockers fix: report (6 Dec 2026)

Branch `claude/chat-blockers-fix`, worktree `.worktrees/chat-blockers`, cut from `main` at `bb347b8a4`.
Not shipped, not pushed, live service not touched. `structural_failure_fix` is not ahead of `main` (0 commits), so nothing of Antigravity's is missing here.
Approval for this build was relayed by the manager session (Noam's button "כן, לתקן עכשיו"); this builder did not see the button itself.

## What was wrong, and what changed

### 1. Folder-trust card could never be answered (TF-231, reopened)

Cause: `startupMenuInputRequest` (agent-input.mjs) demanded the agent's process details, while `observeProviderPresence` (inventory.mjs) returned early with no process details for any pane without a conversation. A helper stuck on the trust screen never has a conversation, so the two could not both hold.

Change:
- `inventory.mjs`: a helper TermFleet launched itself (the terminal service names its managed agent) with no conversation yet is now walked like any other and observed as **`starting`** with its process id and start times, when exactly one agent process of the right kind runs in it and holds no conversation file. It is never `running`, so ordinary typing into it stays refused.
- `agent-input.mjs`: new `startupInputReach(pane, menuKind, key)` is the one answer to "may this start-screen key be typed, and if not, why". `startupMenuInputRequest` uses it and requires the `starting` proof. A refusal now carries a `code` and plain words; when the inventory could not prove the process, its own reason travels on.
- `send.mjs`: `answerScreenChoice` returns the reason in words and its `code`.
- `app/index.html`: the existing result line under a terminal card now says, in Hebrew or English, that nothing was typed, why (by code), and what to do next (try again in a few seconds, open the terminal on the computer, or stop the helper). No layout or look changed.
- New `bridge/helper-stop-note.mjs` + one call in `server.mjs`: after "Stop this helper" succeeds, the owning bot's chat gets one line: "עצרת את העוזר "…". המסוף שלו נסגר ושום דבר לא הוקלד בו. אם העבודה עדיין נחוצה, בקש אותה שוב מהבוט."
- No folder is trusted automatically; the startup policy is untouched.

### 2. "Yes, send it anyway" ran nothing and said nothing (TF-263, new)

Settled on his live chat first (read-only): Noam never got an answer through on a held card (his one tap at 14:05 was refused by the old preview-link gate). All five cards still open in the live Income-Zen chat point at waiting rows in state `moved` with their hold still on them. They were moved by the two bot pauses at 17:43 and 17:59 (the crash of item 3): `queues.hold()` swept every open row aside "for Retry", including rows that wait on his answer, and the second pause then overwrote the first pause's saved list. `answerHeldOwner` looks only at open rows, found none, and did nothing. So the failure is real for him today, not an effect of the private copy.

Change:
- `waiting-list.mjs`: `hold()` no longer moves a row that waits on his judgement. It stays open with its card.
- `owner-request-admission.mjs`:
  - `answerHeldOwner` finds the card's row wherever it is. A row a pause moved aside with its hold still on it (so it never started) opens again under its own id; its words come from the row, else from the card, else from his own original message. Its words are removed from the pause's saved Retry list so they cannot run twice. The normal acknowledgement row ("ההודעה התקבלה.") is written, then the turn runs as an ordinary turn.
  - New cards carry the exact words they ask about (`ownerHold.words`).
  - "Drop it" writes one line: "ההודעה שלך "…" בוטלה ולא תישלח לבוט."
  - Putting the card away (remove, or "כבר עניתי") writes one line at the moment he does it: "סגרת את השאלה, ולכן ההודעה שלך "…" לא נשלחה לבוט." (`putHeldCardAway`, called from `bots.resolveQuestion`, re-checked by the sweep). Before, "כבר עניתי" on an open held row would have raised the same card again at the next sweep.
  - The card's language now comes from the one Hebrew-chat answer (item 3).

### 3. `this.lastOwnerText is not a function` (TF-264, new)

Cause: commit `0876081e3` asked "is this a Hebrew chat" through a helper that exists nowhere.

Change:
- New `bridge/chat-language.mjs`: `isHebrewChat(bots, id)` is the one answer (any of his last five typed messages has Hebrew; card taps do not count; it cannot throw). `Bots.isHebrewChat` delegates to it; `bot-result-publication.mjs` and the held-card wording use it. No caller of `lastOwnerText` remains.
- `pauseAfterFailure(bots, id, task, error)` is the one door `drain()` uses when anything inside the bridge throws while a turn finishes. The chat line is plain, in his language ("העבודה נעצרה בגלל תקלה פנימית אצלנו, לא בגלל ההודעה שלך. ההודעה שמורה; אפשר לשלוח אותה שוב."); the raw exception goes to `blocked.detail` and the bot's `last-run.log`, never into the chat.
- `bot-run.mjs`: the sign-in recogniser now also matches Claude's own words "Invalid API key · Please run /login", so that case shows the existing Hebrew sign-in guidance instead of the raw text. (Found in the dogfood; same path.)

`bots.mjs` is an oversized file: the new logic lives in `chat-language.mjs`, `helper-stop-note.mjs` and `owner-request-admission.mjs`; `bots.mjs` gained two one-line methods, one import pair and a five-line call in `resolveQuestion`, and lost the old inline pause wording.

## Which test proves each

All three files drive the real code and failed **by assertion** on `bb347b8a4` before the fix (checked before any product edit).

| fix | test file | what it drives |
|---|---|---|
| 1 | `termcontrol/test/chat-blockers-trust-card.test.mjs` (4 tests) | A real process shaped like a TermFleet-launched Codex helper, the real `observeProviderPresence` over `/proc`, the real card from the 6 Dec screen text, the real `answerScreenChoice` with its real default write. Only the terminal service's socket is a recorder. Asserts the key arrives as `writeStartupMenuInput`, that ordinary typing stays refused, that a refusal carries code and words, and that Stop leaves one line. |
| 2 | `termcontrol/test/chat-blockers-held-card.test.mjs` (6 tests) | Real `Bots`, fake engine. A real pause (`holdProviderWork`) then his tap; a row already moved aside as in his live chat; a card with no saved words; drop; remove; "already answered". Asserts exactly one run of his original words, the acknowledgement row, and one Hebrew line per outcome. |
| 3 | `termcontrol/test/chat-blockers-hebrew-chat.test.mjs` (3 tests) | Real `Bots`. The Hebrew answer for English and Hebrew chats; an expired sign-in ends as one Hebrew line with no pause; a thrown bridge error pauses with a plain Hebrew line and keeps the raw text out of the chat. |

One existing test was corrected: `startup-input-boundary.test.mjs` modelled a helper with no conversation as `running`, a shape the inventory never produces; it now says `starting`.

## Full `termcontrol` suite, stated honestly

Run with real AI blocked (fake `claude`/`codex` first in PATH), 695 files, concurrency 4, before the last two small edits:
- 4,132 tests: **4,082 pass, 42 fail, 3 cancelled, 5 skipped** (502 s).
- The 37 files holding those 45 were re-run calmly on this branch and on unchanged `main` (`.worktrees/merge-main`). **44 of the 45 fail identically on unchanged `main`** (pre-existing; mostly browser tests such as "his message shows eyes while the bot works", "buried unanswered questions keep exact jump…", "attention explains current reason…", plus "refusing to write the real plan database inside a test run"). The full list of names is in `docs/handoffs/2026-12-06-chat-blockers-preexisting-failures.md`.
- The 45th was caused by this change (the `startup-input-boundary` fixture above) and is fixed.
- After the last edits, the 41 other test files that touch questions, held messages, the waiting list, pauses, start screens or provider presence were run again: **510 of 510 pass**. The three new files: **13 of 13 pass**.
- The whole 695-file suite was not run a second time after the last two edits; the manager's ship check should run it.

## Dogfood of the fix (private bridge from this worktree, copies of his chats, headless)

Screenshots: `docs/audits/2026-12-06-dogfood-chat/fix-*.png` (main checkout, and committed on this branch).
- Phone, his rebuilt screen before: `fix-01-phone-before.png`. "Trust and continue": the stand-in terminal service received `writeStartupMenuInput`, key `1`; the card closed (`fix-02`). "Back": key `2` arrived (`fix-11`).
- Phone, legacy orphaned card, "Yes, send it anyway": "חושב" within a second, the engine received his original words, the bot answered (`fix-03`, `fix-04`). "No, drop it": the line appears (`fix-05`). "כבר עניתי": the line appears at once (`fix-06`).
- Computer size: "Stop this helper" leaves the line (`fix-08`); expired sign-in shows "פג תוקף ההתחברות ל־Claude במחשב…" (`fix-10`).
- Not pressed in the dogfood: a refused trust tap in the app (covered by the bridge test and by reading the new line's code path only).

## Not proven, and known limits

- **The real terminal service.** The key now reaches the service as `writeStartupMenuInput` with the helper's process proof. Whether the real Rust service accepts it for a real Codex start screen was not tested here (no real terminals were touched). If the service refuses, its refusal now reaches the card with a reason.
- **His real chats.** Nothing is proven there until this ships and he taps: one trust card, one "send it anyway". The five cards open in his live chat today are the "moved aside" case the second and third held-card tests cover.
- **For those five legacy cards the words sent are his own original message**, which for the "impeccable" card is his typed "עיצוב מזעזע… /impeccable", not the expanded skill text the card quotes. That is deliberate (it is what he wrote), but the card text and what runs differ for that one card.
- **Existing cards stay English** (their text is frozen when written). Only new cards and the new lines are Hebrew. Not in this scope.
- The new lines land in the conversation above the pinned waiting card, so on the phone he may need to scroll up to see them. The pinning is the layout finding from the dogfood report, not changed here.
- The sign-in guidance says "לחץ "לנסות שוב""; whether that button is on screen in that state was not checked (pre-existing wording).
- A second pause still overwrites the first pause's saved Retry list for ordinary (not held-for-him) rows. Seen while tracing; not in scope; worth its own issue.
- Any typed message of his still closes every open card as "answered" (question-state.mjs). With held rows now staying open, the existing sweep raises such a card again, which is the behaviour the existing test "a typed message does not release a held message" expects.
- `MASTER_PLAN.md` notes were recorded through the plan door from the main checkout (S2.106, S2.160); in this worktree the door reports a drift and refuses.
- Issue records: TF-231, TF-263 and TF-264 are at `verifying` on this branch's registry. The main checkout's registry is a different, uncommitted copy (it has a TF-252 this branch lacks); they will need reconciling at merge.
