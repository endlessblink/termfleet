# Dropoff — 2026-11-04 16:45 Israel time

You are continuing work in TermFleet on branch `main` in
`/media/endlessblink/data/my-projects/ai-development/devops/termfleet`.
Status: **in_progress**. This is a WIP backup, not release admission or completion.

## Current task & next step

Make reliability structural across the whole system, then finish the daily-driver
reliability handoff. Next: independently review the just-saved collector cancellation
and route-cleanup changes before running the complete canonical verification recipe.

Start by: `git show --stat --oneline HEAD` in this checkout, then read this handoff
and the collector diff from `7938e57aa14209f8841bacaea52bd220d6055ef9` to HEAD.
Do not resume broad implementation or deploy before understanding the pending gates.

## First command

`git show --stat --oneline HEAD`

## Original requests, corrections, and authority

Noam: **“everything must be structural - No patches ever”**. His original attached
implementation prompt is at
`/home/endlessblink/.codex/attachments/15635797-ce2f-4e37-8df6-986772a9f9dd/Pasted text.txt`.
Read it fully; it was read in this session. It requires executable global reliability
gates across providers, helpers, resumed sessions and bots; causal exact-revision
proof plus actual delivered E2E proof; proportional ordinary replies and Stop;
safe integration; full literal/rejected text; no deleted-chat resurrection;
and exact Stop/cancellation ownership. No spending/public posts/external messages,
bot-data deletion or Desk resume was authorized.

Noam then: **“after that, cover this too -
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/docs/handoffs/2026-11-04-reliability-agent-prompt.md”**.
Read that complete file. His embedded original words include “have wayyyy too many
tasks in review + how reliable is termfleet? can I go back to using it as a daily
driver? do a deep review e2e”; “I cant test the 54... its just wasteful”; “we need
to find another way to test them”; “and then archive them and bring them back if
things fail”; “whatever can be merged - merge. whatever is already done - remove.
whatever is actually relevant - keep”; “pick tasks you can implement without me
testing.” / “ok so finish all you can”; “just a cocnise report!”; and “you keep
patching, do a systemic fix end to end.”

Later **“try now”** meant retry the tool connection after host process exhaustion.
That succeeded and R-23635 was marked done with evidence. Finally he explicitly
invoked `$dropoff`: **“give me the dropoff so I can continue in a new instance”**.
This authorizes this handover, not release activation or a completion claim.
R-23616 and R-23619 remain open/partial. R-23642 is this dropoff. Empty open-page
events are UI snapshots, not additional implementation tasks. Do not touch R-23617,
which belongs to another chat.

Definition of done: executable global protection, exact clean-source admission,
actual installed/runtime delivery evidence, each of the 54 Review items proved and
archived/reopened or left with a specific gap, and a clean full real-chat day.
Synthetic tests alone do not make this done. Never ask Noam to run the checks.

## Files touched / in flight

Before this dropoff, HEAD was
`7938e57aa14209f8841bacaea52bd220d6055ef9` —
“Build private move assets from tracked disposable source”. All earlier implementation
was committed locally; nothing pushed. The dropoff adds a WIP commit above it.

Four owned files were dirty and are saved with this handoff:
- `scripts/lib/deployed-reply-evidence.mjs`: immediate refusal, exact-page context
  route interception, active-click cancellation settlement, cleanup, and bound
  route/unroute methods on the existing private broker facade.
- `tests/deployed-reply-evidence.test.mjs`: independent LF/CRLF rejection cases with
  original 45-second deadlines and all existing positive/negative assertions.
- `docs/issue-registry.json`: TF-172 fresh source evidence; still verifying.
- `docs/reliability-structural-review-2026-11-04.md`: honest failed-admission and
  diagnostic history. Its appended final dropoff section records the new focused run.

Complete committed file inventory for this work is saved in
`docs/handoffs/2026-11-04-reliability-dropoff-files.txt` (from c0e3a85f parent to the
pre-dropoff HEAD); add the four WIP files, this handoff and the inventory itself.
Read the existing audit and review documents for detailed earlier per-file evidence.
Do not assume everything since the old live release was authored in this chat.

