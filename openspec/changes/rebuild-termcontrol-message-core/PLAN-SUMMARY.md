# The TermControl rebuild — one page

**Why:** the same failures kept coming back because the facts lived in dozens of files written by many parts, and the app guessed instead of knowing. We rebuild the base, not the look.

**The base (all slices stand on it):** one SQLite database holds everything that happens. Only one small core service writes to it. Agents report what really happened; nothing is guessed. Every screen shows the same data, so no two screens can disagree. Bots wake only for real events from a rule list you can change. The terminal engine stays as it is but gets checked. Sized for a power user, with no defense against attackers.

**How we go:** one slice at a time. Before each slice you approve what it does; you watch it being built; at the end you use it for real. It counts as done only when your real chats show it, never on tests alone. The old app keeps working until you switch.

| Slice | What you get | How you check it |
|---|---|---|
| **1** | You pick one of 3 clean designs for the chat. Then one real bot chat runs on the new base: your message → bot → helper → result back. Stop always works, ticks are true, there's no noise, it doesn't jump or flash, and pictures show as pictures. | You use that chat for a day, side by side with the old one; the scorecard compares them. |
| **2** | All bot chats move to the new base. The hourly reminders are gone. Turns are small and built from the record, so tokens drop, starting with the Freelance Desk (72% of Claude). There's a per-bot budget with one alert at 80%, Langfuse shows costs, and the usage meter is true (no false "on Codex until Claude resets"). Switching providers keeps the context. | Weekly usage per bot on the scorecard; the bots answer every message. |
| **3** | Terminal agents report real events. Terminal chats use the same clean screen. Bot helpers run directly instead of having text typed into them. One supervisor starts, limits and safely closes helpers. Startup prompts are answered from your list. | No more "NOT delivered", and no stuck input boxes; finished helpers close themselves. |
| **4** | Every screen reads the same base: the requests list, question cards, desktop map cards, sidebar, health and Quest. You can dismiss items and hide the requests panel, manage groups, keep drafts, and see estimates with a slip alert. | Phone and PC always show the same thing. |
| **5** | The rest: voice on the phone, sign-in recovery, remote access, the merge watcher, the complaints flow to Obsidian, research look-up, and the full slash menu. | Each checked on your real use. |
| **Switch** | The new app becomes the default. | Only after the scorecard is fairly better and you say so. |

**Running alongside:** the 42 unconfirmed terminal issues each get a decisive check; the ones that affect daily use must be settled before the switch.

**Rules that hold throughout:** your exact words travel with every task; "done" needs proof of what you asked; anything you approve is locked; Stop is always there; questions come to you through the question tool; Sonnet / your GPT model as the floor, never cheaper models.

Full detail: decisions.md (D1–D81, R1–R60), specs/, tasks.md, coverage.md, requests-audit.md.
