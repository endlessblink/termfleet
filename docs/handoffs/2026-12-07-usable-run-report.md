# S2.162 "Dogfood run before every ship": `npm run usable` — report (7 Dec 2026)

**Top line of the first real run, on main `31f36794c`: USABLE TODAY: NO (18 of 23 core journeys fail, 2 could not run).**
Result: [docs/usable/latest.md](../usable/latest.md) with pictures in `docs/usable/latest/`. Journeys and pass rules: [docs/usable/daily-journeys.md](../usable/daily-journeys.md).

## What was built

- `npm run usable` (`scripts/usable/run.mjs`): one command, no arguments needed. Exit code 0 only when every core journey passes; 1 when a core journey fails or could not run; 4 when the disk watch stopped the run; 3 when the sandbox could not be made.
- **Isolation, proven every run, not assumed:**
  - It records his live bridge, terminal services and desktop app from `/proc` before, and checks they are the same processes after (written at the end of `latest.md`). All four runs: untouched.
  - It re-runs itself inside `unshare -rnm`: no network at all (no cloud AI, no live bridge, no Watchpost reachable), its own mount namespace with a private folder over `/root` (the bridge writes caller receipts under the account home, which `os.userInfo()` resolves, not `$HOME`).
  - Private bridge from this checkout on a random port, throwaway home and config, copies of the bots he used in the last 14 days (today: Income-Zen and no-childerns-story), stand-in AI engine (`fake-engine.cjs`), stand-in terminal service on a private socket that also shows two helpers stuck on his real "Trust this folder?" screen.
  - Every path into an outside drive (`<mount>/...`) in the copied files is pointed at a stand-in folder inside the private world, so the run never reads the D drive.
  - A disk watch reads `/sys/block/nvme0n1/inflight` and `/proc/pressure/io` every 2 s and stops the run if a request sits unfinished for 10 s.
  - Desktop: the installed release (`~/.local/share/termfleet/current/termfleet`) on `xvfb-run -a` + `dbus-run-session`, `env -i` with a throwaway home and a private `XDG_RUNTIME_DIR`. The release builds its terminal-service socket from `XDG_RUNTIME_DIR` (`src-tauri/src/platform_paths.rs: runtime_dir()`), and the run checks the private socket exists and differs from his before going on; with no network in the sandbox it cannot reach his bridge either.
  - Cleanup by environment marker only (`USABLE_WORLD`, `USABLE_SANDBOX`) plus their children; private chat copies are deleted after every run, also after a crash.
- **Chat journeys** (`scripts/usable/journeys.mjs`): headless Chromium, phone 412x915 with touch (Pixel 7 profile, Hebrew locale) and computer 1440x900, real taps and clicks on the real app. Each journey has its own pass rules in plain words and one decisive picture.
- **Screen checks on every screen** (`scripts/usable/checks.mjs`): English in his Hebrew chat, internal codes / raw errors / paths / commands, a line that names a button that is not there, a "working" sign while nothing runs (or none while something runs, checked against the stand-in engine's real processes), counts that disagree (bots tab vs "מחכה לך", chat strip vs card counter vs the bridge's waiting list), more than one thing asking for him at once on a phone chat screen. In `run.mjs`: every press must lead to a successful request or a visible change and never to a refusal; every message he sent must end with a reply, a question or a failure line.
- **Desktop journeys** (`scripts/usable/desktop-session.mjs`): open, type a command, a stand-in agent reporting through the real status hook (working, then asking approval), close and reopen, terminal service stopped and app reopened (then "Start terminal" pressed). Read through the accessibility tree (`desktop-a11y.py`) and the private terminal service.
- **C21, a folder that stops answering** (`hang-folder.py`): a FUSE mount whose server never answers, mounted only inside the run's own mount namespace over the book bot's stand-in folder. Tested: `stat` waits exactly like the real hang; on release it answers again; invisible to the rest of the machine.
- Helpers: `summary.mjs` (text view of a result), `compare.mjs` (differences between runs), `stop-leftovers.mjs`.

## How long a run takes

About 13 minutes: the three repeat runs took 790 s, 787 s and 788 s end to end (an earlier full run: 792 s). Most of it: C21 (6 minutes, because the whole bridge freezes and the run waits out its own 6-minute limit before restarting it), the desktop part (~2.5 minutes), C16 offline (40 s). Gentle: one headless browser with two pages, chat first, desktop after.

## Automated vs not

- Automated: 18 of 21 chat journeys, 5 of 6 desktop journeys.
- Not automated yet (reported as "could not run", which counts against YES):
  - C19 a helper's result reaching his chat — needs a stand-in helper the bridge accepts as its own (product hook).
  - C20 opening a picture the bot made — the stand-in bot does not attach pictures yet; his real pictures live on the D drive, which the run must not read.
  - D06 adding a note on the desktop map — reached only through a hover-only control.
- Not covered at all: reminders at 5/21/36 minutes (need a moved clock), new bot, bot settings, search, archive, swipe and long-press, very long chats.

## How steady it is (three repeat runs)

Three full runs back to back on the same code (7 Dec, 01:18-02:00 local), compared with `node scripts/usable/compare.mjs`:

