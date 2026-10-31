# Design A trial chat — S1.5

**Status: in_progress.** The screen, authenticated server mount, private runtime
and reversible ownership switch are implemented and privately tested. They are
not deployed or connected to a live bot. See [integration procedure and
evidence](../trial-control/README.md). This is not completion of Slice 1.

Registry reference: **termcontrol**, surface **termcontrol-web**. The workflow
checker accepted this checkout before edits. Existing owner, web identity,
service, secret references and terminal boundaries are unchanged. Registry,
issue, shared-plan and existing source edits belong to the parent; this slice
adds only this directory. No operator terminal, paid provider or GitHub push
is involved.
Read-only service provenance lookup was unavailable in this helper
(`Failed to connect to bus: No medium found`); no current loaded-service
identity or live-route readback is asserted.

## Build and verify

### Signed-in trial button (D82, private source only)

The trial page now shows **Start trial on this chat** and **Back to the old
chat**. Before starting it lists the old chat's readiness, including every open
helper's name. The button never closes helpers; the owner makes that separate
choice. Starting and returning are disabled while pending. A refusal keeps its
reason visible. Reload reads the saved phase and never repeats a write; an
interrupted transfer offers return to the old chat. Unknown connection state
keeps chat Stop available. The signed-in gateway and same-site write guard apply
to both the screen and switch. No cookie needs to be copied to an agent.

Only the existing switch performs the transfer and undo. It still checks idle
ownership, closed helpers, unchanged history, new-record identity and exact
restoration. This change neither ships nor presses the live switch. The planner
owns shipping and live acceptance.

```sh
node termcontrol/trial-chat/build.mjs
npx tsc -p termcontrol/trial-chat/tsconfig.json
node --test termcontrol/trial-chat/test/gateway.test.mjs termcontrol/trial-chat/test/browser.test.mjs
node --test termcontrol/core/test/record.test.mjs termcontrol/runner/test/runner.test.mjs termcontrol/trial-chat/test/gateway.test.mjs termcontrol/trial-chat/test/browser.test.mjs
npm run build
npm run verify:typography
npm run verify:map-terminals
git diff --check -- termcontrol/trial-chat
```

The first command builds into the ignored **private** `trial-chat/dist`
directory, not the old gateway's currently served app directory. Building does
not publish the screen. No new dependency was added.

Fresh verification on 31 October 2026: **53 tests passed, zero failures,
zero skips**, using the real private core, its SQLite writer/lock, real runner
and fake Claude/Codex executables only. Eight of these tests belong to this
screen. The separate strict TypeScript check, frontend build, typography and
map source checks passed. The main build retains its existing chunk-size and
mixed-import warnings.

Behavior covered: actual existing signed-in identity and same-site write
guard, fixed conversation scope, disabled ingress, paged core reads, exact
mixed-language text, real picture-byte readback, separate picture/text ticks,
duplicate message identity, Stop and held queue, saved picture/text drafts
across refresh, uncertain sends held without replay, older-page scroll anchor,
new-below behavior, stable unchanged message nodes, stale animation stopping,
internal notices absent/folded, persisted panel visibility and no horizontal
overflow. Stop observes exit of the private runner's own fake process only.
The initial fixture-cleanup ordering error was corrected; final combined
verification includes cleanup and exits normally.

## Components and authority

`ChatScreen`, `Message`, `Receipt`, `WorkingRow`, and `Composer` are shared React
components for both viewport sizes and stamped bot/terminal conversation
entries. `design-a.css` is copied verbatim from approved option A, including
its embedded Rubik font; `screen.css` supplies functional states and bounds.
No layout redesign was substituted.

The browser reads only the core `/view` through the gateway. It never imports
the old bot/chat stores. It merges paged entries by id for display, retaining
unchanged objects and keyed message nodes. Lifecycle labels come from the
latest authority page, not cached older states. Hand-offs and helper details
are folded, and guards/policies/receipts never become reading-flow messages.
Only stamped questions and explicitly `ownerVisible` requests enter the panel;
internal runner wakes are not presented as requests to Noam.

A core-accepted owner message or attachment shows one sent tick. Two ticks
require an explicit matching received event/state. Working, exit, completion
and seeing a picture do not imply read. A picture's receipt is independent of
its text. Unknown receipt stays unknown. No Read label is fabricated.

Activity animation requires an active item in the conversation-wide projection and a
matching fresh report within 30 seconds. A stale report becomes “Not sure”
with elapsed time; Stop remains available. A complete projection proves global
idle independently of paging; older cores without it keep an incomplete page's
summary unknown and Stop available. Confirmed Stop
immediately halts the animation, without waiting for the next poll.

