# Real-proof audit, 10 Nov 2026 09:45 (live release 77fee2214b)

Each listed task checked against Noam's real chat records and the running service's own audits. Tests never count.
"No occurrence" means the situation the task is about did not happen in real use since it shipped, so it cannot be called proven.

Result: PROVEN 6, NOT PROVEN 33, NOT BUILT 5 (44 tasks).

| Task | Verdict | Evidence |
|---|---|---|
| S2.31 | NOT PROVEN | Scorecard since 9 Nov 21:00, all bots: 14 things he would hit (4 results never reached, 8 failed hand-offs, 1 silent, 1 error) |
| S2.35 | NOT PROVEN | 10 Nov 08:23 Freelance-desk uncertain delivery: other bots kept running, but its 4 results held since 09:07 |
| S2.41 | NOT PROVEN | 5 real helpers started through backend intake; none with the window closed or loading |
| S2.25 | NOT PROVEN | No denied event in any real chat since the ship; week of shadow comparison not done |
| S2.42 | PROVEN | Lifecycle log: Claude agent refused 6, 7, 8 Nov, revived by itself at 9 Nov 16:53 service start |
| S2.39 | NOT PROVEN | No ask with an interrupted sender (no occurrence) |
| S2.38 | NOT PROVEN | No real refused completion on record; checker tasks read Verifying again |
| S2.22 | NOT BUILT | Only section recording exists; kept as clean-up |
| S2.24 | NOT BUILT | State split not started |
| S2.5 | NOT PROVEN | Fresh starts at 10-12% seen in four bots; 533k per turn, no drop yet |
| S2.40 | NOT PROVEN | No real compaction with re-injection on record |
| S2.67 | NOT PROVEN | pc-helper 08:33 reported the result hidden since 01:12 (good); Freelance-desk has 4 finished results held since 09:07 |
| S2.68 | NOT PROVEN | No helper finished after a later message of his since 9 Nov 19:40 (no occurrence) |
| S2.70 | NOT PROVEN | No 10-minute pause since the ship (no occurrence) |
| S2.95 | NOT PROVEN | pc-helper: 13 real engine turns, 0 fallbacks, conversation ready 1.5 s (was 11.8); his own message still waited 25 s for a first sign |
| S2.62 | NOT PROVEN | pc-helper 09:10 card has options, default and no-answer outcome; others lack the outcome |
| S2.64 | NOT PROVEN | Only "still working, running N min" rows; map card and sidebar not built |
| S2.74 | PROVEN | Question card posted for a Codex helper: Income-Zen 9 Nov 17:16, Freelance-desk 10 Nov 08:38 |
| S2.71 | NOT PROVEN | One case, chat only; main candidate not deployed |
| S2.72 | NOT PROVEN | Status audit 0 violations at 09:41 but keeps only the latest sweep; app header path not covered |
| S2.73 | NOT PROVEN | Replay harness is test-only; two cells still missing |
| S2.65 | NOT PROVEN | Audit live, 0 violations; no false "working" case to catch (no occurrence) |
| S2.66 | NOT BUILT | Scorecard has no silent-gap, stated-wait or estimate lines |
| S2.85 | NOT PROVEN | First visible sign 12-48 s on 9 Nov evening, 25 s on 10 Nov 08:39 |
| S2.86 | NOT PROVEN | pc-helper: blocked helper led to two cards, not one; Freelance-desk's 4 blocked helpers produced no card |
| S2.87 | NOT PROVEN | After the ship bots still said "waiting, shown above / in the card" with no card (9 Nov 22:23, 22:52); wider rule live since 23:47 |
| S2.88 | NOT PROVEN | Two terminal question cards on 10 Nov; he answered neither through the box |
| S2.89 | NOT PROVEN | He said "this still looks bad" after the ship; no later look |
| S2.90 | NOT PROVEN | No record of him seeing the header |
| S2.91 | NOT PROVEN | Built; no record of him seeing the map card |
| S2.92 | NOT PROVEN | Guard fired 7 times on 10 Nov, no raw access line or status word after 08:37; he tapped no Allow (no occurrence) |
| S2.93 | NOT BUILT | Tap recording not built |
| S2.94 | NOT BUILT | Open parts not built |
| S2.75 | PROVEN | Coverage matrix document exists, 15 failure classes with detectors |
| S2.76 | NOT PROVEN | Audit live (0 findings); never shown to him; owner recording not built |
| S2.77 | NOT PROVEN | Freelance-desk 09:07: four helpers ended needing him, no card and no line in the found list |
| S2.79 | NOT PROVEN | Gate runs in every release; nothing reintroduced for it to catch (no occurrence) |
| S2.80 | NOT PROVEN | Test only, step 1 |
| S2.78 | PROVEN | Found list written by the live service (12 real things at 09:41); the 06:0x run caught the pc-helper case. Not shown to him yet |
| S2.81 | PROVEN | Real run filed 2 plan tasks |
| S2.82 | NOT PROVEN | Checks still flaky; the repeated notice fix is live since 09:38 |
| S2.37 | NOT PROVEN | Its five checker tasks read Verifying, none Done |
| S2.50 | NOT PROVEN | No record of his look at the redesigned screens |
| S2.55 | PROVEN | A result held 69 h reads delivered after the 7 Nov release (1 case) |

Closest to provable: S2.67 (Freelance-desk's 4 held results reach the chat, then a day with none held); S2.41 (one real helper start with the window closed); S2.95 (first sign under 10 s on his own message, or a second bot on the engine); S2.68 (a helper finishing after a later message of his, result still delivered); S2.88 (he answers one terminal question through the box).
