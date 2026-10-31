# Chat design choices

## [A — Familiar chat](option-a.html)
Rounded messages keep the current chat feel; open requests sit in a hideable right panel.
On phones, requests move behind the menu so the conversation keeps the full width.

## [B — Open conversation](option-b.html)
An open transcript replaces message bubbles, with a compact chat list and a quiet progress shelf.
Requests open only when wanted, leaving the most room for reading on desktop and phone.

## [C — Conversation workspace](option-c.html)
A short request shelf above the conversation keeps next actions close without a right panel.
Warmer message surfaces group the conversation; on phones the shelf folds behind the menu.

| Option | Desktop · 1400 × 940 | Phone · 390 × 844 |
|---|---|---|
| A | [Desktop picture](option-a-desktop.png) | [Phone picture](option-a-phone.png) |
| B | [Desktop picture](option-b-desktop.png) | [Phone picture](option-b-phone.png) |
| C | [Desktop picture](option-c-desktop.png) | [Phone picture](option-c-phone.png) |

Open any HTML file directly: each contains its font, styles, picture and interactions, with no network dependencies.
All three show the same illustrative fine-tuned / health-coach conversation, based on the supplied design brief; no private chat transcript was copied.
The picture is an illustrative sound-picker screen, not a screenshot of a shipped feature. “Ready to try” is sample content.

Stop → Stopping → Stopped → Resume, Details, picture enlargement, requests, dismiss/undo and local draft recovery can be tried in each file.
These are offline simulations: Stop controls no real work, Send makes no request, and provider readings are explicitly unknown.
Running, received and read states are fixture examples, not observations of a live conversation.

Run from the repository root to reproduce all six screenshots and interaction checks:

```sh
node openspec/changes/rebuild-termcontrol-message-core/mockups/verify.mjs
```

See [verification results](verification.json) and [visual review](visual-review.md). No live app code, services, terminals or shared task status were changed; nothing was pushed.
The chosen design is still to be approved and implemented. These mockups do not prove that the live chat problems are fixed.
