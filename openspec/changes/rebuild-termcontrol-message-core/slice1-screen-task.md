Goal: Give Noam the health-coach trial chat in the design he picked.
Task: Slice 1 task S1.5 — the chat screen at a trial link, built to design A.

You own exactly this piece. Read first in /media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ : PLAN-SUMMARY.md, decisions.md (D3, D4, D38, D40–D47, D54, D55, D65, D72, R7, R14, R16, R41, R42, R45, R48, R58, and "Noam picked chat design A"), design-cleanup.md, specs/record-views/spec.md, mockups/option-a.html (+ the two option-a PNGs) — design A is LOCKED: build to it; any deviation needs Noam's OK. Then termcontrol/core/README.md and termcontrol/runner/README.md.

Build: shared React components (D65) for the chat screen, served at a separate trial path by the existing signed-in gateway (R45), reading ONLY the core's shared view (R41) for one conversation and sending owner messages / Stop through the gateway to the runner. Must have: ticks per exact stage (R48), one quiet working row with Details, folded hand-offs and internal items (D4, D72), picture previews, drafts kept (D40), no scroll jumping (D41), no flashing (D42), truthful running animation (R16), Stop shown when running or unknown (R14), paged history (R42), Hebrew/English order (D54), full width, phone and desktop.

Prove it: behaviour tests against a private core + runner with FAKE providers only (no real AI); headless screenshots at 1400x940 and 390x844 compared side by side with option-a PNGs (xvfb/headless only — never on Noam's screen); check no horizontal overflow, Stop works, a picture message shows a preview and ticks.

Do not switch the live chat, do not ship, never touch Noam's running terminals, never push to GitHub. Commit only your new files on main and report in plain words. When done: termfleet-team close self
