# TermFleet completion evidence: investigation and proposed contract

Status: **in_progress — design reviewed against source; not implemented or admitted for release**.

Owner requests: R-23864, R-23868, R-23870, R-23871. Scope: adapt the useful planning and proof concepts to TermFleet. Other projects were inspected read-only. No plan item was completed, production code changed, service restarted, retained delivery replayed, or owner acceptance inferred during this investigation.

## Decision

Use TermFleet's existing canonical project plan store and supported editing path. Add an enforced completion contract at that boundary, reuse existing behavior-specific verifiers, and keep generated Markdown as a view. Do not copy Rough Cut's current completion gate, Freelance Desk's free-text completion semantics, or introduce another task authority.

This is a sound direction, but a claim that the current combined tools already enforce delivery is false. SQLite provides transactions, not proof. Existing issue evidence, release admission, completion-event receipts, project plan status, and owner requests each answer different questions; none substitutes for another.

## Source findings

Inspected TermFleet HEAD: `94178b02`. Baseline tracked working tree was clean; unrelated untracked work was preserved.

| System | Useful mechanism | Actual completion limit |
|---|---|---|
| TermFleet | One task store, explicit import/edit/status commands, drift detection, generated detailed and overview views | `scripts/plan-door.mjs:36` and `termcontrol/bridge/task-door.mjs:36–40` set the done flag without evidence. Import adopts checked claims (`:12–25`). Editing scope preserves done (`:67–72`). |
| Freelance Desk | Durable state/audit transaction, named checks, `built` projected as Review, generated plan view | `src/desk_core/dev_plan.py:52–59` accepts arbitrary reasons; CLI `scripts/dev_plan.py:32–38` bypasses the verifier. New checked imports become done. Runner-only policy is not a universal mutation guard. |
| Rough Cut | Visual proof checks source, package, screenshot, freshness and structured review; readiness is distinguished from acceptance | `scripts/ui-visual-proof-lib.mjs:310–312` succeeds when there are no dirty UI files. `scripts/completion-boundary-gate.mjs:31–36` accepts unbound owner-confirmation fields. The gate is not a plan mutation authority. |
| ImagineBox | TASK-002 explicitly plans acceptance criteria, evidence identity, recovery and guarded storage | The new Markdown plan and comparison are untracked; no tracker or completion enforcement exists. This is planned work, not an implemented model. |

Comparison checkouts:

- Freelance Desk: `/media/endlessblink/data/my-projects/ai-development/bots+automation/freelance-desk`, `fc016a0ec12e7d7905974cf3cacf9916a080dcbb`.
- Rough Cut: `/media/endlessblink/data/my-projects/ai-development/content-creation/rough-cut-mvp`, `06b8043888c2ceb44611cd2f06fc03a4007ead04`.
- ImagineBox: `/media/endlessblink/data/my-projects/ai-development/app-plugins/blender/imaginebox`, `41553c31a4ff6a97de628814fac1c505f47b9ec7`.

Freelance Desk's `plan_verify.py:44–64` closes `closes:auto` items after checks and leaves other passing items in their previous state with a trial note. However, done items are skipped and changes do not invalidate their evidence. Its tests explicitly admit done with unauthenticated strings (`tests/core/test_dev_plan.py:39–43,54–57`). Reuse the distinction and audit transaction, not that acceptance authority. No Desk tests or live actions were run; its existing owner/freeze boundary was preserved.

Rough Cut's source/package/screenshot checks (`ui-visual-proof-lib.mjs:326–348`) are useful proof components. They cover a selected UI scope, not every behavior. Its completion confirmation does not bind task, source, package, proof digest or authenticated owner action. A newer valid visual bundle can coexist with an old confirmation. Its hook is opt-in and invokes only the visual verifier (`ui-visual-proof-hook.mjs:8–13`).

## Baseline diagnosis, not approval evidence

An in-memory SQLite fixture invoked TermFleet's actual task-door functions. It demonstrated:

1. A synchronized open task becomes done with no evidence input.
2. Changing that task's delivery scope leaves it done.
3. Importing a new checked task establishes done without proof.

Command: `node /tmp/tf-completion-plan-diagnosis.mjs` (2026-11-04, exit 0; all three diagnostic assertions observed). This exercised current behavior only. It neither validates a replacement nor touches the real task database. Existing `termcontrol/test/task-door.test.mjs:22–25` also expects proof-free completion.

## TermFleet-specific replacement

### One authority, several independent facts

Keep the existing project task identity and store. Shared agent-ops tasks, personal appointments, owner requests, issue records and helper completions remain separate authorities with explicit references. A finished helper is evidence that a helper stopped, not that its parent task delivered the requested result.

Represent implementation, automated verification, installed observation and owner acceptance separately. Display a concise derived state such as Working, Verifying, Ready or Done. Do not turn every successful test into Done or every task into a manual owner test.