Draft text and image bytes are stored per conversation in IndexedDB. A pending
send id is persisted before submission. An uncertain HTTP response retains
and locks the draft across refresh; no automatic resend occurs. The owner
can explicitly return to editing after inspecting the conversation. Storage
failure is visible and never claims a saved draft.

## Parent integration — implemented, not deployed

The module exports an effect-free handler. `bridge/server.mjs` now mounts the
default-off integration after the existing identity check and before the old
static fallback, using the same signed-in gateway. The underlying adapter is:

```js
import { createTrialChatHandler } from '../trial-chat/gateway.mjs';
// After private provisioning and explicit exclusive-ownership verification:
const trialChat = createTrialChatHandler({ runner, allowMessages: exclusiveOwnershipVerified });
// Inside the existing authenticated request handler:
if (await trialChat(req, res, url)) return;
```

`allowMessages` defaults to false and must remain false while the old bot owns
the conversation. It is checked again immediately before a write. Follow the
runner README's trial-transfer/rollback procedure; this screen grants no live
transfer authority. Use one scoped health-coach runner. Capabilities stay
inside the gateway; the core remains on its private Unix socket.

Once explicitly mounted and packaged, the routes are:

- `GET /app/trial/` — built React screen, authenticated.
- `GET /api/trial-chat/view?limit=60&before=<ordinal>` — shared core page.
- `GET /api/trial-chat/attachments/<id>` — scoped bytes with verified digest.
- `POST /api/trial-chat/message` — retained owner id, exact text and pictures.
- `POST /api/trial-chat/stop` — runner Stop, with observed private child exit.

The adapter records all validated attachments before draining. A repeated
message id returns its existing accepted message only when its text and picture
digests agree; a partial send stays uncertain. Picture bytes are bounded,
validated and copied through the core's attachment path. Local file paths and
capabilities are stripped from the browser view. SVG assets already held by
the record are rendered with a restrictive sandbox CSP; uploads accept raster
pictures only.

## Gates still open

1. **R41 / R42:** Shared conversation-wide open/activity counts now accompany
   paged reads and drive the panel and working row. Private 3,500+ item tests
   cover native and imported histories; buried-question browser coverage passes.
   These synthetic performance checks do not prove real phone performance.
2. **D44 / locked A:** Per-request dismissal with real Undo is missing.
   The core currently makes dismissed state terminal, so a UI-only Undo would
   lie or create a duplicate item. No fake button/action is shipped. The
   request rows consequently differ from A (shorter headers/separator spacing).
   Add core-backed reversible dismissal, then the controls and their tests.
   This is an explicit incomplete requirement, not an approved deviation.
3. **Gateway / R58:** Authenticated mounting, frozen packaging and the exclusive
   reversible switch are implemented and privately tested. Deployment and live
   ownership transfer have not occurred. No working live trial URL is claimed.
4. **Real use:** No real provider, human owner/device, live chat scorecard,
   production readback or one-day parallel trial has been run. Keep S1.5 and
   Slice 1 open until those scoped gates are satisfied by the parent.

The helper preserves unrelated dirty files and does not update shared plans,
issue lifecycle, bot registry, or vault task status. Parent should attach this
evidence to S1.5 and relevant TF-161/TF-137 coverage without resolving them
from private evidence alone.

## Visual evidence

Open [side-by-side comparison](evidence/compare.html). Originals remain intact.
Headless Chromium captured **1400×940** and **390×844**; a separate visual child
reviewed both against the approved PNGs. Layout, palette, font, owner inset,
header/composer/working-row geometry, image preview and independent ticks
match; dismissal controls remain the named incomplete visual requirement.
Identity, timestamps, one available chat, Waiting and absence of unproved Read
are genuine data differences, not simulated statuses.

- Desktop capture SHA-256:
  `3b15f58f4144ee1cca37686bd1a8ef02ed24d0aab493e561f7b8725028d5a8c8`
- Phone capture SHA-256:
  `285c2ca31abec88655e87174b871b92ae76facce84950fdd1bd9a1201d8a1653`
- Original desktop SHA-256:
  `7df9b131f11c2c2f5ee14597cdeba8a9da9c734c3853d809df592a37b059e21c`
- Original phone SHA-256:
  `de914e31794917b761e389844a9c62cb6aab32763b50f1e7a402fd2dc7576dcd`
