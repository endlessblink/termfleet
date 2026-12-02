# Terminal conversations — design candidate

## Current candidate — continued 2 December

Status: in_progress — shipped, physical-phone confirmation pending. Corrected immutable release5ae3e19185 is live; loaded assets, touch viewport checks and independent visual review pass. All9 running terminal sessions are unchanged. Source is safely merged into private main and the same preview URL is updated. See release-progress.md for evidence and test limitations. This supersedes earlier approval-waiting and production-unchanged notes below.

Latest correction R-38908/R-38909: content-sized rows, smaller gutters, right-anchored title blocks with natural left-aligned English continuation. The same three-options.html URL remains in use. All three alternatives and desktop/mobile pairs are updated; selected production styling is Soft rows. Grok implementation could not be independently verified; research limitations are recorded in long-title-research.md.

## Selected direction — R-38895

R-38903/38904/38905: owner was viewing the same comparison page at #airy, which had not received the Soft-only alignment fix. Owner explicitly requires updating that exact existing URL, no new link. Moved right alignment into shared option CSS, aligned Airy status beneath title column, regenerated all screenshots and the existing comparison in place. Public checks now measure actual text-range right edges (<=2px), status/title edge agreement (<=1px), plus prior layout/draft/icon contracts for all three options and both languages. Public comparison exact-byte delivery and18 image load checks pass. Independent reviewer confirms corrected Airy desktop/phone in both languages; no overlap. No new preview URL created, no production changes.

Owner chose Soft rows and requested all list names/status aligned right. Soft now explicitly right-aligns names (including English text), keeps native identity icons on the right in either page locale, and aligns status symbols to the same right edge. The chat area is unchanged. Focused alignment guard failed before the correction and passes after: four representative rows/locale checks, desktop/phone status/name edge difference <=1px, alert gap >=9px. Local/public Soft verification and public comparison delivery pass. Independent visual review of desktop/phone in Hebrew/English confirms alignment and no blocker. This is the selected design direction with the requested correction applied to preview; live production implementation remains outstanding.

## Three alternatives — R-38888 / R-38889

Owner still found name/status text too aggressive and alert symbol too close to notification text, then requested three options. `three-options.html` now presents A Soft, B Compact, C Airy with the same actual native renderer, icons, controls and sample conversations; every option includes desktop and mobile in Hebrew and English. Shared candidate styles use regular-weight softer list text and a 10px alert mark/label gap (12px in Airy). No production edits.

Build `build-options.mjs`, run `verify-actual-ui.mjs --variant=soft|compact|airy` locally and with `--public`, then `build-comparison.mjs` and `verify-comparison.mjs`. Each variant verifies ten locale/viewport combinations, original icons, drafts/navigation, idle metadata removal, active/attention visibility, regular text and measured alert spacing. Comparison verification confirms exact public bytes, all18 embedded images loaded, all section links and no overflow at1440/390. Independent reviewer: all three visibly distinct and no blocker; prefers Soft for balance, Compact shows more names, Airy needs more scrolling. Preview remains unapproved for live use. Use generated comparison URL verbatim.

## Latest owner correction — R-38876

Owner: the terminal list is too overcrowded/noisy; the rest looks good. Revised only list presentation: quiet rows show name plus native icon; provider and age are removed visually (provider remains in the native accessible name and chat header), icons shrink to 30px, rows have 78px minimum height and larger padding, names wrap fully. Working, attention, unread and memory-warning rows retain status; native working progress marks remain. No chat/header/composer redesign in this revision.

Focused guard failed on the old visible idle metadata, then passed after CSS changes. Native `attention:true` fixture proves needs-you status remains visible. Local/public checks pass in both languages; public paired review loads all six images at desktop/phone widths. Independent visual review confirms attention stands out and no visual blocker; latest desktop SHA `9bffed23f4102e49deff06bfc855633036306105c85c71c6d6c718c0af194ce4`, phone list SHA `dd67c706d0b84361748bad73c4a94999be837046c9bafddc1d28c340fffa6360`. Review pairs now show the desktop chat beside the phone list, with unchanged phone chat available below. Live implementation remains unapproved.

