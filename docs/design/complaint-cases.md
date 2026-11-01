# Noam's complaints as test cases (1-2 Nov 2026)

Each case is a real thing that happened in his chats. "Covered by" says which mechanism removes the whole class. "Measured" says whether the real-reply quality report (scripts/real-reply-quality.mjs) can see it today.

| # | What happened | Right behaviour | Covered by | Measured |
|---|---|---|---|---|
| 1 | "This turn ended without a written reply." | Every turn ends with a real reply | closing-reply rule (live) | yes (empty) |
| 2 | Endless "Checking something" lines | Steps fold into one line | step folding (live) | no |
| 3 | Agent finished, bot said nothing | Bot reports with the findings | finished-agent wake + Codex fallback (live) | yes (silent after finish) |
| 4 | Raw agent report pasted, English/Hebrew mixed | One plain line, report behind a fold | card + reply contract (live) | partly |
| 5 | Panel with 100 old requests, no context | Panel shows what needs him and what runs | processes panel (live) | no |
| 6 | Every message of his ("well?") became a request line | Messages are not requests | processes panel (live); Work Order decides what is a request | no |
| 7 | He writes Hebrew, bot answers English | Same language, labels too | reply contract (live) | yes |
| 8 | Long, unstructured, no paragraph breaks | At most 4 short lines, blank lines between parts | reply contract + paragraph breaks (live) | yes (long) |
| 9 | Jargon and ids ("scope", "inventory", terminal ids) | Plain words, no ids | contract + standing rules (live) | yes (ids) |
| 10 | "Open Sessions → pc-helper" errands | Bot does it, or a question card | contract (live) | yes (errand) |
| 11 | Trust-folder question with nothing to click | Buttons in chat | screen-prompt card (live, trust only) | no |
| 12 | Bot cannot write outside its folder | Asks with an Allow button | folder access (live, Codex bots) | no |
| 13 | "I have no ETA" | Minutes, as an estimate | ETA lines + hand-off row (live) | no |
| 14 | "The review has returned" with no results | The results themselves | empty-report rule (live) | yes (empty) |
| 15 | Process cards: agent name twice, forwarded text, stuck "1 minute" | Plain purpose, honest estimate | processes panel (live) | no |
| 16 | Long scan kept running; the "use the faster tool" instruction waited behind it | Changed goal stops the old job | interrupt rule (live, rule only) + **Work Order route** | no |
| 17 | Bot invented limits (read-only, no installs) | No limits he did not set | standing rule (live) + **Work Order hand-off shape** | no |
| 18 | Finished requests stay in the list | They clear themselves | done line (live) + **Work Order closing** | no |
| 19 | Prompt for outside research sat inside prose | Copy-ready block | contract (live) | yes |
| 20 | "Codex until Claude resets 19:00" when Claude had room | Never invent a reset time | switch-failed state (live) | no |

## What the walk-through shows

- 15 of 20 cases are already removed by a rule that is live. The Work Order is **not** what fixes them.
- Cases 16, 17, 18 (and the decision in 6 of what counts as a request) are the ones nothing live fully covers: a rule only asks the model to behave. The Work Order makes the system hold the task (his words, done-when checks, route), so these are enforced, not requested.
- Not covered by anything yet: other terminal dialogs besides the trust question (11), and Claude bots needing other folders (12).
- Only 7 of 20 are measured. To call the Work Order done, 16, 17, 18 and 13 must get a measurement first (did the result meet the done-when checks; was a limit added; did the old job stop).

## Proposed order

1. Add measurements for 13, 16, 17, 18 to the quality report (no behaviour change, safe).
2. Build the Work Order for the pc-helper bot only, behind a switch that is off for every other bot.
3. Read-back of the done-when checks and the sidebar line are visible changes: mockups first, as always.
