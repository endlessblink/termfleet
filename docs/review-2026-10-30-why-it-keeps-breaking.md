# TermFleet / TermControl — why it keeps breaking (review, 22–30 Oct 2026)

Sources: Noam's own messages to every bot (1,275 active-chat messages + 483 in archived chats + 27 long messages read in full), 1,156 bot-to-agent handoffs (the bots' write-ups of his reports and screenshots), 299 commits, MASTER_PLAN, audit docs, and the code itself.

## Verdict

Restructure the core of TermControl (the bot/bridge layer), not the whole app. The desktop app and the Rust side are stable (0–5 changes each this week). The bot layer took 104 fixes in a week, and the same problems came back 4–5 times. More patches and more proof paperwork will not stop that.

## What Noam experienced (from his own messages)

About 390 complaint messages in 8 days (roughly 120–140 separate incidents), 270 of them to Agent-Manager. Worst days: 24–26 Oct.

| # | Problem | Messages | Days |
|---|---|---|---|
| 1 | Says "done/fixed" without proof | 48 | 6 |
| 2 | Misreads what he asked, ignores standing rules | 48 | 4 |
| 3 | Noise, unreadable walls of text, jargon | 43 | 6 |
| 4 | Fake, stale, hidden or repeated questions | 39 | 8 (every day) |
| 5 | Terminals not cleaned up, PC freezes, runaway tokens | 38 | 6 |
| 6 | Dropped tasks, lost context | 36 | 6 |
| 7 | Stalls / goes idle with work left | 35 | 6 |
| 8 | Wrong status and counters (0/N) | 26 | 6 |
| 9 | Slow or no reply | 22 | 5 |
| 10 | Loss of trust | 21 | 5 |
| 11 | Phone UI glitches | 20 | 6 |
| 12 | Pictures and files not arriving | 12 | 5 |

His words: "I don't trust anything you do right now, until proven otherwise" (26 Oct).

### Archived chats (politic-fighter, bina-ve-ze, Political-hit-video)

164 more complaint messages (159 to politic-fighter). 103 fit the themes above, mostly stalls (20), done-without-proof and dead links (15), lost work (11) and loss of trust (11). 61 are new kinds of problem:

| Problem | Messages | What went wrong |
|---|---|---|
| Slow pace, no time estimates | 18 | Hours of work, no estimate, no warning when it slips |
| Weak self-testing | 10 | Builds pass tests and break in his first minute; nothing logged from real play |
| Undoing approved work | 7 | New changes overwrite things he signed off |
| Too few agents, no coordination | 7 | Work runs one at a time; agents don't share state |
| Prior research ignored | 5 | A paid deep analysis was never applied |
| Branch / version sprawl | 5 | Approved work scattered; nobody knows which version is current |
| Old build published | 4 | A stale build shipped; the "working link" pointed to it |
| Made-up options | 4 | Choice cards offered characters that don't exist in the game |
| Test windows on his screen | 1 | Interrupted a meeting |

### From his long messages (read in full)

His own 28 Oct reliability audit lists serious gaps. Checked against today's code, two of them are already closed: agents now refuse to launch at 85% Claude use, and the route that let agents fake his approval is gone. The rest are not verified as fixed:
- "Delivered" shows when the agent never got the message.
- A quick side reply can mark his requests as answered.
- Link checks accept dead pages.
- Switching provider silently drops context while saying it was "carried over".
- Busy agents get labelled crashed.
- 80 of 116 issues are parked in "verifying".

Machine health: the graphics card dropped out and froze the PC, swap was 88% full, CPU load hit 56. TermFleet's own background scripts and lean-ctx (11.5 GB) were among the heaviest users. About 600 GB of generated media had to be deleted.

### From the bots' own bug write-ups (handoffs)

1,156 handoffs went from bots to terminal agents in 8 days. About 255 unique ones (~300 raw) were about the system itself, not product work. Biggest groups:
- Agents stopping and needing a nudge: ~90.
- Lost or undelivered work: ~35, plus 53 automatic "NOT delivered / NOT started" notices.
- "Done" without proof: ~35.
- No reply or no ETA: ~30.
- Stale question cards: ~20.

