# S2.164 holes found by the full usable run: report (7 Dec 2026)

Branch `claude/folder-freeze-holes`, from main `f3a53e8ef`. Not shipped, not pushed.

## The question

The manager's full `npm run usable` on the shipped commit (14:00): C21 failed its own rules inside the full run. The two failures were:
- "the other bots freeze too: the money bot did not answer within a minute";
- "nothing tells him which bot is affected".

Alone (`--only C21`), it passed. Was the product fix holed, or was the journey order-dependent?

## Evidence (all chat journeys C01-C21 in order, private world, stand-in engine)

| Run | Code | Money bot answered (journey's check) | Told which bot |
|---|---|---|---|
| manager 14:00 | f3a53e8ef | no | no |
| 1 | f3a53e8ef | no | no |
| 2 | calm-waiting WIP | yes | no |
| 3 | calm-waiting WIP | yes | no |
| 4 | this branch, first commit | no | yes |
| 5, 6 | this branch, first commit, probes on | yes (weak check) | yes |
| 7 | this branch, first commit, strict check, probes on | **no** | yes |

Run 7 timed the bridge every second during the minute: 60 checks, all answered, slowest 120 ms. The money bot's chat record shows his question at 0 s and the bot's reply at +4 s. **There was no freeze.**

The journey missed the reply. The stand-in engine always gives the same answer, and the chat shows the same reply twice in a row only once (Noam 2026-10: "אין שום סיבה לחזרה הזו"). After an earlier journey's identical answer, the new one is hidden. Alone, C21 has no earlier answer to repeat, so it passed.

## What was really wrong, and what changed

1. **He was not told which bot was affected (real, every full run).**
   - Cause: the Hebrew "folder not answering" line was written only by the check before a turn starts. In the full run the book bot was already mid-turn when its drive hung, so he saw only "נראה שהבוט נתקע".
   - Change: `tellWhenFoldersHang` (bot-preflight.mjs, wired in server.mjs). The moment a drive starts not answering, every bot with a folder on it gets that one line, working or not. It is said once per bot and folder until the drive answers again.
2. **Places that could still hold the bridge (real by reading; not what failed C21):**
   - `code-age.mjs` `lastCommitAt` ran `git log` synchronously on the bridge thread. It was guarded only by a "folder answered" result up to 15 s old, and a git stuck on a drive that never answers may not end on its timeout.
     - Change: no git on the bridge thread at all. The commit time comes from the folder helper's git answer (`folder-ops` gitState gains `lastCommitAt`).
   - A git look that timed out never marked the drive, so every call could wait 3 s while that kept result stayed fresh.
     - Change: it looks at the folder again and marks a drive that stopped answering.
   - The look before a turn now always looks again (`learnBotFolders({ fresh: true })`, only where a turn starts; a screen refresh keeps the kept answers).
3. **The journey (the run's own mistake).**
   - C21's money-bot answer carries a token of the run, and the journey waits for that token.
   - C21 also times the bridge every second while the folder hangs and fails if any check takes 2 s or more. A freeze is now measured, not inferred from a missing reply.

## Proof

- `termcontrol/test/folder-freeze-holes.test.mjs`, 4 tests. All 4 fail by assertion with the shipped f3a53e8ef bridge (`2026-12-07-folder-freeze-holes/proof-on-f3a53e8ef.txt`) and pass on this branch.
- Folder, hang-process, handover and guardrail tests: 50 of 50 pass in the private box.
- Full chat-journey runs (C01-C21 in order) on the final commit `9d3dec209`, two runs. All three of C21's own rules passed in both:

  | Run | Bridge kept answering while the folder hung | Money bot answered (new answer) | Told which bot, in Hebrew |
  |---|---|---|---|
  | 1 | yes, slowest 121 ms | yes | yes |
  | 2 | yes, slowest 124 ms | yes | yes |

  C21 is still listed as failing in both runs, only for the general screen checks every journey gets (English and internal text in his copied chats, owned by S2.161).

- The overall top line did not change: "USABLE TODAY: NO (16 of 18 core journeys fail, 2 could not run)". The other journeys' failures are the known usable-list items, not this fix.

## Not done here

- Not shipped, not pushed.
- The full private check on `9d3dec209` is reported separately.
- The other places that run git or a shell synchronously in a terminal's or helper's folder (`bot-batch-snapshot`, `delivery`, `idle-cleanup`, `terminal-health`, routine pre-checks) were seen but not changed. They concern terminal folders, not a bot's own folders. They are a follow-up if one of those folders can sit on a drive that stops answering.
