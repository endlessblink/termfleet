# Decisions (Noam, grill session 2026-10-31)

Source of truth for this rebuild. Every agent reads this first. Structure before anything; no symptom fixes.

Scope (decided): rebuild the chat app and the message core; keep the terminals and desktop app, but check their reliability for real first. Keep the Grok Bot look and feel. New chat ships as a second link next to the old one; becomes default only after the real-use scorecard improves and Noam approves. "Done" = real chats + Noam trying it, never tests alone. The plan owns the work; one agent per piece at a time.

Foundations (agreed frame): (1) one record of everything with ids and one writer; (2) agents report events, nothing guesses from screen text or text matching; (3) the chat only displays the record, one screen for bots and terminals; (4) bots wake only on real events, no timers.

## D1 — The one record REPLACES the old stores
Chat files, request ledger, saved owner words, question cards, hand-off and helper records stop being separate stores. One append-only record per conversation, one writer; every message, hand-off, helper result, question and request has its own id. Request list, question cards and chat are views of it. Old history is copied in once, read-only, with a backup; the old app keeps running on the old stores until the switch.
Rejected: "sit on top" — keeps many writers, the record would have to catch up and guess (the cause of this week's drift).

## D2 — Agents report events directly
Each message delivered to a terminal agent carries its id. The agent's own hooks (Claude, Codex; OpenCode plugin) write received / working / waiting / finished for that id to the one writer. Agents without working hooks show "unknown" — never a guess from screen text, log text or timing. Reading agent logs is allowed only to copy in old history, never for live state.
Rejected: app reads agent logs live — lags, breaks on format changes, and is the text-guessing that caused unrecognized messages.

## D3 — One chat screen for bots and terminals
One screen, built once, draws every conversation from the record. Bot-only parts (questions, routines) and terminal-only parts are sections of the same screen, shown when the record has them. Replaces today's three separate chat drawings.
Rejected: separate screens — they drift apart again.

## D4 — Each item's kind is stamped when written
The writer records the kind (owner message, bot answer, agent-to-agent hand-off, helper result, status/progress, question, delivery event) from who sent it and through which path. The screen never infers kind from text, prefixes or similarity. Old items without a kind are shown plainly as "unknown kind", never reclassified by guessing.
Rejected: screen works it out — text guessing is what shows hand-off walls and delivery codes today.

## D5 — What wakes a bot, and what is only shown to Noam
Rule: SHOWN = visible to Noam on screen from the record, costs no tokens. WAKES = the bot gets a turn because judgment is needed. Decided: helper progress is shown live and the bot sleeps; "wrong direction" is reviewed at each milestone, and at least every 30 minutes of continuous work.

| # | What happens | Shown to Noam | Wakes the bot |
|---|---|---|---|
| 1 | Helper received its task | yes | no |
| 2 | Helper starts or finishes a step ("step 3 of 7: …") | yes, live | no |
| 3 | Helper asks something | yes, as a card if it is Noam's call | yes, if the bot may answer it (folder trust, routine permission) |
| 4 | Helper working but quiet too long (no step, no running tool) | yes, "quiet for N min" | yes, to check on it |
| 5 | Helper crashed or closed | yes | yes |
| 6 | Helper hit a usage limit or was refused | yes | yes, to move the work to the backup |
| 7 | Helper finished with a result | yes | yes, to report it |
| 8 | Helper says finished but shows no proof | yes | yes, to send it back |
| 9 | Helper may be heading the wrong way | yes, the review's verdict | yes, at each milestone and at least every 30 min of work |
| 10 | Second helper for the same task or folder | yes, "blocked: already running" | no, blocked before it starts |
| 11 | The bot's own turn fails | yes, one plain line | no, it switches to the backup itself |
| 12 | Bot idle with unfinished requests | yes, in the request list | no (no hourly reminders) |
| 13 | Noam's message, answer or approval | — | yes; Stop halts at once |
| 14 | Noam's own scheduled routines | — | yes, at the times he set |
| 15 | A message not received in time | yes, once | yes, the sender |

Noam: "Complete for now" — new cases are added as they show up in real use.

## D6 — If the writer is down, reports wait in a local outbox
An agent's report (received, finished, …) that cannot reach the one writer is saved in a small local outbox and delivered once, in order, when the service is back. Event ids make re-delivery harmless (never doubled). Nothing is dropped.

## D7 — No hidden queues
Every waiting item is a visible state in the record: waiting (position, and why), running, answered, failed (why). The same item can never be queued twice (ids). Proof it is needed (31 Oct 10:58): Freelance-desk_dev held 8 messages in a hidden list for hours with no error — an old "lets stop for the time being", the daily reliability check twice, the lean-ctx skill request twice, and three copies of the hourly reminder — while Noam saw only 👀.

## D8 — The wake rules are a list, not code
The table in D5 lives as data the service reads, not as logic spread through the code. Adding, changing or removing a row needs no code change and cannot break other rows. An event with no row is shown to Noam and wakes nobody. Every row has its own test case, and each change to the list is recorded with who made it and when.

## D9 — The terminal reliability check runs in parallel
A separate agent checks the terminals for real (copies and private screens only; Noam's running terminals untouched) while the record is built. Anything found broken is fixed at its root before the new chat goes live.

## D10 — Record format first, then the rest in parallel
The exact shape of the one record (items, ids, kinds, states, events) is written and approved as its own short spec first. Agent reports, the chat screen and the wake rules are then built in parallel against that spec, so no piece invents its own idea of the record.

## D11 — Usage and limits are facts with a time, never stale guesses
Noam (31 Oct): the Claude meter showed 0% left although the allowance reset yesterday (really 6% used). Usage/limit readings are recorded with their source and the time they were read. A reading older than its refresh window is shown as "not known since <time>" and never blocks work or switches a bot to backup by itself.

## D12 — Spend as few tokens as possible on every model, without losing reliability or speed
Design rule for every piece: a bot turn happens only when a wake rule (D5/D8) needs judgment; progress is shown from the record without bot turns; hand-offs carry the task and a pointer to the record, not long instruction blocks; a bot's context is built from the relevant record items, not by re-reading whole chat histories; nothing is sent twice. Each piece reports its token cost per real-chat day on the scorecard.

## D13 — Codex's unshipped chat patches are parked
Saved aside, never shipped. Its message-ID contract and delivery-receipt work feed the record spec (D10).

## D14 — Builders are mixed by piece
Each piece goes to whichever agent fits it and has allowance (Claude or Codex), one agent per piece at a time. The Claude planning session keeps this plan and checks every piece against it before it ships.

## Carried over unchanged (existing rules the rebuild must keep)
Approvals and "Noam's own words" stay verified as today; agent text never becomes Noam's approval. Stop halts a bot at once. No real AI calls from tests; never push to GitHub; Noam's terminals are never closed or typed into by the checks.

## Next
Write the record-format spec (D10) for Noam's approval; then start the terminal check (D9) and the parallel pieces.
