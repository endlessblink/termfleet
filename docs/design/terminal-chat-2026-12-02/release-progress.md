# Chat redesign delivery — in_progress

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

Remaining: exact-candidate private release gate, fresh bridge cutover readiness, supported ship with rollback, loaded asset hashes and responsive live read-back, safe private-main integration, physical phone/owner acceptance. Never restart the keeper or silently include unrelated changes. TF-250 remains open.