Untracked unrelated noise at save time: `.backups/`, `.pause-ship.sh`,
`.ship-when-calm.sh`, `.watchpost/`, `.worktrees/`, `docs/design/built/`,
`docs/design/chat-mockups-v2/finished-blocked-rows.standalone.html`,
`docs/design/chat-mockups/`, `docs/design/termcontrol-chat-rebuild-2026-10-31/`,
`docs/proofs/`, `live.json`. Preserve all. NEVER stage `docs/regression-matrix.md`.
Never stash pop, reset, delete branches or push to GitHub. The explicit no-push
instruction in the source handoff overrides the dropoff skill's generic push step.

## What is already implemented and evidence

Main saved implementation commits, newest last:
`c0e3a85f` original gates/reply identity;
`d39e7d2c` owned disposition/scope;
`c7fa8b9f` historical fixtures;
`5c13d9d23f0f29256ff5a83fd874034ae0b7c510` recovery/release admission;
`29a131295fb6a9878a39499b1e302348de32700f` physical private-home/process isolation;
`a95e88e0` complete failure-diagnostic draining;
`7938e57aa14209f8841bacaea52bd220d6055ef9` disposable tracked-source browser build.
Verify abbreviated SHAs locally before using them; git is the authority.

- Reliability completion indexes original request/session/repo, checks causal
  old-fail/new-pass evidence, exact base/head/test/source bytes and delivered proof.
  Setup errors, skips and invented success cannot satisfy it. Corrupt evidence
  fails closed. Ordinary progress and Stop remain independent. Owner-only scope
  retirement and changed-chain reopening are implemented. Root-cause updates must
  preserve the original request binding.
- Full rejected originals retain reason/stage/generation/owner/turn/digest without
  retry loops. Literal fenced/control text, unclosed fences, length boundaries,
  LF/CRLF and visible/copy bytes are covered. CR is rendered as `&#13;` where needed.
- Exact CLI closure copies exist for Claude/Codex/OpenCode. Claude/Codex hooks are
  NOT connected; OpenCode source bytes matched, loaded-runtime behavior unverified.
- Delivered-reply evidence binds immutable request/reply/archive/runtime/assets/
  MainPID, six desktop/phone initial/reload/CDP views and actual copy. Producer
  supports existing **bot-source** intake only; it cannot prove this desktop chat's
  requests. Never forge intake or claim bot proof is equivalent to desktop proof.
- Safe integration uses fresh main, private candidate and exact CAS; no destructive
  branch reset/delete; runtimeVerified remains false until runtime proof. Owned
  helper closure requires explicit owner/reason/next disposition. Foreign/main
  untouched. Focused integration checks were 9/9 and CLI 20/20.
- Deleted bots use generation admission without implicit mkdir/resurrection.
  Restore gets a fresh generation. Stop checks exact owner/generation/enrollment/
  provider/session/exclusive current request twice, sends Escape only, no Enter or
  kill. Unknown/shared ownership is skipped; requested is not confirmed. Cancel
  does not auto-wake.
- TF-169 finished-row projection binds exact completion, owner, generation and
  enrollment, survives aggregate busy state, deduplicates and retries append before
  ending follow. Label means turn ended/result unverified. 11 unit checks plus six
  private UI views passed. Next natural real finish remains unobserved.
- TF-143 startup settles delivery before starting Bots. Send identity binds
  occurrence/pane/generation, payload digest is checked separately. Exactly one
  canonical operator row; corrupt/held/legacy/deleted/unknown cases never replay.
  26 focused checks. Do NOT replay or move terminal-0cf327ef's pending delivery.
- TF-170 archive admission binds item bytes, fixed recipe, own tests, scenario and
  installed observer with one-use short-lived receipts. Only TF-138 has an exact
  recipe; the other 53 Review items have explicit gaps. None archived by this work.
  Observer is exact live CLI closure/daemon/process/sidecar evidence, no raw private
  transcript/env/auth reads. 17 observer checks passed. Unknown is not clean.
- TF-171 existing minute watcher alerts only on two sweeps of genuinely LOST
  dispatch (>2 minutes) with fresh helper identity (<90 seconds); pause/drain/
  questions/retry/switch/Stop/cancel/stale/unknown never become false alarms.
  22 private process checks passed.
- TF-172 fixed typed ship-safety rows bind scope/fault/authority/rollback/detector/
  sunset/tests. Synthetic rollback uses a fake control service, never host services.
