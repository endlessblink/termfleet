# S2.164 / TF-265 (P0): one project drive that stops answering no longer freezes every bot

Branch `claude/drive-freeze-s2-164`, cut from `structural_failure_fix` at `01bb4d50c`. That branch is the live release `unify-01bb4d50c3` and is one commit ahead of `main` (`31f36794c`), so the next ship from here keeps the other agent's work. The fix is two commits: `a4eae837e` (the probe and every call site) and the last commit on the branch (the turn-start, engine-start and busy-start rules found by the whole suite, plus this report). The usable-run commits are cherry-picked between them (`84d106b9b`, `981e80218`). Not shipped, not pushed, live service not touched.

## What he lived (7 Dec 00:34 to about 01:00)

The D drive (`<mount>/drive_d`, ntfs-3g) hung with one write stuck. The book bot (no-childerns-story) has its extra folder on that drive, and its chat links to pictures there. The bridge looked at those paths with blocking file calls on its one and only thread. That thread sat in `request_wait_answer` and every chat, the bot list and the sign-in page stopped answering for about 25 minutes. The phone showed "signal timed out".

## The fix (one piece, at the shared cause)

- **New rule:** the bridge's thread never asks a bot's folder anything.
  - A short-lived helper process (`termcontrol/bridge/folder-probe-child.mjs`) answers file and folder questions with a 1.5 s time limit.
  - The answers are kept for 15 s (`termcontrol/bridge/folder-probe.mjs`). Code on the thread only reads the kept answers.
  - Contents, folder listings, searches, new folders and the file-picker walk are run by the helper too, and never kept.
- **The time limit counts from the helper's "ready" line**, printed before it touches any folder. A helper that cannot even start within 20 s (a very busy computer) leaves the answers unknown and blames no drive.
- **A drive whose helper does not answer in time** counts as "not answering" for 30 s.
  - Nothing under it is asked again until then. It is then asked once more, waiting 1.5 s at most.
  - Drives are told apart by their mount point, read fresh from `/proc/self/mountinfo` for each round of questions. A drive that hangs is never blamed on the drive it sits on.
- **Only the affected bot is marked.**
  - Its chat gets one plain Hebrew line in the existing warning row (a `stuck` row with ⚠️, added when the chat is shown, never stored): `התיקייה "Book For (not) Kids" של הבוט no-childerns-story לא עונה כרגע, כנראה שהכונן שלה תקוע. הבוט הזה מחכה עד שהתיקייה תחזור לענות; שאר הבוטים ממשיכים לעבוד כרגיל.`
  - Its next turn stops with the same line as its preflight problem (`folder-not-answering`). Every other bot, the bot list, sending and the cards go on at normal speed.
  - The bot is let back in only once the probe has seen its folder answering again (`readmitCleared`).
- **A turn still starts at once.** Waiting for the probe before a turn changed long-standing behavior: a turn starts inside `send`. So the probe looks at the bot's folders in the background at each turn, and preflight stops only on what is already known.
  - **The AI engine is started from `/`**, and its own shell steps into the bot's folder (`/bin/sh -c 'cd -- "$1" && shift && exec "$@"'`: same process, same process group). Starting a process directly inside a folder whose drive hangs would hold the bridge's thread at the start; this way only the engine waits.
  - An extra folder he already approved is passed to the engine unless the probe has seen it missing or not answering.
- **No relay or fallback beside a blocking call.** Each call itself changed, from "look at the disk now" to "read what the helper found".
  - Async callers let the helper look first (`learnBotFolders`, `learnReplyPaths`, `learnRequestFolders`, `learnView`, `learnLocalPaths`, `learnBotArtifacts`, `learnFolder`).
  - A synchronous check that meets a path nobody has looked at yet starts a look in the background and answers "not known". A link then shows on the next refresh, and a folder typed into the Bots API is taken as written and checked before the bot's first turn.