R-38875 delivery correction: the manually transcribed URL sent in chat omitted bytes from the encoded directory and returned HTTP 404. The generated URL from `preview-link.mjs --verify` returns HTTP 200 with exact bytes. The previous lazy-image change did not resolve that wrong-address failure. Never manually transcribe this encoded URL: use generated output verbatim. Show `review-pair.png` directly in chat as well; it captures the full paired desktop/mobile preview.

R-38872 reported the review link did not load. Public inspection reproduced deferred screenshot images (three of six incomplete), not a fully blank document. Removed lazy loading; `verify-review.mjs` now confirms all six images loaded and no overflow at 1440/390. `diagnose-review.mjs` records public HTTP 200, body text, image state and an isolated screenshot. Reopened a cache-busted review link externally; actual owner-browser recovery remains to be confirmed. Public exact-byte hash after correction: `2f467ec10fba0cf5f9ffbda1c7c9199e0c401d908e916251b2cdc35f0dd65644`.

`actual-ui-review.html` pairs desktop and phone screenshots for Hebrew/RTL and English/LTR, with links into `actual-ui.html` for interaction. Both run or show the actual app renderers, fonts, palette and native terminal SVG icons. The only proposed UI changes are in `actual-ui-calm.css`: continuous tool rows, terminal row spacing, bounded reading width, compact phone identity, aligned RTL metadata. The safety footer has dedicated clearance.

The fixture contains twelve terminals and longer replies. Corrected the false SVG viewBox expectation to 40. Checks cover 1440, 1024, 768, 390 and 320px in both locales; native identity, per-pane draft persistence, phone back/list/return, footer clearance, toolbar ordering, desktop reading width, errors and network isolation. Both local and public runs pass. The public host injects analytics; CSP blocks it. Playwright's own worker-blocking init script throws on opaque origins, so it was removed; page CSP and removed automatic registration remain the isolation boundary.

Independent visual review found and resolved toolbar placement, footer clipping, narrow desktop prose and RTL metadata alignment. See `visual-review.md`. Preview evidence is not installed runtime or real-chat proof.

Reproduce in order:
1. `node docs/design/terminal-chat-2026-12-02/build-actual-ui.mjs`
2. `node docs/design/terminal-chat-2026-12-02/verify-actual-ui.mjs`
3. Same verifier with `--public`.
4. `node docs/design/terminal-chat-2026-12-02/build-review.mjs`
5. `node docs/design/terminal-chat-2026-12-02/preview-link.mjs --verify`

Plan-door still refuses status with generation-1022 drift; TF-250 is still unknown, while issue registry validation passes. No repair, recreation, completion or owner-claim success is asserted. After specific approval, reconcile that coordination gate before production edits. All changes in this continuation are scoped preview artifacts; no restart or deployment.

## Latest correction — dropoff at 08:36

Owner requirement: every redesign includes both desktop and mobile views,
shown together and visually checked from the first candidate.

**Both v1 and v2 were rejected.** Owner requires the actual UI one to one,
including native terminal identity icons, and says the chat is still overwhelming.
The active baseline is now `actual-ui.html`, generated by `build-actual-ui.mjs`
from the real application and its modules with synthetic offline data.
No production changes or design approval exist. The actual-app verifier currently
fails at an erroneous SVG viewBox expectation (expects 64; real renderer uses 40).
The new screenshots have not yet received visual review, and this baseline still
needs substantive calmness review. Earlier v2 readiness statements below are
historical, superseded by the rejection. See root `HANDOFF.md` for full continuity.

Status: in_progress. Project task S2.134. **V1 rejected by owner R-38845** for
colors inconsistent with the current app. The old approval question is superseded;
it cannot authorize revision 2. Production approval required under D110.

## Problem and candidate

The supplied screenshot shows the terminal list compressed into a narrow rail,
repeated project labels, competing badges, and an empty conversation pane with
no useful next action. Source screenshot SHA-256:
`4aba4e1d4d0ba1e286ae38c29c48b12fe1e18b9454a284dafe5ef72cc7dabc5c`.

Candidate: **Terminal chat — current design, revision 2**. Reuse the current
TermControl stylesheet's computed colors, Rubik, and right-side navigation.
Give conversations a
344px rail, a two-line identity, readable status, explicit selection, and search.
Use a bounded reading column, persistent composer, and optional work details.
On phones, list and conversation become separate views with a clear back action.

