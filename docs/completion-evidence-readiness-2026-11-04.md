# Completion-authority execution plan: Sure assessment

**HIGH / PASS — confidence in execution-plan readiness only.** Implementation remains **in_progress** under S2.38 / TF-177. No production fix, release admission, activation, owner acceptance or live success is established by this assessment.

Scope update: the execution goal was subsequently expanded for R-23893/R-23897 to cover architectural terminal assignment/result continuity. This assessment and its frozen goal hash refer to the version at commit `feb3f8de`; they do not grant HIGH to the added scope. See `docs/terminal-result-continuity-design-2026-11-04.md` and revalidate the concrete expanded implementation candidate before code changes.

## Five-point assessment

1. **Root cause:** `termcontrol/bridge/task-door.mjs:36–40` changes completion without checking delivery evidence; import, scope edit and generated/carried projections provide additional unsupported completion paths. Synchronization and persistence are separate from proof of fulfillment.
2. **Confidence: HIGH for the bounded execution plan.** The actual mutation/projection/proof code was inspected; an isolated baseline demonstrated three unsafe paths. An independent native agent reviewed the revised contract against source, recomputed the frozen snapshot and all nine artifact hashes, and found no unresolved design blocker across six explicit criteria. This is not HIGH implementation or runtime proof.
3. **Research resolved:** freeze policy authority, task versus acceptance revisions, candidate dependency identity, process-owned evidence admission, candidate-bound owner acceptance, legacy claim semantics, all supported projections, migration, transaction/idempotency and failed-export recovery. Exact schema/API and adapter implementations must still be validated during execution. Unsupported adapters remain named gaps, not waivers.
4. **Proposed fix:** extend the existing task-store boundary, its CLI/import/edit clients and generated views; add immutable task contracts/evidence/history and a guarded transition using fixed verifier adapters. Keep owner acceptance independent and conditional on task policy. Preserve the existing issue/release/real-use and carried-item authorities. The frozen design specifies falsifiable positive and rejection checks before production edits.
5. **Side effects and controls:** migration, historical checkboxes, consumer compatibility, stale owner confirmation, duplicate IDs, downgrade attempts, retry conflicts and partially exported views can all misrepresent state. The execution goal requires conservative migration, explicit historical/current fields, adversarial regressions, private actual-code scenarios, independent review, exact release admission and installed/real-use proof. It preserves unrelated work and forbids the previously disallowed runtime actions.

## Independent review and executable evidence check

- Frozen baseline: `94178b02`, exact full revision recorded in the snapshot. Current dirty state was fingerprinted before the review; no production source was changed.
- Snapshot: `/tmp/tf-completion-design-review-20261104/snapshot.json`.
- Snapshot SHA-256: `28ebb078bee162116c733bac57239b0c72629f824f719e77b066ae10d99b8e5e`.
- Design SHA-256: `860f7575c3c77fe6d9c1b895b042c754fa99f39ecb1b94170ccd2a44fb5f7372`.
- Goal SHA-256: `86f1b5c8a568fda1204caee24f09457276e28254b1fa9be8097ad66dc19e381b`.
- Independent reviewer: `/root/completion_design_challenge`, separate native context instructed read-only. It wrote only its own result artifact; this was not an operating-system sandbox and no stronger isolation is claimed.
- Review result: `/tmp/tf-completion-design-review-20261104/reviewer-result.json`, PASS for all six criteria: root cause, bounded authority, concrete contract, preserved protections, rejection/recovery proof plan, honest executable goal.
- Parent verification: `python3 /tmp/tf-verify-completion-plan.py`, exit 0. It recomputed snapshot content, HEAD, tracked dirty/status fingerprints and all nine artifact hashes, then reused `.claude/scripts/challenge_runner.py`'s existing `verify_review_result` to validate the separate-context review and rehash its cited evidence.
- Four negative records were rejected: wrong snapshot, missing criterion, fabricated artifact digest, and unresolved finding disguised as PASS.
- This is the existing review-result validator plus scoped snapshot checks, **not** the full normal challenge flow and **not** a production completion harness admission. Hash checking validates the cited bytes; semantic confidence comes from source investigation and the separate review, not hashes alone.
- Supporting metadata checks: `git diff --check`, `node scripts/plan-door.mjs check`, and `npm run issues -- check` passed; 170 issue records / 5 failure surfaces. These check metadata integrity only.
- Inspecting the generated diff also exposed an existing positional display alias changing from `OLD-189` to `OLD-190` when S2.38 was added. The carried source was not changed; that alias is not a stable canonical identity. The goal's stable-ID/migration and projection obligations must preserve the historical mapping rather than treating a generated row label as task authority. The generated view was not hand-edited to conceal this behavior.

The recorded hashes bind the reviewed design and goal bytes. Later evidence/plan metadata changes and committing this assessment do not imply that the original whole-working-tree snapshot still describes the new checkout. Revalidate the new implementation baseline when running the goal.

## Run next

Use [completion-evidence-execution-goal.md](completion-evidence-execution-goal.md) as the complete goal. It carries the investigated design, authority limits, verification sequence and completion criterion into execution. Revalidate Sure for the concrete implementation candidate and current checkout; this design verdict is not permission to skip that gate or reuse historical activation approvals.
