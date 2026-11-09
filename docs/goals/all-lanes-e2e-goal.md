# Goal: all lanes, end to end (Noam, 9 Nov 2026, R-26000)

/goal TermFleet: finish EVERY task on all three delivery lines, end to end, with no task dropped.

LINE A - Reliability: S2.31, S2.35, S2.41, S2.25, S2.42, S2.39, S2.38, S2.22, S2.24, S2.5, S2.40, plus S2.67, S2.68, S2.70, S2.95 (a long-lived app-server per bot so a bot turn starts in seconds; design first, build after Noam's go).
LINE B - Communication: S2.62, S2.64, S2.74, S2.71, S2.72, S2.73, plus S2.65, S2.66, S2.85, S2.86, S2.87, S2.88, S2.89, S2.90, S2.91, S2.92, S2.93, S2.94.
LINE C - Catch-all: S2.75, S2.76, S2.77, S2.79, S2.80, S2.78, S2.81, S2.82.
Also close S2.37, S2.50 and S2.55.

Rules:
1. A task counts only when (a) scripts/live-status.mjs shows it LIVE and (b) a real chat or the real app shows it fixed (scripts/seen-proof.mjs or the real-use scorecard, read from the real chat). Tests passing alone never count.
2. Work from a clean worktree (tf-release refuses untracked files); each change ships through private-check, verify-fix and tf-release ship.
3. Never take over Noam's screen or run a visible app without his button yes; never call a paid model on his accounts without his button yes; decisions only he can make go to him as one question card.
4. Every message of his is taken: done or ready with its own evidence, or handed over, or marked partial with the open parts named.
5. Update MASTER_PLAN.md status for each task as it moves; keep one task in progress at a time.
6. End with: "Live version: LIVE/NOT LIVE ..." copied from scripts/live-status.mjs.