Falsifiable improvement: at 1440px and 390px widths, no primary control or text
requires horizontal scrolling; the selected conversation and destination remain
visible; a long reply scrolls independently of the composer; mixed-direction
messages retain their own reading direction; switching conversations preserves
each draft. Sample content is fictional and cannot send to a live terminal.

## Scope and safety

This standalone interactive preview changes no production UI or runtime.
No dependencies, daemon restarts, authentication, or private chat data.
Controls simulate states and are explicitly labeled as preview-only.

## Owner correction and source fidelity

The original candidate invented sepia panels (#171614 / #1d1b18), a brown
selected row, and a tan send button. The owner rejected it as a failure. Its
independent review incorrectly judged readability without checking design
fidelity; that approval-ready claim is withdrawn. `rejected-v1.html` preserves
the rejected candidate for audit only.

Revision 2 derives `current-design-tokens.css` from all current application
style blocks in cascade order using `sync-current-design.mjs`. It executes no
application scripts and reads no private conversation data. The generated
`current-design-reference.json` records the stylesheet hash and computed roles.
The preview uses the actual #131312 app/sidebar floor, #0f0e0d welcome floor,
#d97757 accent, existing subtle selection, transparent send icon, and existing
composer surface. The source's later composer rule overrides its older
transparent-composer rule; a new regression caught and corrected that distinction.

The verifier now compares preview body, sidebar, selected row, user/assistant
text, composer and send-control colors to the source roles before checking layout.
This is source palette fidelity, not a claim of installed-runtime parity or
owner design acceptance. Revision 2 still needs owner review.

Revision 2 was reopened in the existing Brave session at 08:28:43 on 2 December;
the desktop launcher logged `Opening in existing browser session.` R-38845 is
marked ready with `preview-proof.json` evidence. No existing browser tabs were
inspected. Public checks and screenshot review passed; no owner approval yet.

Coordination update caveat: after this revision the shared plan command refused
the note due to detailed-view drift against database generation 1022, and the
issue command reported TF-250 unknown. Do not force-repair exports or recreate
that ID blindly: reconcile concurrent ownership before the next production step.
This scoped document preserves the correction and verification evidence.

## Verification — 2 December

- `node docs/design/terminal-chat-2026-12-02/verify-preview.mjs`: passed.
- Same command with `--public`: passed against the sandboxed served preview.
- 30 viewport/state combinations (1440, 1024, 768, 390, 320px), no horizontal
  overflow, composer stays onscreen, final message actions reachable by scrolling.
- Draft isolation, offline draft retention, simulated send/stop, search/empty
  results, conversation details dialog, and phone back navigation passed.
- `preview-link.mjs --verify`: public HTTP 200 and byte-for-byte source match.
- V1 independent visual review accepted the revised desktop conversation/error and
  phone conversation/list screenshots for design approval. First review caught an
  unclear transcript/composer boundary; corrected with a divider and edge fade.
  Owner subsequently rejected V1's palette; that review was insufficient.
- Rubik fonts are bundled from the existing dependency with its license.
- TF-250 tracks the original issue. S2.134 remains working. Specific design
  approval was requested through a button question with the preview path.
- Production implementation, installed runtime, and real-chat proof remain open.

## Implementation map after approval

`src/components/AgentsView.tsx` embeds `/embed`; the actual UI is in
`termcontrol/app/index.html`, not the React bots sidebar. The existing desktop
layout fixes the list to 288px and hides tab labels. Extract cohesive terminal
presentation code before editing the oversized HTML. Preserve `chatMemoryKey()`
terminal ID/session binding, navigation guards during sends/attachments/recording
and question answers, and the approved existing phone behavior. Do not merge
conversations by project directory.

After specific design approval: preserve pane-keyed identity and existing send,
attachment, approval, stop, reconnect, selection, and scroll contracts; extract
cohesive terminal presentation modules from oversized files; add focused failing
regressions before wiring the chosen layout. Run applicable lint/typecheck/tests,
private browser visual checks, release checks, and production read-back. A mockup
or passing source tests cannot establish installed-app success.
