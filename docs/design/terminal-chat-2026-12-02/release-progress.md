# Chat redesign delivery — in_progress

Latest: first release305151d6f5 is live and its served CSS matches. KeeperPID36201 and all9 pre-ship sessions are unchanged. Authenticated live-list review caught a usage-divider/toolbar overlap absent from the original synthetic fixture. Follow-up implementation01920e89, isolated candidate5ae3e19185 corrects conditional grid placement and adds native usage coverage. Old/new regression, build, updated same-link previews and independent visual review pass. Corrected candidate release gate is running; do not call the toolbar correction live yet. Physical-phone confirmation was requested and has not arrived.

Equal two-minute real-use windows around first ship (09:49:30–09:51:30 and09:52:00–09:54:00 Israel time) show0 observed bot turns and0 failures; this is no-activity evidence, not real-chat acceptance. The scorecard parser treats inputs as local time even with a Z suffix, so the earlier broad-window sample is not used for comparison.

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

Remaining: exact-candidate private release gate, fresh bridge cutover readiness, supported ship with rollback, loaded asset hashes and responsive live read-back, physical phone/owner acceptance. Never restart the keeper or silently include unrelated changes. TF-250 remains open.