- **Stop-the-bloat:**
  - `server.mjs`: the GET /api/bot link projection moved whole into `bot-view-links.mjs`; the old block is deleted.
  - `bots.mjs`: preflight moved whole into `bot-preflight.mjs`; `Bots.preflight` is now a one-line call.
  - The saved-result file checks moved unchanged from `bot-artifacts.mjs` into `bot-artifact-file.mjs`, which only the helper runs.

## Proof test (the ship proof)

`termcontrol/test/bot-folder-hang-process.test.mjs`, with its scenario in `termcontrol/test/fixtures/bot-folder-hang-scenario.mjs`.

- **What it runs:**
  - A real bridge from this checkout and two real bots over HTTP. The book bot's extra folder is a FUSE mount whose server never answers (`fixtures/hang-folder.py`), exactly the live symptom.
  - Everything runs inside a private user + network + mount namespace (`unshare -rnm`), so the hanging mount is invisible to the rest of the machine.
  - Steps: the book bot's chat is opened first; then the other bot's chat must open within 4 s, its message must be accepted and answered within 10 s, and the bot list must answer. Next, the book bot's own chat must open and carry the Hebrew line. Last, a message to the stuck bot itself must be accepted, and the other bot's chat must still answer afterwards.
- **On the live commit `01bb4d50c` it fails by assertion:** "another bot's chat did not open within 4 s while one bot's folder hung (no answer within 4000 ms)".
- **On this branch it passes:** the other bot opens in 3 ms and answers in 0.87 s; the book bot's chat opens with the line.

Also new: `termcontrol/test/folder-probe.test.mjs` (4 tests: real answers, time limit and per-drive marking, kept versus never-kept answers, mount matching). Added to `bot-folder.test.mjs` and `bot-artifacts.test.mjs`: one "drive not answering" test each.

## The usable run's C21, before and after

C21 "a project folder's drive stops answering: the other bots keep working and he is told which bot is affected". The run makes only the book bot's stand-in folder hang, with a private mount inside its sandbox, and never touches a real drive.

| | the money bot answers while the book bot's folder hangs | he is told which bot is affected, in Hebrew |
|---|---|---|
| before (live commit, 3 runs) | no: the whole app froze ("signal timed out", "Failed to fetch") | no |
| after (this branch) | yes, within seconds | yes |

![before: phone, money bot frozen](2026-12-07-drive-freeze/before-C21-money-bot-phone.png) ![after: phone, money bot answered](2026-12-07-drive-freeze/after-C21-money-bot-phone.png) ![after: computer, book bot shows the line](2026-12-07-drive-freeze/after-C21-book-bot-computer.png)

C21's own two pass rules now pass. Its verdict in `npm run usable` is still "fail" because of the screen checks every Income-Zen screen already fails: his old English held-message cards, English activity steps, and the counts that disagree. Those failures are outside this fix and are ranked items 2 and 6 in the usable report. Three repeat runs of C21 on this branch (`node scripts/usable/run.mjs --no-desktop --only C21`) all passed both rules; his live processes were the same before and after each run.

One earlier run during development failed the "money bot answers" rule. It happened while the full test suite was running at the same time, and it led to the "busy start" fix: the time limit now counts from the helper's ready line. That fix is covered by `folder-probe.test.mjs`.

## Every blocking file call in the class

The class: blocking file calls reachable from a request handler or a sweep, with a path that comes from a bot's configuration (project folder, extra folders, linked files, artifacts). Line numbers are from `01bb4d50c`.