New problems found here:
- **New terminals blocked at startup** by a folder-trust or hook prompt, 5 times. Once "No, exit" was preselected and the task was lost.
- **Routine permission prompts stalling agents**, 3 times. They also caused false "Needs you" badges.
- **Agents launched on expensive models or past the quota**, about 10 times (the 85% guard was added on 28 Oct).
- **Two agents doing the same task**, about 5 times. Work was redone, or one agent blocked another's folder.
- **The system's own guards misfiring**, 4 times: a false "NOT delivered", day-old watchdog warnings, a gate blocking honest Hebrew status messages.
- **"Close your terminal" sent about 15 times per terminal**, costing a bot turn each time.
- **A broken stop hook killing agent turns**, 2 times.
- **Local-only links sent to the phone**, where they can't open.
- **One message delivered up to 6 times in a minute.**
- **The installed desktop app older than the code.**
- **A worker shown in the wrong chat.**
- **Panels listing 107 items he can't check**, marked "testing link missing".

The clearest repeats:
- Stale question cards: 5 handoffs in 4 minutes on 25 Oct, then 5 more on 28 Oct.
- The "Update not verified" banner came back 6 times in one morning.
- Terminals not closing themselves: 6 times across 24 and 29 Oct.
- politic-fighter agents needed a nudge 10+ times.

Note: screenshots were not opened one by one; each bug write-up already described the problem clearly in words.

## Same bugs fixed again and again (from the code history)

- Other agents' messages recorded as Noam's requests: fixed 5 times.
- Stale questions from closed terminals: fixed 4 times.
- Holding messages for a busy agent: added, removed, re-added, made opt-in, reworked — 5 changes in 3 days.
- Helper terminals auto-closing: 7 fixes, still open.
- Pictures not reaching bots: 4 fixes.
- Helpers stuck at the folder-trust question: 4 fixes.
- New finding: test bots ("Replyee", "Once", "Twice"…) wrote 474 fake entries into the official record of Noam's words this week.

## Why it happened

1. **No single source of truth.** Noam's requests, questions, chat history and terminal state live in many files written by many modules (chat history alone is handled directly by 7 modules; request state is spread across the bridge, the scripts and the Rust side). They drift apart, so closed things come back and open things disappear.
2. **State is guessed, not reported.** "Is the agent waiting / done / dead?" is inferred from screen text and lagging side files instead of explicit events. Every wrong guess becomes a fake question, a 0/N counter, or an "idle" bot with work left.
3. **"Done" isn't tied to evidence.** Nothing in the system checks a claim before the bot says it.
4. **Each failure got a patch or a gate, not a fix to the base.** 29% of commits were docs-only; proof/gate paperwork peaked on 28–29 Oct while repeats continued. The process grew around a fragile core.
5. **Three overloaded files carry everything**: the server (router + scheduler + store), the bot module (11 stores), and the phone page (6,000 lines). They took 33, 31 and 20 of the week's 104 fixes. Many tests only check source text, so they pass while behaviour breaks.

So yes, a framework was missing — but a core one (one record of truth, real events, evidence-based "done"), not more process.

## Fix plan (smallest step first)

1. **One request store with clear states** (open → answered/dismissed → closed), one writer. Every module and script goes through it. Removes the stale/lost/duplicate request class.
2. **Events in, guessing only as backup.** Agents report "waiting", "done", "crashed" as events into that store; screen reading can only suggest, never overrule.
3. **"Done" requires evidence.** A bot cannot mark done without a stored check result (test, screenshot, link) attached.
4. **One writer for chat history**; scripts stop writing files directly; test bots isolated from real records.
5. **Terminal supervisor**: one owner that knows which terminals exist, kills idle ones, enforces model/budget rules.
6. **Split the server into stateless route modules**, replace source-text tests with behaviour tests.
7. Then split the bot module and the phone page.

Also needed, from the archived chats and his audit:
- **Approved = locked.** Anything Noam approves is saved as a version that new work cannot overwrite without asking.
- **Publish gate.** Only the latest approved build can be published, and links are checked against the live page.
- **Keep the security fixes covered.** Add behaviour tests so the approval and 85% fixes can't quietly come back.
- **Estimates in every work reply**, and a warning when an estimate slips.
- **One task, one owner.** A task can't be started twice, and agents can't block each other's folders.
- **Startup prompts handled by the system.** Folder-trust and hook prompts are answered by policy, never left blocking a new terminal.
- **Guards report to one place, once.** No repeated "close your terminal" events, no day-old warnings, no false "NOT delivered".

Meanwhile: freeze new TermControl features and cut proof paperwork to one line per fix until steps 1–3 land.
