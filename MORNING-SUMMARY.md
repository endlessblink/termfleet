# Overnight TermFleet repair — morning summary (2026-10-31)

## What is now true (live)

- **Nothing freezes on Claude.** A bot that is refused Claude moves to Codex instead of pausing. Old "Needs you" cards on health-coach and Freelance Desk were cleared.
- **Stop button.** While a bot works, a square Stop sits next to send; one tap ends the bot and everything it started (phone and PC tested).
- **One version of the code.** The live service runs from one branch that contains the old live code plus all the scattered work (main copy, the other agent's release branch). Full test suite: 0 things broken compared with before, 51 old failures fixed.
- **One release step with an undo.** Shipping and rolling back are one command each, and a ship undoes itself if the service does not come back healthy.
- **One writer for chat files.** Helper commands send chat notes to the service instead of writing the file, so answers can no longer vanish when two programs write at once.
- **Requests:** helper reports no longer become "your requests"; closed terminals' old items clear; a closed request stays closed.
- **Tracking runs during the pause** (your choice): question cards settle and bots hear when their terminals finish, crash or close. Actions on terminals (the automatic "nudge") stay paused until you check.
- **End-to-end test repaired:** you type in the app → the bot passes your exact words on → the receiving agent verifies them.

## Built, tested, shipping with the next batch

- A finished bot run now ends everything it started (a leftover from 24 Oct held 1 GB for 6 days).
- Dismissing a request in the app closes it in the request ledger too, so it cannot come back.
- Bots are no longer told "your agent most likely crashed, close it and start fresh" just because it was quiet; they are told to look first. A long tool call is quiet too.
- The Claude-check lock knows who holds it, so a killed check never blocks it again (replaces a guess I made earlier).
- More honest tests: the end-to-end path and several screen tests were failing only because they were out of date.

## Needs you

1. **Try Stop** on any working bot.
2. **Turn terminal actions back on?** After you see bots behaving, I switch the automatic nudge back on (it was paused on 29 Oct for the emergency restart and never lifted).
3. **The 1 GB leftover** is the only lean-ctx server on the machine, shared by other sessions; restart it when nothing important is running.

## Still open (goal checks)

- Agents report real status instead of the screen being guessed (check 5): plan written in the goal file; first step (no 'crashed' from silence) done.
- One supervisor that closes idle terminals (check 7, partly done).
- Dismissals and done-marks written to the request ledger (check 4, last step).
- Remove the self-clearing pause card guard once the base makes it unnecessary (the lock guard is already replaced by a proper fix).
- 80 old test failures that existed before tonight; 8 belong to features the other agent left unfinished.

Undo for everything shipped tonight: the release tool's rollback restores the previous version in one step.