Each task declares the acceptance policy applicable to its behavior. A documentation task does not need an installed desktop trial. A terminal reliability fix needs the affected installed path and real-use evidence required by this repository. A subjective owner decision requires an owner receipt; automatically observable behavior should be proven by an appropriate verifier without asking Noam to test the 54 Review items.

### Completion boundary

Candidate: replace direct done assignment with a guarded, atomic completion request in `termcontrol/bridge/task-door.mjs`; make `scripts/plan-door.mjs` a client of that same rule.

Required contract before implementation:

- Stable unique task ID, acceptance-policy revision/digest and task-scope revision. Wording/progress notes must be distinguishable from acceptance changes; ambiguous edits invalidate current applicability conservatively.
- Candidate identity for the work being assessed: exact relevant source/change identity, verifier version, artifact identity and loaded runtime identity where applicable. Binding must survive commits; Git dirtiness alone cannot decide whether proof is required. Unrelated changes must not gratuitously invalidate every task.
- Evidence produced or independently checked by registered behavior-specific verifiers. Store immutable receipts with producer, task/policy/candidate bindings, result, observation time and content digests. An arbitrary path, green command exit, prose claim or self-authored JSON is insufficient.
- Owner acceptance, when required, comes from a verified owner action and references the exact candidate and proof bundle. It cannot be inferred from a request, an old approval, a helper reply or the agent writing `confirmedBy: user`. Keep approval to activate a release separate from acceptance of its behavior.
- In one transaction, compare the expected task revision, validate applicable receipts and record the transition with its evidence references. Reject concurrent stale requests; make retries idempotent. Record invalidation/reopening as history rather than deleting old proof.
- Imports, edits, low-level writes and rendering must preserve the same semantics. Importing `[x]` records a historical completion claim, not newly verified delivery. Reject duplicate identities and multiline task injection. Explicit forced import must not bypass evidence policy.
- SQLite commits first; generated files are recoverable projections with generation/revision markers. An export failure must be detectable and repairable without falsely reporting that the whole operation failed or silently forcing an import. Readers must expose stale projections.

The falsifiable prediction is that all supported completion paths reject missing, stale, wrong-task, wrong-policy, wrong-artifact and fabricated proof while allowing the matching registered evidence, preserving drift checks and unrelated work. A source or acceptance change makes old receipts historical; it cannot leave the task currently verified by accident.

### Reuse existing protections

`scripts/lib/proven-items.mjs` already demonstrates a stronger local pattern: exact item selection, a behavior-specific verifier and a short-lived process-owned admission rather than trusting deserialized receipts. It supports a narrowly defined carried-item behavior, not generic project completion. Extend shared primitives only where their contracts match; do not pretend unsupported items have a verifier.

`scripts/lib/fix-proof.mjs` binds regression evidence to source and tests while explicitly keeping delivered behavior separate. Preserve that distinction and existing release admission, runtime checks and real-use scorecard obligations. Do not remove or narrow those guards to make a new task gate easier to pass.

TF-168 concerns reliability claims/repair evidence; TF-170 concerns carried Review archival. This newly demonstrated project-plan transition gap needs explicit coverage linked to those issues, not a false claim that their existing guards close it. S2.32 covers the single plan editing path; S2.36 covers claims in final messages; S2.37 covers proving Review behaviors. None currently implements this task-completion contract.

## Implementation sequence and rejection checks

### Concrete decisions for the first implementation

The first implementation is a completion authority for TermFleet's project plan, not a cross-project tracker framework. Its initial scope is the existing task-door/store/generator/CLI and their tests; adapters may reference existing verification code without granting it new authority over other task systems.

