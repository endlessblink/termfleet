# One mechanism instead of many patches: the Work Order

**Why the same problems keep coming from different directions.** Today a bot treats what Noam writes as chat. It retells it to an agent in its own words (and adds limits he never set), runs whatever seems useful, and writes a free-form report afterwards. Nothing says what "done" means, so nothing can check the work, estimate it, or keep the panel and the replies honest. Every fix so far (language, length, ids, ETA, empty reports, panel lines) treated one symptom of that missing piece.

## The piece that is missing: a Work Order for every real request

Created when Noam asks for something to be done (not for "well?" or "eta?" messages):

1. **His words**, unchanged. This is what the agent receives, and what every result is compared with.
2. **"Done when"** — 1 to 3 plain checks, read back to him in one line and confirmed by his next message or one tap. Example: "Done when: the faster search tool is installed, it has scanned your home folder, and you have the list of the biggest folders."
3. **Route** — the shortest set of steps to get there. A step that does not move a "done when" check is not started. (This is what stops the long scan from running when the goal is the faster tool.)
4. **Progress and timeline** — each step has a start time and an estimate from past runs; "step 2 of 3, about 6 minutes" is derived, not written by the bot.
5. **Report** — built from the checks, one line each: met / not met / open, with the evidence (numbers, names, a link). A reply can no longer say "it is in progress" without saying which check it is waiting for.
6. **Closing** — the order closes when all checks are met. Nothing else closes a request.

## The hand-off to a terminal agent has three parts

1. **His words**, verbatim, first. Never retold.
2. **Context from the bot: facts only.** What is already known or done (earlier results, file locations, what was installed), the folder to work in, what the agent is allowed to use. This is where the bot helps the agent.
3. **The "done when" checks** he confirmed.

The bot may add facts. It may not add limits, a narrower scope, a smaller first pass or an assumption about what he wants. If it thinks a limit is wise, it asks him with one tap first. His words alone are not enough for the agent, and the bot's retelling alone is how limits slip in; the split keeps the help and removes the drift.

## Where he sees it

- **The bot list (left sidebar)**: under each bot, one line from its current order: what is being done now and the time remaining ("installing the faster search, about 4 min left"), instead of the last message text.
- **The right panel**: the order with its checks and route.
- **The chat**: the read-back of the checks at the start, the report from the checks at the end.

## What each of his complaints becomes

| Complaint | Becomes |
|---|---|
| Bot does not follow what I asked; invents limits | The agent gets his words and the checks; limits need his tap. |
| Wasteful processes | Route rule: no step without a check it serves. |
| Vague replies ("still in progress") | Reports are rendered from the checks. |
| No ETA / unclear timeline | Per-step estimate shown on the order. |
| Sidebar says nothing about progress | Each bot row shows its current step and time remaining. |
| Requests panel is clutter | The panel lists work orders (goal, route, progress), nothing else. |
| Finished but no message | Closing a check always produces the report. |
| Stuck / unclear processes | A step past twice its usual time is handled by the bot automatically. |

## How I make sure I understood

Each complaint you send becomes one automated check on real chats (the new real-reply quality report) before it is called fixed. Today the report covers language, length, ids, errands, empty reports and silence after finishing; the work order adds "did the result meet the done-when checks".
