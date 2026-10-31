# Design brief coverage

Scope: S1.0 offline design choices only. A selection locks the design before S1.5 implementation.

| Screenshot problem | Representation in all three options |
|---|---|
| Repeated activity lines | One updating work row; a single Details disclosure contains steps and estimate. |
| Large hand-off boxes | One concise helper hand-off under Details; no instructions in the conversation. |
| Internal guard notices | Omitted entirely from the owner-facing mockup. |
| Internal chat list previews | Last answer or plain current task under each bot name. |
| Duplicate requests | Two distinct request fixtures with stable IDs, dismiss/undo and a hideable panel. |
| False fallback and usage claims | Fresh readings unavailable: provider unknown since 13:28, weekly usage unknown, both under the menu. |
| Narrow message column | Flexible conversation fills available width; hiding requests expands A; B uses the full remaining pane; C has no right panel. |
| Desktop status jargon | No bottom technical status bar; secondary connection information is in the menu. |
| Hebrew / English order | Direction is set per message, English bot names are isolated; numbers and delivery metadata stay separate. |

Additional requirements: persistent local drafts; no automatic scrolling in response to updates; no streaming redraw or flashing; opaque menus; visible Stop; stopping/stopped/resume states; picture enlargement and separate picture receipt; one sent tick, received ticks and explicit confirmed Read fixture; unknown receipt never promoted to Read.

The pages intentionally preserve the current warm Grok Bot palette from the real app and use embedded Rubik. They are standalone interface mockups, not new live routes or replacements for the live app.
Static fixture animation indicates the illustrated running state only and stops when the simulated Stop action completes. There is no real event source, so freshness, delivery and helper cancellation still need implementation and live proof.
