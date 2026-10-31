# Coverage check: does the plan cover everything that went wrong?

Method: every known problem is a row; each row must point to a decision (D#) that removes its cause, or be marked a GAP. Nothing is built while a row is a GAP, unless Noam marks it out of scope. Sources: Noam's own complaints 22–30 Oct (docs/review-2026-10-30-why-it-keeps-breaking.md: 12 themes, archived chats, his 28 Oct audit, 1,156 bot hand-offs) and today's real-chat findings. Still to add: the ~160 rows of the issue registry (docs/issue-registry.json), one by one.

Result (31 Oct 11:15): 14 covered, 5 partly, 17 GAPS.
Update (31 Oct, after the second grill): every partial row and every gap now has a decision (D15–D33, mapping below). Still open: the ~160 issue-registry rows must be mapped the same way before building.

| Former gap / partial | Decision |
|---|---|
| Done without proof | D15 |
| Misreads asks, ignores rules | D16 |
| Jargon in replies | D17 |
| Approved work overwritten | D18 |
| No time estimates | D19 |
| Pictures/files not arriving | D20 |
| Provider switch drops context | D21 |
| Folder-trust/hook prompts; routine permission stalls | D22 |
| Idle terminals, freezes, memory | D23 |
| Expensive models / past allowance | D24 |
| Broken hook kills turns; busy shown as crashed | D25 |
| PC-only links on the phone | D26 |
| Old build published; version sprawl | D27 |
| Made-up options | D28 |
| Research ignored | D29 |
| Stale/repeated questions | D30 |
| Slow or no reply | D31 |
| Other phone screens | D32 |
| Misfiring guards | D33 |

## Covered
| Problem | Decision |
|---|---|
| Stalls / bots idle with work left | D5, D7 |
| Wrong status and counters (0/N) | D1 (views of one record), D2 |
| Dropped tasks, lost requests | D1, D7 |
| Closed things come back, open things vanish | D1 |
| Messages never recognized as read | D2 (ids + agent hooks) |
| One message delivered up to 6 times | D1 ids, D6 |
| "Close your terminal" sent ~15 times | D1 ids, D7 |
| Worker shown in the wrong chat | D1 ids |
| Hidden queue, silent bot (Freelance Desk today) | D7 |
| Helper results never reach the bot | D2, D5 #7 |
| Two agents on the same task / folder | D5 #10 |
| Noise: walls, delivery codes, activity lines | D4, D12 |
| Usage meter wrong; Claude blocked by a stale reading | D11 |
| Hourly reminders wasting tokens | D5, D8, D12 |

## Partly covered
| Problem | What is missing |
|---|---|
| Fake, stale or repeated questions | when a question expires or is superseded is not decided |
| Slow or no reply | no speed target; nothing says how fast a reply must start |
| Phone UI glitches | D3 covers chats only; other phone screens are not in the plan |
| Busy agents labelled crashed | D2 covers agents with hooks; what happens when a hook itself breaks is not decided |
| Guards misfiring (false "NOT delivered", day-old warnings) | D8 covers wake rules, not other guards |

## GAPS (no decision yet)
| Problem | Source |
|---|---|
| "Done" claimed without proof | 48 complaints, 35 hand-offs |
| Misreads what Noam asked; ignores standing rules | 48 complaints |
| Jargon in the bots' own replies | 43 complaints |
| Approved work gets overwritten (approved = locked) | archived chats, 7 |
| Hours of work with no time estimate or slip warning | archived chats, 18 |
| Pictures and files not arriving | 12 complaints, 4 fixes |
| Provider switch drops context while saying it carried over | 28 Oct audit; today's two pauses |
| New terminals blocked by folder-trust / hook prompts | 5 hand-offs, 4 fixes |
| Routine permission prompts stalling agents | 3 hand-offs |
| Idle terminals not closed; PC freezes; memory per agent | 38 complaints, 7 fixes |
| Agents launched on expensive models | ~10 hand-offs |
| A broken status hook kills agent turns (hooks become critical under D2) | 2 hand-offs |
| Local-only links sent to the phone | hand-offs |
| Old build published / installed app older than the code | archived chats, hand-offs |
| Branch and version sprawl | archived chats |
| Made-up options on choice cards | archived chats |
| Paid prior research ignored | archived chats |
