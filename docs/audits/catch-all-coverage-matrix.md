# Catch-all coverage matrix (S2.75, 9 Nov 2026)

Every kind of failure Noam reported in the last two weeks, and the automatic detector that would have caught it before him.
A row with "GAP" has no detector and is a task in the Catch-all lane. Detectors marked "sweep" feed the 3-hourly what-I-found list (S2.78); "replay" means a recorded real case runs before each release (S2.79).

| # | Failure Noam hit (request) | Detector | Status |
|---|---|---|---|
| 1 | A helper finished and the agent never passed it on (R-25067) | wake verdict note after 60 s (S2.67); scorecard "results never reached him" in the sweep | Covered |
| 2 | All automatic work paused for 20 hours, nothing said (R-25067) | pause alarm push after 10 min (S2.70) | Covered |
| 3 | A question a helper asked never reached the chat (R-25059, R-25437) | question reader S2.57; card for unknown state S2.71; replay "income-zen-async-question" | Covered |
| 4 | Terminal waits for his answer but reads working / idle / loading (R-25437) | status audit S2.65 only checks working panes | GAP: no rule for "open question but state is not waiting" (task S2.72) |
| 5 | A dead terminal he never asked for (R-25604) | unasked-terminal audit S2.76 in the sweep; replay "unasked-dead-terminal" | Covered |
| 6 | A helper hands him a step in plain text, card says Finished (R-25598) | final-message question S2.77; replay "final-message-needs-noam" | Covered |
| 7 | Active terminal shows no progress (R-25061) | progress record S2.64 | GAP: no check on a real working agent (open part of S2.64) |
| 8 | Starting another instance fails while the window is closed or stuck (R-24672) | backend starter S2.41; CLI names the failing layer; scorecard "failed hand-offs" | Covered, real-chat proof pending |
| 9 | Keeper runs older code than the release (R-25360) | doctor warning in the app | Covered (warning only; restart needs his go-ahead) |
| 10 | "Live" claimed without proof (several) | live-version gate and claim gate | Covered |
| 11 | The plan tool itself refused a task after ~50 adds (9 Nov) | none; found by accident | GAP: task S2.82 |
| 12 | A release check timed out under load and blocked a ship (9 Nov) | none; retried by hand | GAP: task S2.82 |
| 13 | Silent bot or slow answer in a real chat | scorecard "silent" and "slow" in the sweep | Covered |
| 14 | Errors in a real chat | scorecard "errors" in the sweep | Covered |
| 15 | Why a pane's connection reads "unknown" at all (R-25437) | none | GAP: open part of S2.71 |

Replay fixtures live in termcontrol/test/fixtures/replays/index.json; add an entry there for every new class.
