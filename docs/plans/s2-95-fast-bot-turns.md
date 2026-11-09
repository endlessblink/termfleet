# S2.95 — Bot answers that start in seconds (engineering plan, not built)

Noam, 9 Nov (R-25979): "the speed must be much much faster".

## In plain words

Today every message to a bot starts the bot's engine from zero and makes it load the
whole conversation again before it can do anything. That is the dead time at the start
of every turn. The fix is to keep one engine running per bot, with the conversation
already loaded, so a new message goes straight to work.

This fixes the **start** of a turn. It does not by itself shorten the **work** inside a
turn. Both are measured below so nobody is promised more than the numbers show.

## What was measured (real chats, 9 Nov, 17:00-23:40)

Seconds from Noam's message, median of 11 turns on pc-helper and 5 on Income-Zen:

| Moment | pc-helper | Income-Zen |
|---|---|---|
| Engine started | 1 s | 1 s |
| Conversation loaded | 15 s | 24 s |
| First words from the bot | 23 s | 23-56 s |
| First thing Noam sees | 25 s | 27-60 s |
| Full answer | 150 s | 225 s |

Earlier one-off test (Noam approved): a bare engine with no conversation reaches
"ready" in 1.4 s. So the 15-24 s is loading the old conversation, every single turn.

Two separate costs:

1. **Start: about 15-25 s per turn.** Reloading the conversation. This plan removes it.
2. **Work: about 2 minutes per turn.** The bot reads terminals, checks things and writes.
   This plan does not touch it. It needs its own step (see "After this").

## The plan

One long-lived engine process per bot, owned by the bridge.

- The installed Codex (0.164.0) has a supported mode for this, `codex app-server`.
  Its own protocol description (generated locally from the installed version, no AI
  call) lists what is needed: `thread/start`, `thread/resume`, `turn/start`,
  `turn/steer`, `turn/interrupt`, `thread/compact/start`, `thread/loaded/list`.
- First message after the bridge starts: start the engine, `thread/resume` once
  (the same 15-25 s as today, one time).
- Every later message: `turn/start` on the already loaded conversation. Expected first
  sign of work: a few seconds instead of 25.
- A message of his that arrives while the bot is working can go in with `turn/steer`
  instead of waiting for the turn to end (today it queues).
- Stop uses `turn/interrupt`: the turn stops, the engine and the conversation stay.

### What stays exactly as it is

- The bridge is still the only owner of the queue, the record, the reply contract,
  question cards, usage counting and the fresh-start rule (10 percent of the window).
- The per-turn run (`codex exec resume`) stays in the code as the fallback. If the
  engine is missing, crashed, or answers with an error, that turn runs the old way
  and a note is logged. A bot is never silent because the fast path failed.
- Claude-brained bots are not changed in this step.

### Risks and how each is handled

| Risk | Handling |
|---|---|
| The engine dies or hangs | Health check before each turn; restart once; else fall back to the old run for that turn |
| Memory: one engine per bot, always on | Start on first message, stop after 30 idle minutes; cap of engines running at once; measured before rollout |
| A bridge restart kills the engines | They are restarted lazily on the next message (one slow turn, as today) |
| The protocol is marked experimental | Pin to the installed version; a start-up self-test (start, one empty thread, stop) decides fast path or old path; the old path is never removed |
| Usage numbers change shape | Usage is read from the same events; a test compares one turn on both paths |
| Sandbox and folder rules differ | The engine is started with the same folder limits as today's run; a test proves a write outside them is refused |

### How it is proven (not by tests alone)

1. Private check with a fake engine: start, turn, steer, interrupt, crash and fallback.
2. One real bot first (pc-helper), others stay on the old path.
3. The turn timing log already records each stage. Compare a day before and a day
   after on that bot: "first thing Noam sees" must drop from about 25 s to under 10 s,
   with no new silent or error rows on the real-chat scorecard.
4. Only then switch the other Codex bots on, one at a time.

No extra paid model call is needed: the first real measurement is his own next message
to that bot.

## After this (not part of this build)

The 2 minutes of work per turn is the bigger part of the wait. Candidates, to be
measured one at a time after the start time is fixed:

- A short first answer within seconds ("on it, checking X"), which exists today as the
  quick answer, made the rule for every turn that will take more than 10 s.
- Fewer check-in rounds per turn (the bot re-reads the same terminal several times).
- Smaller conversations (already moved from 20 to 10 percent on 9 Nov; measure for a day).

## Size

About two working sessions: the engine owner and fallback, the tests, one real bot,
then the rollout.