- TF-173 queue consumption requires successful write and same generation; four
  RED/GREEN races. TF-174 legacy generation uses one CAS and deep equality; four
  tests. TF-175 restore receipts allow only the expected fresh-generation change;
  trial source hashes include control code.
- Historical maintenance/drain, restart caller, fake-provider context/RTL,
  project-picker real JS graph, progress generation and idle cleanup fixtures were
  repaired as real regressions, not assertions removed. 12 historical checks passed
  (archive `998a647b4ebf0e8e`). Original full-suite load failures are not all proved.

Private isolation was necessary: earlier synthetic scenarios copied real state and
inherited process environments; caller home resolution used actual OS home despite
HOME, so environment-only isolation was unsafe. Production home resolution stayed
unchanged. `scripts/lib/private-process-boundary.mjs` uses installed `/usr/bin/bwrap`
with canonical owned roots, neutral env, physical private OS home, private tmp/run/
PID/proc/dev/network and read-only host root. No policy-disable flags, no host
systemd/socket authority, no copied real bot/provider data. Missing bwrap fails
closed. Installed Node/browser dependencies are read-only. This is bounded home/
control isolation, not a claim that every readable host file is confidential.
Boundary checks passed 6/6 plus independent 3/3 and actual caller isolation 2/2.

Synthetic move IDs are invented identities, not real bots: `92e6640f5c55` and
`6986898abbcb`. All move/scenario/release checks must run inside that boundary.
`/tmp/tf-run-private-units.mjs` is UNSANDBOXED: DO NOT USE IT.

`private-chat-source.mjs` copies only ordinary tracked release source files into
a new disposable tree, validates ancestors/no symlinks before copying, links
installed dependencies and builds assets in their normal location. No production
route override/loader hook. Poisoned ignored assets/records are excluded.
Focused assets + two moves + caller-authority checks passed 5/5 (`815fc8b56ed8554f`).

## Current collector diagnosis — read before changing anything

The last exact clean canonical run on 7938 passed causal proof
`cc813b5521551866`, but private release admission FAILED: 520/521, one cancelled
45-second browser test, no skips, no success receipt (`333a0c54d48f6f5d`). It also
timed out alone (`9c52356c2d4c5ff1`), so reducing concurrency was rejected and reverted.
Earlier clean 29a run had 514/517 with three missing-assets failures; those are
fixed by tracked-source building. Failure diagnostics used to truncate at 65536;
a95 awaits stdout/stderr callbacks (large-output checks 4/4 `6b7618d1ee1134b9`).

Two separate issues in the collector tests were exposed:
1. Forbidden requests were aborted but final observation refusal waited through six
   views. RED `e419a904b5acb365` showed five extra navigations. Immediate refusal
   stops at the first denied action.
2. A giant single test spent 16.4s in setup, 9.4s in positives, then 2.3–2.8s per
   negative before timing out at its seventh (`cbee5424f866d8fa`). Split independent
   behaviors into independent fixtures, keeping each original 45s deadline and
   every LF/CRLF/positive/broker/unread/zero-write assertion. No skips or retries.

The first immediate-close version revealed a real safety race: closing a page
removed page-scoped routing before a sibling keepalive POST from the same click,
and the synthetic service saw POST `/api/usage` (`f30f10611681ea44`). Context routing
alone also leaked (`2a586d93571c1590`). Current WIP fixes this structurally with an
exact-owned-page context guard plus settlement of the active click before cleanup;
the click wrapper throws the recorded refusal before any next action. Cleanup
settles owned routes and removes only its own handler. Other pages fall back to
their existing routing. Existing private broker facade exposes bound route/unroute.
No sleeps, network-idle waits, deadline increase, policy relaxation or unrouteAll.
Single case GREEN `62b4212a55b8fd33`, then full focused **26/26, zero fail/cancel/skip,
53.146 seconds, archive `3779ddad0166bc93`**. All 18 LF/CRLF denials have zero
service writes, one navigation, no final scope read and closed collector page;
three positive cases include broker/CDP. This is focused WIP proof, not final
review, clean canonical admission or production proof.

Native worker repair_evidence finished and stopped editing/testing for dropoff.
Other native workers are idle. New instance must not assume old agent tools/job IDs
are accessible. Final cleanup independent review remains pending.

## Key decisions & gotchas