1. **Policy cannot be a bypass flag.** Store an immutable policy revision describing the behavior, required evidence classes, fixed registered verifier IDs and whether owner acceptance is required. Ordinary note edits/imports cannot lower requirements or select an arbitrary command as a verifier. Unconfigured tasks cannot acquire verified Done. Policy changes append a revision and invalidate the old applicability; weakening a required existing protection needs its own preservation evidence and review.
2. **Two revisions.** Keep a task row revision for concurrency and a separate acceptance/scope revision for evidence applicability. A progress note may advance the former without changing the latter. Scope/policy edits explicitly change the latter; ambiguous edits conservatively invalidate applicability. Do not infer this distinction from prose.
3. **Candidate is not just HEAD.** Bind evidence to repository identity, exact assessed change and relevant source/dependency content (including verifier, tests, configuration and generated inputs). A registered recipe owns dependency scope; callers cannot omit files. A full source tree digest is a conservative fallback, with its broader invalidation exposed. Committing unchanged bytes must not erase proof obligations. Dirty source must either be bound exactly or refused by that recipe, never silently ignored.
4. **Historical achievement versus current applicability.** Retain the candidate that was actually delivered, its receipts and its completion history. A later source change does not rewrite that history or imply regression; it makes reuse against a different candidate unverified until re-established. If currently loaded artifacts differ from the claimed delivered candidate, the current-state view must say so. Do not repeatedly reopen every historical task merely because unrelated work advanced HEAD.
5. **Trusted production of evidence.** The supported completion request runs fixed registered adapters against the current task/candidate and rechecks their observations. Only a short-lived, one-use, process-owned admission may authorize the store transition; deserializing a receipt or supplying `passed:true` cannot create it. Persisted receipts are audit records, not bearer permissions. Production entry points must not expose test dependency injection or arbitrary producer loading. Missing/unsupported adapters produce named gaps, not automatic waivers.
6. **Owner action is an independent fact.** Reuse existing owner-message verification for provenance only; `requirements.mjs` chronology checks do not bind a candidate. For owner-required tasks, present a candidate/proof-bound acceptance request and require the authenticated response to that exact request. Bind the request identity, task/policy revision, candidate and proof bundle; reject generic old approvals, reply replay and later candidate substitution. An ambiguous free-text response does not grant acceptance. Do not add a new signing key or read authentication material during implementation. If no supported exact owner-action adapter exists, keep Ready and name that gap rather than synthesizing consent.
7. **Idempotent transaction.** Under the existing store's transaction discipline, compare the expected task row and scope revisions, consume a matching fresh admission, append evidence references and transition history, and update current derived state atomically. An operation ID makes a retry return the same persisted result; a conflicting retry is rejected. After crash, rerun observation to obtain a new admission if no transaction was committed; a stored JSON receipt cannot resume an uncommitted capability.
8. **Lossless conservative migration.** Back up and verify a disposable copy before live migration. Preserve every raw line, identity, historical checkbox, carried entry and prior evidence. Imported checked lines become historical claims, not verified new transitions. Do not auto-complete, archive, delete, or replay anything as migration cleanup. Reject duplicate canonical IDs and multiline task injection. Legacy status and current verified status must have different fields and visible meanings; a compatibility `done` flag cannot remain an authoritative display bypass.
9. **Every projection and writer.** Inventory direct store APIs, CLI status/import/edit/add, generators and carried projections. `plan-generate.mjs:38–42` currently maps both raw `done` and carried `class === DONE` to Done and aliases duplicate display IDs. These cannot grant verified completion through display alone. Keep carried verification under its existing independent authority, explicitly show historical/unverified assertions, and reject ambiguous canonical identities. A missing optional carried source may be handled only as declared absence; malformed or unexpectedly missing canonical input must fail visibly, preserve the last good projection and never silently drop work (`plan-door.mjs:28` currently catches everything as `[]`).
10. **Exports do not share a filesystem transaction.** Commit authoritative state with a generation ID and an export-pending record, write temporary projections and atomically replace each view, then mark that generation exported. A crash between files leaves an observable generation mismatch and a deterministic repair from the committed store. A retry must not apply the task mutation twice. Stale readers show the mismatch rather than claiming a synchronized board. Do not force-import stale files to clear it.
11. **Threat boundary.** Enforce this contract on supported application/CLI paths, reject agent-authored-only evidence, and detect altered projections/evidence. This is not an operating-system security boundary against a process that can rewrite the canonical database, trusted program, or owner-signing material as the same user. Do not add permission/trust hooks or claim tamper-proof authority. Any stronger isolation is a separate design and authorization decision.

These decisions preserve rather than replace the existing drift checks, source-bound regression evidence, carried-item verifiers, release admission, retained-operation safety, and real-use scorecard requirements. No unsupported behavior is closed merely to make migration or a dashboard green.

1. Specify the minimal task policy, candidate identity, receipt producer and owner-action integration using existing utilities. Review how legacy checked items remain labelled historical/unverified without erasing their recorded state or pretending they are newly proven.
2. Add meaningful failing regressions at the lowest mutation boundary and CLI/import paths: no proof, forged JSON, wrong task/policy/revision, stale runtime, old owner acceptance, scope edit, committed changes, duplicate ID, concurrent revision conflict and export recovery. Preserve existing lossless import/render and drift protection.
3. Implement the bounded store transition and derived projection. Add adapters for supported verifier families incrementally; unsupported behavior stays visibly unverified. Do not claim one generic green test proves all Review items.
4. Run source/static checks and focused regressions, then relevant private actual-app checks for projections and restart recovery. Independently review evidence and rejection paths before release admission.
5. Admit the exact clean release and obtain source-specific activation authority if needed. Verify the loaded installed path, affected real surface and real-use outcomes. Keep task completion and owner acceptance distinct in the read-back.

No production implementation, HIGH implementation verdict, release admission or live proof is claimed by this design. The current conclusion is narrower: the combined direction is appropriate for TermFleet only with these enforcement and freshness corrections. Copying either reference system unchanged would preserve the reported failure.
