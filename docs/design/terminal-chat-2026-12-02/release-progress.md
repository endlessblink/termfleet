# Chat redesign delivery — in_progress

Latest: corrected release5ae3e19185 is LIVE as of 08:15 UTC on 2 December. Source01920e89 fixes the usage-divider/toolbar overlap found during first live review. Both served stylesheets match source bytes. Authenticated touch viewports390/320 and desktop1440 pass, including usage-toolbar separation, and independent review of the live captures confirms spacing, alignment and no horizontal clipping. KeeperPID36201 and all9 pre-ship sessions are unchanged. Physical-phone confirmation was requested and has not arrived; overall delivery remains in_progress.

Corrected release gate:1039 focused checks pass; whole suite4444 contains57 known failures plus one recent-mobile test which failed then passed on its configured retry (recorded as TF-251, not described as a clean first run). Two private move checks,25 send steps, live/candidate rehearsal and packaged smoke pass. Immutable release is ~/.cache/termfleet/releases/unify-5ae3e19185; supported rollback restores unify-305151d6f5. No keeper restart occurred.

Live captures remain private in the cache, never committed:390 SHA256 dee99df7143747a745077477b3cc85411134febe89021b48fecd5d7645e38eda;320 SHA256 30c0ba3a7dc494dbc38bc2298e70e225407ed536ed09af8d84b9d7071b27c8bb;1440 SHA256 8a5533670f08cc3876b8e6500cd2de89014a1a24b475f03bd4a68d698643565d. Read-only verification opened no conversations and sent no messages.

Equal two-minute real-use windows around first ship (09:49:30–09:51:30 and09:52:00–09:54:00 Israel time) show0 observed bot turns and0 failures; this is no-activity evidence, not real-chat acceptance. The scorecard parser treats inputs as local time even with a Z suffix, so the earlier broad-window sample is not used for comparison.

Corrected-ship equal one-minute scorecard windows10:13:30–10:14:30 and10:15:00–10:16:00 Israel time also contain0 turns and0 failures. This cannot establish real-chat acceptance.

Owner explicitly requested implementation, build, safe merge and publication of the shown actual-UI design on 2 December 2026. Soft rows are the selected implementation. The existing three-options.html URL is retained, including its airy anchor.

Task authority: existing project plan database through plan-door, not a new database. Parent S2.134; implementation S2.144, layout checks S2.145, publication S2.146, actual phone verification S2.147. Each task contains acceptance checks and ownership. Current projection check passes.

Implementation commit: 5f88232c. Four scoped files: native terminal-row CSS extracted from the oversized page, approved terminal chat CSS added, two stylesheet links, actual-page browser regression. No conversation routing, identity, send logic, provider logic or terminal keeper changes.

Isolated release candidate: 305151d6f5, exact live baseline 05e7cf196c plus only the redesign commit. The current development branch contains other unreleased bot work; it is deliberately excluded from this release. Nested worktree: .worktrees/chat-redesign-release. Built immutable release: ~/.cache/termfleet/releases/unify-305151d6f5. Building is not deployment.

Verification so far:
- Native layout regression passes at 1440, 390 and 320 in EN/HE. Old-live/new-candidate regression proof recorded on exact candidate; old code fails by assertion and candidate passes.
- Draft/navigation regression 4/4 passes.
- npm run build passes; existing chunk-size/dynamic-import warnings remain.
- Independent visual review of all six production captures confirms right-anchored short names, left-aligned English continuations, clear status/icon gaps and no clipping. These are synthetic fixtures using actual production code, not a physical phone.
- Updated same public comparison page: exact bytes, 18 decoded screenshots, anchors, desktop/mobile pairs and no horizontal overflow pass.
- Grok research limitations and exact design rationale: long-title-research.md.
- Initial read-only live audit found zero active bot replies, side responders, pending handlers and registered callbacks. Both new CSS paths returned404, correctly proving they were not yet deployed.

Private-main integration: implementation5f88232c and preview/evidence9d3e86e0 were safely fast-forwarded into private/main; remote hash9d3e86e0b4205417577dabafd15e304b5ac76fec read back. Local main matches. The remote is verified private. No public repository push occurred.

Follow-up source and preview evidence through ba3d604d8fb3475e08b61cff1fe4b6f9183b0676 are fast-forwarded to verified private/main and local main. Publication S2.146 is done; S2.147 remains verifying. Remaining manual action: refresh the existing app on Noam's physical phone, open the terminal list and a conversation, and confirm spacing, wrapping and chat controls. TF-250 remains verifying until that proof. No public repository push occurred.