- Read AGENTS.md, `/home/endlessblink/.codex/CONTINUATION_CONTRACT.md`,
  `/home/endlessblink/.codex/LEAN-CTX.md`, and relevant durable vault decisions.
  Skills router was run; regression planner/verifier were applied earlier. Before
  more production edits, inspect issue TF-172, register concrete cause and confidence.
- Use lean-ctx tools for files/search/shell, explicit cwd. `ctx_compose` was not
  available earlier. `ctx_shell` background lifetime must be 600000, not 1000.
  Child-job IDs are not visible from parent's tool session; use archived results.
  To expand archive line ranges use `ctx_expand` start_line/end_line, not offset.
- No inline node -e/python -c; write owned scratch scripts. No raw auth/env/token
  files or private transcripts. No visible browser, screen takeover, tauri dev or
  DISPLAY=:0. Headless isolated checks only. Parent must not view_image in ongoing
  sessions; disposable visual child returns text if visual inspection is needed.
- Actual process stops and record moves require button approval under source
  handoff line 19. Chat-bridge activation restarts it for ~2 seconds; keeper stop
  kills terminals and needs separate approval. Do not do either during dropoff.
- Keep exactly one plain present-continuous task and emit Goal:/Task: lines.
  No update_plan tool was exposed. Local plan goes through plan-door/termfleet-plan;
  shared board authority is agent-ops, never duplicate shared status elsewhere.
- `termfleet-say` failed because this desktop session has no unique live terminal;
  do not guess a pane. User sees desktop commentary. Preserve no unique identity.
- Tool host briefly failed EAGAIN/process exhaustion; “try now” recovered it. No
  host processes were stopped. Do not retry costly full suites blindly.
- Commits use Lore trailers Constraint, Rejected, Tested. WIP is not an admission
  claim. No new tests were launched for dropoff; worker merely finished its existing run.

## Env / run state and unresolved authority

Last read-only release status: live CLI/release is
`/home/endlessblink/.cache/termfleet/releases/unify-0d3cf76627`.
New work is NOT activated. Earlier bridge MainPID was 1043335, started Nov 4
01:57:34 Israel, cwd `/home/endlessblink`; this PID is stale until rechecked.
For user service inspection use XDG_RUNTIME_DIR=/run/user/1000 and
DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus, never print service env/auth.
Watcher timer was active with last exit 0 and may load checkout scripts; fresh
protected heartbeat visibility was unavailable. Keeper doctor still warned old
Oct-23 running code vs Oct-29 installed; do not stop it.
TermFleet at dropoff: appRunning=true, listening=true, insidePane=false.
No owned focused run remains active; worker full run completed exit 0.
Automatic successor launch was attempted once and refused: this desktop session
has no identifiable TermFleet card. No successor was started. Do not retry with
--separate or guess a pane; Noam can open a new Codex instance and use this handoff.

Canonical desktop session file:
`/home/endlessblink/.codex/sessions/2026/11/04/rollout-2026-11-04T08-59-38-01a1a55b-2d73-7b40-8946-a6a1b45cc9f4.jsonl`.
Original message IDs 1948abb549a6 / 431d58db6deb. No provider/pane env here.
After “try now”, registering a new cause with `--req R-23619` unexpectedly reported
“Repair completion scope unverified: no canonical request intake is bound to this
session and repository”, although earlier explicit registration worked. Root cause
E-12 was recorded, but do not claim valid new scope. Investigate
`scripts/termfleet-plan.mjs` cause handling lines 26–41 and
`scripts/lib/reliability-intake.mjs`: explicit request should preserve original
canonical binding through steering/compaction. Never forge scope, transcript,
session or provider identity. Existing original request must remain the authority.

Previous equal-window real-chat baseline (not fresh ship proof):
`python3 scripts/real-use-scorecard.py --since 2026-11-03T10:55 --until 2026-11-04T10:55`:
79 answers, 28 owner messages, 3 silent, 12 stuck, 0 slow/undelivered/errors;
15 total failure counts. In-control: 3 stuck/2 silent; Blich: 1 silent; Desk:
9 stuck. DO NOT resume Desk. Phone taps were observed later, so old handoff's
empty-log statement is stale. Full clean real day remains unproved.
Finished-row real follow target: bot cb1a5cf9f0ab, pane terminal-6d8834be;
observe its next natural finish, never synthesize a real user completion.

