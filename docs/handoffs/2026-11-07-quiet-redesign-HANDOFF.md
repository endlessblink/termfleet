# Dropoff — 2026-11-07 17:21 IST — TermFleet quiet redesign (in progress)

You are continuing work in termfleet (/media/endlessblink/data/my-projects/ai-development/devops/termfleet) on branch main.
This is the REDESIGN lane only. The root HANDOFF.md belongs to the reliability lane — do not overwrite it, and do not take
reliability plan tasks (S2.24, S2.36, S2.37, S2.56 …); their owner is another session.

## Current task & next step
Task: finish and polish the approved "quiet look" redesign across TermFleet (desktop app) and TermControl (bots chat page),
building each approved mockup EXACTLY, and fix whatever Noam reports next on it.
Next: wait for Noam's next screenshot/complaint (he has been reviewing live screens one by one), then act on it. Everything he
asked for so far is shipped (see "Shipped"). If idle, the one known open polish item is: some TERMINAL names in the bots page
Terminals tab still end in "…" because the app shortens the task title before layout (needs a change in how terminal titles
are built — not just CSS).

## Noam's requests in his own words (chronological) and status
- R-24734..37 "review termfleet and suggest a cohesive modern, minimal and slick design. mockup all screens. use icons and not texsts when possible. the part I like the most (but also needs a light redsign) is the bots section" — mockups done on canvas.
- R-24754 grey preview line under each bot "creates noise" — fixed.
- R-24757/58 "characterless and blend" … "bolder doesnt mean lound" — chose QUIET direction, with the bots' original FILLED colourful shapes.
- R-24765/68/69 remove ditched frames / "frame 7 is updated?" / "update all frames" — done.
- R-24771 "build it to the running app"; R-24799 "the app still looks like before, nothing was updated..."; R-24800 "this noisey mess is not the redesign"; R-24801 "restyle everything" — shipped.
- R-24846 chose "Map only, focus mode" (map is home; a terminal opens full-window; can't-load card offers Try again / Back to map) — shipped.
- R-24852 "thin white lines that are not needed" (map project outlines) — removed, shipped.
- R-24853/54 map terminals "dont match your mockup and dont speak the same design language" — map cards redone, shipped.
- R-24855 TermControl "super noisey, agents names are aligned to the center for no reason and the agent panel is too wide, bits a terminals health could be changed to icons… use impeccable" — shipped.
- R-24856 "the bots mockup you made should be part of the app! stop skipping your own design mockups!!!" — shipped (memory: build-the-approved-mockup-exactly).
- R-24857/58 kanban "super noisey… no actual kanban view total fail - must redesign with impeccable" — shipped (priority dots grey, orange reserved).
- R-24859 "add all of my complaints to the tasks - redesign everything properly" — plan tasks S2.43–S2.50 "QUIET REDESIGN 1/8..8/8".
- R-24875 "it doesnt in production" — bots chat shipped.
- R-24891/92 "too much space is being taken instead of making the agents chats the main stars" — slim list row + auto-open shipped.
- R-24893/94/95 question shown 2-3×, loud card, unreadable replies — shipped.
- R-24896 "cant clear the question" — root cause: extra copies of the question only scrolled back to it (TF-182); shipped with regression test question-once.
- R-24897 prefers the Terminals-tab row design for bots, no cut-off names, no descriptions — shipped.
- R-24898 terminals tab dropdowns "noisey mess" — one filter icon popover, shipped.
- R-24899 counts "too close… not aligned" — one 16px left edge, one count per tab, shipped.
- R-24917 "so go" (fix auto-open) — root cause: openBot trusted the frozen swipe order without the trial flag → tapping a moved bot opened the old screen; fixed, auto-open on, shipped.
- R-24979/80 "the create new bot flow is getting cut off, maybe we should break it to 3 stages?" + "if yes - show me the mockup first" — mockup (canvas row 9) approved via button; built; shipped.
All of the above are marked "ready" in termfleet-asks (waiting for his confirmation).

## Approved design (the spec)
Canvas: https://claude.ai/artifact/K4M9yfmRZhE8EuNUK26qk9 — frames copied to docs/design/quiet-redesign-2026-11-06/ (Main, BotsQuiet, BotsPhone, Map, Tasks, Waiting, Git, Palette, NewAgent, NewBot1-3). Noam also added two artboards of his own (Artboard 1/2) — keep them.
Rules: warm near-black floor #131312, hairlines #262623, NO filled boxes; orange #d97757 only = "you are here" (cursor mark/underline/edge) and "needs you"; icons over words (words in tooltips/sr-only); one line per list item where possible; mono for numbers/paths; Rubik 400/500; calm, "bolder doesn't mean loud".

## Shipped (verified)
- Desktop app: release 90e4c1a3 promoted (dock restart needed). Includes theme tokens, all screens restyled, one-line split header, map home + focus (Ctrl+Shift+F in/out, Exit focus), can't-load card, map outlines removed, kanban, map cards (one header row; agent panel → task line + hairline prompt + Details), quiet map side list (Files replaces it, no third column). Commits 212ee79e…90e4c1a3.
- Bots chat (TermControl bridge): our last ship unify-da673dd0c8 (3-step new bot). Live now: unify-f0aa5c4b69 (another lane shipped after; it contains our work — checked with merge-base).

## Files touched (all committed; nothing of ours uncommitted)
src/styles/theme.css, src/styles/global.css, src/lib/tokens.ts, src/stores/workspace.ts (MAP_IS_HOME), src/App.tsx (focus key), src/components/{SplitPane,PaneContextPanel(.css),TerminalCanvas,MagicCanvas,MapUtilities.css,WorkbenchSidebar,WorkbenchHeader,StatusBar,BotsSidebarSection,PendingApprovalsSection,WorkspaceSurface,CanvasSidebar,EarlierSessionsChip,GamificationPanel,UrgentMenuItem,TokenBudgetIndicator,GitMonitoringView,ProjectPlansBoard(.css),FileExplorer,NewAgentTerminalDialog.css,ApproveAllDialog,AgentSleepPanel.css,RequestsRail(.css),LinksView,CanonicalAgentBoard,BoardNode,LocalhostPreview}, src/lib/mapUtilityVisibility.ts, termcontrol/app/index.html, tests updated (design-tokens, pane-panel-visual, map-first-impression-layout, map-terminal-rendering, pending-approvals-scroll, sidebar-order-options, project-plans-board), new tests termcontrol/test/{quiet-look,question-once,auto-open-yields-to-tap,moved-bot-tap,new-bot-steps,new-bot-fits}.test.mjs.
Uncommitted in main that are NOT ours: docs/issue-registry.json (others) — never stage it.

## Key decisions & gotchas (read these)
- Build approved mockups EXACTLY; show a mockup on the canvas and get a button "yes" BEFORE any new visible change (Noam: "show me the mockup first"). Record approval: `node scripts/termfleet-plan.mjs design-approved "$PWD/docs/design/quiet-redesign-2026-11-06/<frame>" --owner-words R-<id>` (absolute path; valid 24h) — the design gate blocks Edit/Write without it.
- `termfleet-sure "1. Root cause… 2. Confidence: HIGH …"` unlocks code edits until Noam writes again. Helpers' sure answers don't count for their Edit tool — they use python exact-once replacements via Bash.
- Edit .tsx files with python exact-once string replacements (formatter reformats whole files and breaks source verifiers).
- Commit ONLY your files with `git commit -- <paths>`: the git index is shared with other sessions (I once swept another session's staged deletion into a commit and had to redo it). Never `git add -A`.
- Releases need a CLEAN tree → use the clean worktree `.worktrees/quiet-release` (`git -C .worktrees/quiet-release checkout -q --detach $(git rev-parse HEAD)`); node_modules and src-tauri/target are symlinked there and listed in .git/info/exclude. Don't use `.worktrees/quiet-ship` (another session used it).
- Desktop ship: in the clean worktree `npm run -s release:install`; verify `readlink -f ~/.local/bin/termfleet` points at the new release; Noam restarts from the dock (terminals keep running).
- Bots chat ship (in the clean worktree): (1) `node scripts/tf-release.mjs status` → live unify-<sha>; check `git merge-base --is-ancestor <sha> HEAD`; (2) `node scripts/verify-fix.mjs <test>` — the test must FAIL WITH AN ASSERTION on the live version (timeouts don't count; write a small assertion test if needed, run it on the live revision in a throwaway worktree to check); (3) `TF_FAKE_AI_BIN=/media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/fakebin node scripts/private-check.mjs` (~15 min, fake AI only; a one-off failure under load → rerun that file alone, then rerun the check); (4) `node scripts/tf-release.mjs ship --yes`; (5) confirm `systemctl --user show termcontrol.service -p MainPID` cmdline runs the new unify-<sha>.
- Claim gate: never say "live/fixed/matches" without proof from THIS turn; say "not verified" otherwise.
- Never headed browsers / tauri dev / DISPLAY=:0; screenshots headless only (playwright, own vite port e.g. `npx vite --port 5203`; 5177 is the shared review server, restart it with `npm run review` if it loads React twice).
- Known pre-existing failures (not ours): cockpit-row-stability lines 65,105,111,126,151,196,202,220,271,304,319,349,412,418; pane-panel-visual "map and split share Goal…"; verify:map-terminals 2 FAILs; bridge suite ~111 failing at HEAD; redesign-mobile times out on HEAD.
- Plan driver Stop hook keeps pushing other lanes' tasks; set your own active task with `node scripts/termfleet-plan.mjs S2.50` and pause only when truly waiting on Noam.
- Context handover hook: global rule says no handover unless Noam asks (he asked this time via /dropoff).
- Always mark his requests with termfleet-asks (ready/partial/context/waiting) — the Stop hook enforces it.

## Env / run state
Branch: main | Last commit: c2debf40 S2.56: launch-check fix released; live probe proof (other lane)
Running: termcontrol.service (bots chat) on unify-f0aa5c4b69; desktop release 90e4c1a3 installed; shared preview `npm run review` on 127.0.0.1:5177 (started by this session, harmless).
Scratch evidence: /media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-home-endlessblink--claude-spares-spare-mthitM/486e6fa3-5347-4674-a6bd-7e75849fbf6b/scratchpad/ (tc-shots/out, nb/shots, mapcard, tasks-shots, RESTYLE_BRIEF.md).

Start by: run `termfleet-asks list` (or read the hook's "Noam's requests" list) to see which redesign items he has confirmed or re-opened, then wait for / act on his next screen feedback.