- Same top line every time: **USABLE TODAY: NO (18 of 23 core journeys fail, 2 could not run)**.
- 25 of 27 journeys gave exactly the same verdict, the same failed pass rules and the same kinds of screen failure in all three.
- The only differences: the "counts disagree" check fired in C05 in runs 2 and 3 and in C14 in run 1 (the chat's question count and the bridge's waiting list update a moment apart). The journeys failed in all three runs anyway. Those two count findings should be read as "sometimes", the rest as steady.
- His live processes were the same before and after all three runs; the disk watch saw no stuck work (worst disk pressure 17%).

Fixed while building (these were the run's mistakes, not the product's, and are gone from the final runs): counting numbers hidden inside a closed list, reading old lines as new errors after a press, the stand-in terminal service missing the saved screen size, the stand-in engine changing a resumed conversation's id, and the sandbox's mapped account home (`/root`) blocking the bridge's caller receipts.

## What must be fixed for the top line to become YES (ranked by what it costs him)

1. **One folder that stops answering freezes every bot and every screen (C21, seen for real on 7 Dec).** The bridge does blocking file work on its only thread for bot folders outside its own disk (`server.mjs:1556-1562` → `question-view.mjs:32-61`; `bot-run.mjs:225,253` → `folder-access.mjs:12`; `question-view.mjs:67-82`; `bot-artifacts.mjs:12-32`). He sees "signal timed out" and "Failed to fetch" in English and nothing works. Plan task S2.164 (P0).
2. **System text in English and internal codes in his Hebrew chat, on almost every screen** (held-message cards "I could not start this message of yours…" with "Yes, send it anyway / No, drop it", "Still waiting for your answer…" reminders, activity lines like "Reading project files", the trust card, "signal timed out", raw "API Error: 529 … overloaded_error"). This alone fails 14 journeys' screens. Cause class A/B/C of the 6 Dec dogfood report: bridge writes finished English sentences into the record.
3. **On the computer, a message sent after he used the same bot on the phone stays on "שולח…" and never reaches the bot** (C13, in every full run; passes when run alone, so it depends on what happened before). Also the message box is not ready when a chat opens on the computer.
4. **Failures leave him stuck:** an AI-service failure is shown raw with no retry button (C10); a sign-in expiry names a "לנסות שוב" button that is not there and offers no next step (C11); offline messages just say "שולח…" and need a manual resend (C16); while the bridge restarts the chat keeps saying "בודק פרטים" (C17).
5. **Desktop status and restart:** the agent card says "Finished — waiting for your next message" while the agent works and while it waits for his approval (D03, TF-044 still live); after the terminal service stops, the terminal comes back dead ("Claude launch denied: owner-approval-required") and "Start terminal" does nothing (D05, TF-230).
6. **What needs him is not where he looks:** a helper stuck on "Trust this folder?" is not in "מחכה לך" (C08; the one-tap trust itself now works); old cards and reminders crowd the screen (C02); the chat strip, the card counter and the bot list give different numbers (C02, C07); a bot with something waiting disappears from his bot list (C01); the bot list never shows a bot as working (C12); the "GPT · מתחיל…" pill while nothing runs (C05).
7. Smaller: no line says a second message waits its turn (C04); phone back button leaves the chat (C15); terminals tab says nothing when the terminal service is down (C18).

What passed its own rules (but still failed on screen checks): asking and getting an answer on the phone (C03), answering a card with one tap (C05), own answer (C06), "send it anyway" really sends (C07, TF-263 fix confirmed), trust tap reaches the helper (C08 tap, TF-231 fix confirmed in the private copy), stop (C09), two bots finishing (C12), computer card answer (C14). Desktop: open, type, close-and-reopen pass.

## Hooking it into the ship path (not done here, by instruction)

One line in `scripts/ship-safe.mjs`, before the `ship` step:

```js
['usable', run(process.execPath, ['scripts/usable/run.mjs'])],
```

It stops the ship while any core journey fails. Today that blocks every ship, so it should go in once the top line can realistically turn YES, or first in a reporting-only form (`|| true`) so each ship records its `latest.md`.

## Things found on the way (not product changes made here)

- 7 Dec ~00:40: the D drive (`<mount>/drive_d`, nvme0n1, ntfs-3g) hung with one write stuck; his live bridge froze on it (main thread in `request_wait_answer`). It recovered by itself around 01:00. Details and call sites in the side-session note `usable-run-LIVE-ALERT-d-drive-hang.md`.
- The private bridge writes caller receipts under the account's real home (`scripts/lib/bot-caller.mjs:16`, `os.userInfo().homedir`), so any private test bridge that is not in a mount namespace writes into his `~/.termfleet-bot-callers`. The run avoids it with a private `/root`; other test tools should know.
- The reply checks hold a plain factual answer as "empty" when it has no digits ("היו החודש שלוש הכנסות: משכורת, החזר מס ומלגה…"); the run's stand-in answers include numbers to pass. Worth a look by the bot-core builder.

## Nothing live touched

No product code changed. The live bridge, terminal services and desktop app were the same processes before and after every run. No cloud AI call was made (no network inside the sandbox). Nothing was read from or written to the D drive by the final runs.