Clean diagnostic worktree:
`/media/endlessblink/data/my-projects/ai-development/devops/termfleet/.worktrees/reliability-review-7938e57aa142`.
It is OLD, not the WIP commit. A 29a diagnostic worktree also exists.
Scratch scripts owned by this session:
- `/tmp/tf-prepare-clean-review.mjs <full SHA>` creates fresh detached clean review
  tree, refuses existing path, links installed dependencies by entry.
- `/tmp/tf-deployed-reply-focused-540-repair.mjs` focused physical-boundary runner.
- `/tmp/tf-run-bounded-families.mjs <test paths...>` physical-boundary focused runner.
- `/tmp/tf-check-reliability-js.mjs` scoped syntax checks.
- Other /tmp runners may be stale/hardcoded; inspect before reusing.
7938 causal proof dir `/tmp/tf-reliability-7938e57a/fix-proofs`, scratch trees
`/tmp/tf-reliability-7938e57a/fix-trees`, private admission dir
`/tmp/tf-reliability-7938e57a/private-checks` has NO valid success receipt.
Old release review `/tmp/tf-reliability-review-releases/unify-d39e7d2c6f` is stale.

## Exact continuation steps

1. Review saved collector diff independently, especially ownership, active-click
   settlement, route cleanup, broker fallback and keepalive denial. Do not rerun
   already-passed focused tests merely to rediscover the result.
2. Investigate canonical original-request binding failure above, using bounded
   metadata only. Register genuine cause/test and regression first if a fix is
   needed; do not bypass the completion gate. Update TF-172 and review evidence
   honestly. Issues remain verifying, not resolved.
3. After review/any necessary correction, run relevant syntax, issue validation and
   required focused checks. Create a normal owned commit; no unrelated staging.
   Fresh HEAD includes handoff/WIP so all source-bound proofs must bind that exact
   eventual reviewed revision, not 7938 or an earlier successful fixture run.
4. Create fresh clean worktree with `/tmp/tf-prepare-clean-review.mjs <full SHA>`.
   Run the exact causal proof recipe against old live 0d3cf76627 and that HEAD using
   fresh TF_FIX_PROOF_DIR/TF_PRIVATE_TMP dirs. Then exact `node scripts/private-check.mjs`
   with fresh TF_PRIVATE_CHECK_DIR and owned /tmp root in that clean worktree,
   background timeout 600000. Canonical recipe likely now has 539 cases after
   splitting; inspect actual output, never infer expected totals as proof. Both
   synthetic moves and every strict unit family must pass, no skips.
5. Build concrete immutable dry ship BEFORE asking activation approval. In exact
   clean tree use owned TF_RELEASES_DIR under /tmp, verified proof dirs and
   TERMFLEET_FIX_REVIEW=off, then `node scripts/tf-release.mjs ship` WITHOUT --yes.
   This must validate D97/D101, archive exact tracked release source, build chat,
   write immutable metadata and pass private smoke, then print Would switch.
   Do not activate a temporary review release or spend money on advisory AI.
6. Only after reviewable build, ask button approval for the actual ~2-second bridge
   restart, explain the source handoff process-stop rule and link the concrete
   review artifact. Real install uses durable default release root, correct
   XDG/DBUS env and --yes. Keeper stop is separate and not needed for bridge fix.
7. Read back installed full SHA/MainPID/assets and real authenticated phone/desktop
   behavior headlessly. No auth-file reads. Current evidence producer cannot prove
   desktop-source requests; preserve that gap. Hook installation needs allowed
   outside-root writes/default backups, no force, no overriding hooks=false or
   auto-trusting Codex. Source matches are not proof hooks are loaded.
8. Observe next natural helper finish and real deliveries, refresh pre/post equal
   scorecard windows, then full clean real day. Keep 53 Review gaps explicit;
   archive only exact accepted recipes. Do not replay pending delivery, resume
   Desk, move records, stop keeper or pretend unobserved live behavior worked.
9. Bot registry reference `termcontrol` was checked earlier. Runtime evidence update
   outside writable roots needs proper authority; never read secrets. Update durable
   project notes only via their approved tool/permission boundary. No memory edits.

Main task remains **in_progress**; only this requested dropoff can be marked done.
No successor should tell Noam the reliability work is complete or ask him to test.
