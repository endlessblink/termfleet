Goal: Give Noam three clean designs of the TermControl chat screen to choose from.
Task: Slice 1 task S1.0 — three mockups of the bot chat screen, built inside the real interface.

Read first, in
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ :
design-cleanup.md (the exact problems, from Noam's screenshot), decisions.md (especially D3, D4, D38, D40–D47, D54, D55, D72, D73, R7, R14, R48), specs/record-views/spec.md.

Make three distinct mockups of ONE bot chat screen (desktop width and phone width), using the real app's look (termcontrol/app styles: Rubik, current colors) — keep the Grok Bot feel. Use realistic content from the fine-tuned / health-coach chats (Hebrew + English). Each mockup must fix every row in design-cleanup.md, show Stop while work runs, one quiet working row with Details, ticks per stage, picture previews, full width, no squeezed text, no internal notices, a calm one-line header, a hideable requests panel.

Output: openspec/changes/rebuild-termcontrol-message-core/mockups/ with option-a.html, option-b.html, option-c.html (standalone, no network), plus headless screenshots of each at 1400x940 and 390x844 (xvfb / headless Chromium only — never on Noam's screen), and README.md saying in 2 plain lines per option how it differs. Commit only that folder.

Rules: no changes to the live app or its code; never touch Noam's running terminals; no real AI calls; never push to GitHub. When done: termfleet-team close self
