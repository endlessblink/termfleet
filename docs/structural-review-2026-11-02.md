# Structural review: why the same kinds of failure keep coming back

Written 2 Nov 2026 after today's failures. Facts are from the code and from Noam's real chats. Nothing in the plan is built yet.

## What I found: eight structural weaknesses

1. **One huge object does everything.** The bot engine is one 4,300-line file: it receives messages, builds the prompt, runs the model, rewrites the reply and saves state. A change anywhere can hit anything. Behind every "fixed X, broke Y" today.
2. **Behaviour is steered by pasted prompt text and by regex-reading the model's answer.** About 46 separate places append instructions to the prompt, and several tag formats ([done-when], [met], [order-done], [done: R-..]) are scraped back out with patterns. There is no agreed format, so a missed pattern fails silently. Behind the promised check times that slipped through and the "in_progress" jargon.
3. **Messages do not carry who sent them.** A routine, an agent and Noam are stored as the same kind of row. This was the mistake made today: scheduled routines were treated as his requests, so bots "only defined checks". Behind Freelance-desk_dev not doing the work.
4. **One 1,100-line file per bot mixes four different things:** settings, the current conversation, the open order and every helper event. Many places read it, change it and write it back, with no single owner. Risk: lost updates and stale flags.
5. **"Did the agent finish?" is a 30-second poll with memory.** It leans on several signals (the terminal hook, the screen, the pane state, the chat record) and keeps what it saw only in memory, so a restart forgets it. Behind the dust finish never reaching him.
6. **One silent global off-switch.** A single stuck, unconfirmed message paused every automatic action for 17 hours and nobody was told. Behind no finished rows, no wakes, no progress, no reminders.
7. **Changes go live for everything at once, proven only by tests with stand-ins.** Work Orders were turned on for all bots in one step. The tests passed because they never use real chats. The "private check" even depends on live data (it failed because a coach had an unanswered message). Behind today's mistake.
8. **"Done" is decided by the agent, not by evidence Noam can see.** The ship steps are a chain run by hand; one wrong connector today shipped after a failed check. Nothing forces a real event on his real chat before "done" is said. Behind him finding every failure himself.

## The structural plan (each step ships alone and ends with proof on his real chats)

- **Step 0, first: safety net.**
  - A check every minute that sends a red notice when automation is paused over 2 minutes, an agent finished with no row within 3 minutes, an open order sits idle, or a reply promises a time.
  - A daily scorecard from real chats.
  - Rollout rule: any new behaviour is on for ONE bot for 24 hours and compared before it reaches the others.
  - A ship command that stops on any failed check (no hand-made chain); the private check made independent of live data.
  - The "seen it" gate: nothing is marked done without the real event in his chat, a passing screen check and a clean scorecard.
- **Step 1: know who sent it.** Every row carries its origin: Noam, routine, agent or system. Only his own messages can create an order or count as his words. Old rows are labelled once, from the record.
- **Step 2: one prompt builder.** Replace the ad-hoc appends with one function that builds a turn from named, ordered sections. Each section has a test and an owner. A new instruction is a new section, never another append.
- **Step 3: one agreed reply format.** One structured block from the bot (checks, met, done, blocker), parsed and validated in one place. A malformed block is a loud error to the system, never silently ignored. All the tag scrapers are removed.
- **Step 4: split the bot's state.** Settings, conversation, open order and helper events become separate stores, each with exactly one writer and atomic saves. The Work Order becomes its own module with a clear life cycle: proposed, confirmed, working, blocked, done.
- **Step 5: event log instead of poll-and-memory.** Every agent event (finished, blocked, denied) is written once to a durable log. "Who is owed a report" is computed from the log, so restarts, pauses and silent signals cannot lose one. A pause is always visible.
- **Step 6: real-chat tests.** Record real conversations and replay them against every change; the actual dust, scan and routine cases become permanent tests. Flaky browser tests are separated so a red result always means something.

## Recommendation

Do Step 0 and Step 1 first, in that order: they stop new damage and remove the exact mistake made today. Steps 2 to 5 follow one at a time, each ending with proof on his real chats, never with "tests pass". Nothing is turned on for all bots at once again.
