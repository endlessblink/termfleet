Goal: Make sure nothing Noam asked for TermFleet/TermControl was skipped.
Task: Audit every one of Noam's recorded requests about TermFleet/TermControl against the rebuild plan and the live app.

Why: Noam asked for a Stop button long ago; it was marked done overnight, but it exists only in bot chats while the guessed state is "working", never in terminal chats. His words: "if that was skipped over, I fear that something else has been too". The plan's coverage check used the complaint review and the issue list, not his own requests.

Read first: decisions.md, coverage.md and specs/ in
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/

Source: his requests, one note each, in
/home/endlessblink/home-data/app-data/sync/Dropbox/OBSIDIAN_SYNCED/MAIN VULT/TermFleet/Requests/
(frontmatter: request, status, project; body: "Noam's words", "What was done", "Evidence").
Include every request whose words are about TermFleet or TermControl itself (the app, bots' behaviour in it, chats, phone, terminals, cards, questions, requests list, helpers, delivery, status, stop, usage, design), whatever its project field says (many were sent to agent-manager, termfleet, claude-and-conquer, freelance-desk_dev, health-coach_dev, etc.). Skip requests about other products' own content.

For each included request, one row:
- id, date, his words (short quote)
- plan: which decision D# / spec requirement covers it, or GAP
- if status is done/ready: does it really exist in the live app today? Check the code that ships (main checkout, termcontrol/app, termcontrol/bridge, src/) and, where possible, a headless private check. Verdict: EXISTS (with where) / PARTLY (what is missing) / MISSING. Read-only: never touch Noam's running terminals or the live service.

Output: openspec/changes/rebuild-termcontrol-message-core/requests-audit.md with
1. a summary count (covered / gap; exists / partly / missing among done+ready),
2. a GAP table and a MISSING/PARTLY table first (these are what Noam needs),
3. the full table after.
Commit only that file. Do not change code or the plan's decisions. Never push to GitHub. No real AI calls. When done: termfleet-team close self
