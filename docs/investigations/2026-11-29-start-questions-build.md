# S2.106: start questions, build-only checkpoint

Status: in_progress. No deployment, provider call, terminal input or service restart.

## Authority and scope

Assignment: `termfleet-helper-v1-c62b9dab-4e08-43ab-b2ab-34cc220f7d49.md`.
Claim `codex start-questions`, S2.106, branch `codex/start-questions`; claim and harmless local write passed.
The other builder owns the board/start doors; Antigravity owns `src/` and `src-tauri/`.
D22 covers policy, D23 the existing supervisor, D52 protected approvals, D62 provider input, D106 the approved card A/setting B.

Registry `termcontrol`: canonical checkout checker passes. This worktree is not separately registered; its git common directory is the canonical checkout's `.git` and the assignment explicitly names it. No registry or runtime changes made.
Read-only service metadata: active PID 4161395, release `unify-242e6b8fe4`. This identifies the existing service, not delivery of this work.

## Root conflict and required prerequisite

`startup-watch.mjs:notBegun` requires no provider conversation ID.
`agent-input.mjs:agentInputRequest` requires that ID before constructing a write.
`src-tauri/src/pty.rs:write_agent_session` independently requires a UUID and verifies exact process/session identity.
Removing only the JavaScript check cannot fix the path. Ordinary `writeSession` fallback would bypass the existing protection and is rejected.

The manager must assign or authorize a narrowly scoped native startup input contract before integration:

- Bind the original runtime run, root/provider PID and start times, managed launch and foreground process.
- Permit only the observed startup menu choice, with an observation identity and freshness bound; never arbitrary text.
- Recheck after writer acquisition; refuse replacement/exited processes and later conversations.
- Reserve each answer in the canonical record before dispatch; uncertain writes are never replayed.
- Keep normal conversation input verification unchanged.

This is a proposed contract, not implemented or accepted native authority. A scope question and board note were sent; no answer has been assumed.

The assignment says the setting defaults off; a later manager plan note describes preserving historical Rule A automatic answers and widening them with the setting. Before changing the existing trust decision, reconcile these interpretations against the owner's recorded choice. The new pure helper defaults off and is not connected to the legacy decision.

## Built components

- Fresh daemon launch provenance survives inventory/pane projection; absent, invalid, ended, sleeping and unavailable observations clear stale provenance.
- Numbered menu answers read the exact open menu before the first digit. A stale or unreadable menu returns `notSent` without writing.
- Pure startup policy helper validates off/all/exact-project settings and recognizes the two Codex startup kinds plus supported numbered Claude folder trust. Unknown menus fail closed. Managed launch evidence does not identify whether the initiating actor was Noam or a parent bot, and the helper does not grant dispatch authority.
- Isolated Hebrew card A / setting B renderers have async locking, explicit save errors, deferred/waiting state and exact scope payloads. They do not save settings or send input themselves.

No app entrypoint, HTTP route, watcher decision, record writer, push delivery or native input path has been wired to the new components. The recorded unnumbered Claude folder menu needs its own guarded adapter. These components are not the finished feature.

## Checks

- Launch provenance: 3 assertion failures on original code, then focused liveness 18/18 pass.
- Stale approval: assertion captured unwanted digit `2` on original code, then passes with zero writes.
- Pure policy and UI tests failed by assertion before their implementations.
- Combined saved component/compatibility suite: 54/54 pass, including headless UI interactions and 320/390/1440 overflow checks.
- `npm run build`: passes, with existing Vite bundle warnings.
- Changed JavaScript syntax and `git diff --check`: pass.
- Independent review found disabled project scope resetting to all projects; corrected with a browser regression. A policy for a different current project now shows its actual target and requires explicit scope selection. Final policy/UI rerun: 10/10 pass.
- Component comparison gallery: `docs/design/startup-questions-build/index.html`. Twelve image hashes checked; four phone/desktop reference/component pairs are byte-identical. Disposable visual review reports readable Hebrew and no clipping. These are isolated card/setting components, not the notification or integrated app. Reproduce with `node termcontrol/test/startup-questions-preview.mjs` (pass the approved-design directory explicitly outside this worktree layout).
- `startup-input-boundary.test.mjs` is baseline diagnosis: actual input constructor refuses the pre-conversation pane. It must not be reported as a repaired-path test.
- `node --test termcontrol/test/startup-menu-end-to-end.test.mjs`: fails before answer dispatch, expected one question card, got zero. Do not conceal this failure behind isolated renderer tests.

Focused command:

```sh
node --test termcontrol/test/startup-input-boundary.test.mjs termcontrol/test/startup-launch-provenance.test.mjs termcontrol/test/startup-answer-freshness.test.mjs termcontrol/test/startup-policy.test.mjs termcontrol/test/startup-questions-ui.test.mjs termcontrol/test/screen-prompt.test.mjs termcontrol/test/liveness-projection.test.mjs termcontrol/test/liveness-busy.test.mjs termcontrol/test/agent-input-boundary.test.mjs termcontrol/test/startup-watch.test.mjs termcontrol/test/startup-watch-card.test.mjs
```

## Remaining work

Resolve native ownership, then finish one-writer durable question/answer/notification receipts, authenticated owner-only policy persistence, fresh-only notification delivery, guarded Approve and deferred Not now routes, and application mounting. Test the real bridge/native path with private stand-in agents rather than substituting an answer callback. Prepare component and then integrated-screen comparisons; obtain the separately required ship approval only after the built result is reviewable. No real-chat or owner-acceptance claim is made.

Saved source checkpoint: `03604d91` preserves launch provenance and rejects stale first-key answers. The subsequent component commit contains the policy, isolated UI, previews and this evidence; neither commit completes S2.106.