| call site | was | now |
|---|---|---|
| `server.mjs:1556-1562` GET /api/bot → `question-view.mjs:32-61` insideRoots/viewHref | realpathSync, statSync per root and per linked file | **fixed**: `bot-view-links.mjs` learns first, then reads the probe |
| `question-view.mjs:67-82` resolveView (/view/ route, open-picture route) | realpathSync, statSync | **fixed**: `learnView` first, then reads the probe |
| `bot-run.mjs:225, 253` → `folder-access.mjs:12` validAccessPath | statSync isDirectory per extra folder, per turn | **fixed**: reads the probe (approved folders pass unless seen missing or not answering); the probe looks in the background at each turn |
| `bot-artifacts.mjs:10-32` workspace, readFile (GET /api/bot, /api/bot-artifact) | realpathSync, lstatSync per part, openSync, fstatSync, readFileSync | **fixed**: moved unchanged into the helper (`bot-artifact-file.mjs`); download bytes come through the helper |
| `bots.mjs:4030-4034` preflight | statSync, statfsSync of the bot's folder | **fixed**: `bot-preflight.mjs` reads the probe; new problem `folder-not-answering` |
| `bots.mjs` send(): project-folder binding | existsSync, statSync of a typed path | **fixed**: validAccessPath via the probe; the send route learns first |
| `bots.mjs:2070` Allow on a folder card → validAccessPath | statSync | **fixed**: the send route learns the pending folders first |
| `bot-result-publication.mjs:175, 177` [access: …] → validAccessPath | statSync | **fixed**: `learnReplyPaths` runs before a reply is published |
| `bot-questions.mjs` cardLink, findMedia (card links, inline pictures) → viewHref | realpathSync, statSync | **fixed**: `learnReplyPaths` before each reply is read (3 places in `bots.mjs`) |
| `asks.mjs:390` questionLinks (terminal question card links) | realpathSync, statSync | **fixed, never blocks**: a path not looked at yet starts a background look; the link appears on the next refresh |
| `local-image.mjs:21-47` resolveLocalImage, resolveLocalFile (`/api/local-image`, `/api/local-file`, open-picture, clipboard paste) | realpathSync, statSync per root and file | **fixed**: `learnLocalPaths` first, then reads the probe |
| `bot-folders.mjs` picker: checkFolder, knownFolders, startFolder, subfolders, searchFolders, makeFolder (`/api/bot/folders`, `/api/bot/folder/new`, Bots create/update) | statSync, readdirSync tree walk, mkdirSync | **fixed**: listing, search and mkdir run in the helper; checks read the probe; create/update learn first |
| `files.mjs:46-53` filesIn (`@` file picker over a terminal's folder) | existsSync, readdirSync walk, git with cwd | **fixed**: probe check, walk in the helper, `git -C` started from `/` |
| `code-age.mjs` lastCommitAt, gitSnapshot (turn brief, stale-findings check) | execFileSync git with cwd (blocks while starting on a hung folder) or `-C` with a 3 s limit | **fixed**: git only for folders that answered, `-C` from `/`, own time limit |
| `bot-batch-snapshot.mjs:6` git per helper folder (batch stop/restart) | spawnSync `git -C`, 5 s limit | **fixed**: a folder known as not answering is skipped with a plain reason; git started from `/` |
| `bots.mjs` this.folder(id) files (helpers.json, chat.jsonl, steer, turn-timing), `bot-groups.mjs`, `start-requests.mjs:119`, `chat-language.mjs:30` | sync calls | **not in class**: the bridge's own config folder on its own disk |
| `bot-run.mjs:50` engine binary lookup | realpathSync, accessSync | **not in class**: program files on PATH |
| `bot-run.mjs` engine start (`spawn` with `cwd: bot.cwd`) | starting a process in the bot's folder (holds the thread until the process starts) | **fixed**: started from `/`; the engine's own shell steps into the folder |
| `codex-engine.mjs` always-on engine start (`spawnImpl` with `cwd`) | starting a process in the bot's folder | **left**: used only for bots switched to the always-on engine (S2.95); same change applies. Follow-up |
| `routines.mjs:204` routine precheck (`spawnSync` bash with `cwd: pane.cwd`, 15 s limit) | starting a process in a terminal's folder | **left**: a terminal's folder, from his routine configuration, not a bot's; on a hung drive the start itself can hold the thread before the 15 s limit applies. Follow-up |
| `terminal-health.mjs:43` git per terminal folder (health sweep) | execFileSync `git -C` with a time limit | **left**: a terminal's folder, bounded by git's time limit; the sweep is off in tests. Follow-up candidate |
| `projects.mjs:13`, `server.mjs:677`, `assignment-scope-intake.mjs:63, 98` | statSync, realpathSync of a desktop project's folder (project launch, assignment scope) | **left**: desktop projects, not bot folders; same risk if a project sits on a hung drive. Follow-up |
| `provider-context.mjs:145` attachments on a provider switch | realpathSync, statSync, readFileSync | **left**: his attachments, reached only when switching provider. Follow-up |
| `terminal-search-tail.mjs`, `delivery-reconciliation.mjs:37`, `owner-exclusive-launch.mjs`, `plan-owner-note-*.mjs` | realpath/stat | **not in class**: agent transcripts and the bridge's own state folders |

## Tests

Whole `termcontrol/test` suite, real AI blocked (stand-in `claude`/`codex` first in PATH), concurrency 4, the machine otherwise idle:

| | tests | pass | fail | cancelled | skipped |
|---|---|---|---|---|---|
| live commit `01bb4d50c` (baseline) | 4,132 | 4,078 | 46 | 3 | 5 |
| this branch | 4,141 | 4,092 | 41 | 3 | 5 |

- **New failures compared with the baseline: none.** Every failure on this branch also fails on the live commit.
- Five baseline failures did not fail this time: "a recorded clip becomes text…", "buttons are slightly rounded rectangles…", "full result and a registered prospective policy…", "private Codex task survives…", "prospective fixed receiver survives…". None touch this change, so they are most likely flaky on the baseline.
- `question-links-live` (phone and PC) fails on both, with the same 15 s wait for a card link.
- Focused files for the changed modules: all pass (bot-folder, bot-artifacts, folder-probe, bot-folder-hang-process, chat-links, inline-media, inline-media-live, question-links, drop-files, paste-picture, hand-off-and-report-links, folder-access, clipboard-files, bot-batch-snapshot, bot-artifacts-process, reply-content-integrity, helper-close-disposition).

**Flakiness seen on the way, said plainly:** an intermediate full run on this branch had about 37 extra failures, mostly "Cannot read properties of undefined (reading 'id')".

- The cause was a real flaw. Under load, the helper process took longer than the time limit just to start, so a healthy drive was taken for a stuck one, and bots on it were refused.
- Fixed: the limit now counts from the helper's ready line, and a helper that cannot start in time marks nothing (new tests in `folder-probe.test.mjs`).
- Every file from those runs that failed was re-run alone afterwards and passed.

Unit tests of the link and picture rules (chat-links, inline-media, question-links, drop-files, paste-picture, hand-off-and-report-links) now let the probe answer directly from their own temporary folders (`test/fixtures/direct-folder-answers.mjs`). They test which file may be shown, not how the bridge looks at it. The off-thread mechanism has its own tests: the proof test and `folder-probe.test.mjs`. `bot-folder.test.mjs` and `bot-artifacts.test.mjs` were moved to the new contract: look first, then read. Each gained a "drive not answering" test.

## Also fixed on the way (usable run, not product)

- The live-process check counted test-suite bridges, which use their own `TC_CONFIG_DIR`, as his bridge. Fixed in `scripts/usable/live-guard.mjs`. His real bridge (pid 3958894) was untouched in every run.
- `USABLE_KEEP_WORLD=1` keeps a private world for diagnosis.

## Round 2: the ship check's whole suite (7 Dec, after ship-safe stopped on 6032f0c4b)

ship-safe's private check found 4 new failures. My earlier comparison covered only `termcontrol/test`, and 3 of the failures were in the repo-root `tests/` folder. Causes and fixes:

1. **Proof test, "hang helper exited 1".** This was not load. The ship check runs the whole suite inside bwrap with a minimal `/dev`, which has no `/dev/fuse`, so the stand-in hanging drive could not be mounted. Fix: the private box now passes `/dev/fuse` through (`--dev-bind-try` in `scripts/lib/private-process-boundary.mjs`). A mount still needs the test's own user and mount namespace. The scenario now reports the stand-in's own error text.
2. **`tests/bot-handover-fidelity` "git branch must survive 5 resets".** This was a real gap. The hand-over's git line now needed a fresh look, but a reset is written at turn start, before that turn's look, so real hand-overs lost branch and commits too. Fix: git moved into the folder helper as a `git` op. `learnBotFolders` asks for it after the folder looks, in the background, with its own 5 s limit, so a slow git never marks a drive. The answer is kept for 10 min. `gitSnapshot` reads it, and git no longer runs on the bridge's thread for hand-overs. The test now looks first, as a real turn does.
3. **`tests/bot-folder-search`.** `searchFolders` is async now (it runs in the helper), so the test awaits it.
4. **`tests/termcontrol-bot-guardrails` "pasting a valid project path…".** The `/api/bot/send` route lets the helper look at folders typed in the message before `send()`. The test called `send()` directly without that look, so it now does exactly what the route does (`learnRequestFolders`).

Check: the four tests plus the probe, folder, artifact and box tests pass inside the same box (37 of 37). Whole-suite stage result: see the commit message.

## Round 3: first touch (manager review, 7 Dec)

The manager rejected the test-side moves for 2 and 4. They hid a real class of failure: **a check on the bridge's thread that met a path nobody had looked at yet got "not known" and acted as if the folder were not there.** In real use, a pasted project folder was not bound on that message, and a first fresh-start brief had no git branch.

Fix (one rule, in the probe): a question with no fresh kept answer is answered at once by a thread of its own (`folder-look-now.mjs` plus `folder-look-worker.mjs`, using the same operations as the helper process, now in `folder-ops.mjs`). The bridge waits for it at most the same 1.5 s limit (3 s for git). If the thread does not answer in time, that drive is marked as not answering and is not asked again for 30 s. A thread that cannot even start (busy computer) marks nothing. `fact()`, `artifact()` and `git()` all use it. The bridge's thread still never touches a bot's folder itself. The original `tests/bot-handover-fidelity` and `tests/termcontrol-bot-guardrails` are restored unchanged and pass on the product alone.

Sweep of every synchronous reader on the bridge thread (all now get a real answer on first touch):

| Reader | First-touch case | Before | Now |
|---|---|---|---|
| `validAccessPath` (send bind, Allow card, `[access:]` in a reply) | pasted or allowed folder never looked at | refused | real answer |
| `gitSnapshot` (fresh-start brief) | first reset, or more than 15 s since the last look | no git line | real answer |
| `botPreflight` / `foldersAnswer` | first turn in a new folder | passed on unknown, readmit refused | real answer |
| `bot-run` approvedFolder (`--add-dir`) | new extra folder | passed on unknown | real answer |
| `projectBotArtifacts` / `readBotArtifact` | first link to a new saved file outside a learned route | no link | real answer |
| `question-view` viewHref, `local-image`, `files`, `bot-folders` | first link or picture to a new file | no link (background learn) | real answer |
| `lastCommitAt` (code age) | new folder | null | real answer (git itself still runs here, bounded to 3 s, only on a folder that answered) |

The cost: on a drive that has just hung and is not yet marked, the first such check waits up to 1.5 s once. After that the drive is marked for 30 s. A thread stuck on a hung drive stays stuck until the drive answers; a fresh thread is used meanwhile.

## Not done / not proven

- **Not proven on the real Rust terminal service or the real D drive.** The proof uses a FUSE stand-in that never answers. A drive that answers very slowly (for example 1.2 s) passes the time limit and is still asked on the helper, never on the thread.
- **Desktop app:** not touched (out of scope); the desktop journeys of the usable run are unchanged.
- **Ship:** not done. Noam's approval is needed. Hook-up for the ship proof: `node scripts/ship-safe.mjs termcontrol/test/bot-folder-hang-process.test.mjs`.
