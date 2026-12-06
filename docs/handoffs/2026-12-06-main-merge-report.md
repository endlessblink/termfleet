# Main merge report — S2.160 / live bot line into main (6 Dec 2026)

Approved by Noam ("לאחד", private remote only), relayed by the manager session.

- Worktree `.worktrees/merge-main`, branch `merge/main-2026-12-06`, cut from `main` @ `aff41001f`.
- Merged `claude/vigorous-curie-9668c2` (= `structural_failure_fix` @ `8b6c1d953` + S2.160 `b49638658`, `c08c86bf1`, `e631c357b`) with `git merge --no-ff`.
- Merge commit `cfc543b92`.
- The `main` ref was not moved; nothing was pushed or shipped; the live bridge, daemon and app were not touched.

## Conflicted files: which side won and why

Rule applied (from the manager): keep both sides' behaviour. Where both implemented the same thing differently, the live branch wins, because it is what runs today. No test was dropped.

| File | Result | Why |
|---|---|---|
| `termcontrol/bridge/owner-request-admission.mjs` | live (whole file) | Both sides added it. Main's 289-line copy is a strict earlier subset of the live 484-line version (the only 3 differing lines were replaced on the live side). Keeps the live admission logic and S2.160. |
| `termcontrol/test/queued-owner-admission.test.mjs` | live (whole file) | Main's copy is a strict subset; live adds 39 lines of tests. |
| `termcontrol/bridge/bots.mjs` (2 hunks) | live | Import line: the live line includes the S2.160 helpers. Body: main's "queue a new owner request behind a busy turn under its own authority" (960e4a68d) is the same feature as the live `queueStandaloneOwnerRequest` (called a few lines below), so the live version wins. The live hunk at that spot is the durable answer-queue path. All of main's other bots.mjs changes merged without conflict. |
| `termcontrol/bridge/server.mjs` (1 hunk) | live | Source-hash file list: live = main's list + `mobile-launch-receipts.mjs`. |
| `termcontrol/app/index.html` (1 hunk) | live block added | Main side was empty. The live side adds the approved phone-inbox styles. Main's approved 640px calm design (6e4c91322: bot feed and composer at 640px, link chip, step labels) merged cleanly and is unchanged. |
| `termcontrol/app/terminal-chat.css` (2 hunks) | live (file now byte-identical to live) | Both sides styled the same terminal-chat screen. Main: 760px column. Live: later approved iterations (bb83a87b5, 74a78176b, 4fd23f345) with a 640px desktop measure, a composer no wider than the conversation, and the quiet send button. Same screen implemented twice → live. On desktop this is the same 640px column as main's approved design. Main's usage-divider and fit-content rules exist on both sides (live has them cherry-picked) and are kept. |
| `termcontrol/test/terminal-chat-layout.test.mjs` (6 hunks) | live | Live keeps every main check and adds checks for the 640px layout, the visible timestamp and the phone draft. Main's desktop row-height check became "title + timestamp + 30" because the live row shows the timestamp; it was adjusted, not dropped. |
| `scripts/lib/bot-model-lifecycle.mjs`, `scripts/run-bot-model-lifecycle.mjs`, `tests/bot-model-lifecycle.test.mjs` | live | Live-only additions: exact bound batch-completion verdict and its test. Main's lifecycle changes merged without conflict. |
| `docs/regression-matrix.md` | both | Main's TF-248 and TF-249 rows, then the live TF-261/262 section. |
| `docs/issue-registry.json` | later `updatedAt` | Entries merged cleanly. `termfleet-issues check`: PASS, 246 records, no duplicate IDs. |

## Proof

- Named tests on the merge: held-owner-message-never-silent, queued-owner-admission, terminal-chat-layout, bot-model-lifecycle → 118/118 pass.
- Full termcontrol suite on the merge (`node --test --test-concurrency=4 termcontrol/test/*.test.mjs`): 4107 tests, 4053 pass, 46 fail. My branch baseline: 4107 / 4055 / 44.
- 5 failure names appear only on the merge. Each was re-run alone on the merge and on the branch:

  | Test file | Alone on merge | Alone on branch | Verdict |
  |---|---|---|---|
  | `engine-restart-correlation` | 31/31 | 31/31 | load flake |
  | `drop-files` | 6/6 | 6/6 | load flake |
  | `chat-language-labels` | 1/1 | 1/1 | load flake |
  | `owner-assignment-review-process` | 1 fail once, then 2/2 twice | 2/2 | flaky bridge-spawn test |
  | `bot-browser` | 6/7 | 7/7 | **real, and already failing on `main` itself** (6/7 on a clean copy of `aff41001f`) |

- Why `bot-browser` fails: main's approved live step labels (6e4c91322) changed the browser step to "Browser: click" / "Opening <site>", but did not update this test, which still expected "Using the browser". Fixed in a second commit on the merge branch: the assertion now expects the approved label, and one more assertion covers the site form. The test was updated, not dropped; it passes 7/7.
- Net: no new failure from the merge.

## Not done / not proven

- Not shipped, not pushed, `main` not moved. Promoting `merge/main-2026-12-06` to `main` and any private-remote backup are the manager's next step.
- The merged chat screen was checked only by the headless layout test, not by eye. Visible differences from main come only from the live branch's already-approved iterations listed above.
