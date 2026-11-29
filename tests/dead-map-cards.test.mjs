import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyPersistedMapSession,
  reconcileHydratedPersistedSessions,
  describeMapConnectOutcome,
} from "../src/lib/deadMapCards.ts";

function emptyReconnectResult(overrides = {}) {
  return {
    resumed: [],
    alreadyRunning: [],
    missingRecovery: [],
    missingSession: [],
    ownedElsewhere: [],
    pendingColdRestore: [],
    failed: [],
    ...overrides,
  };
}

test("externally closed helper with no resumable conversation leaves the map instead of becoming unknown", () => {
  const { sessions, externallyClosedIds } = reconcileHydratedPersistedSessions(
    [
      {
        id: "helper-closed-outside",
        lifecycle: "intentional-kill",
        backupOnly: true,
      },
    ],
    new Set(),
    new Set(),
  );

  assert.deepEqual(externallyClosedIds, ["helper-closed-outside"]);
  assert.equal(sessions[0].lifecycle, "intentional-kill");
  assert.equal(
    classifyPersistedMapSession(sessions[0], {
      isLive: false,
      isExplicitlyClosed: false,
    }),
    "closed",
  );
});

test("externally closed helper WITH a resumable conversation also leaves the map automatically", () => {
  const { sessions, externallyClosedIds } = reconcileHydratedPersistedSessions(
    [
      {
        id: "helper-asleep-codex",
        lifecycle: "intentional-kill",
        provider: "codex",
        providerSessionId: "019a-codex-thread",
        backupOnly: true,
      },
    ],
    new Set(),
    new Set(),
  );

  assert.deepEqual(externallyClosedIds, ["helper-asleep-codex"]);
  assert.equal(sessions[0].lifecycle, "intentional-kill");
  assert.equal(
    classifyPersistedMapSession(sessions[0], {
      isLive: false,
      isExplicitlyClosed: false,
    }),
    "closed",
  );
});

test("live terminal is never classified as closed even if persisted record says intentional-kill", () => {
  const { sessions, externallyClosedIds } = reconcileHydratedPersistedSessions(
    [
      {
        id: "live-pty-1",
        lifecycle: "intentional-kill",
        backupOnly: true,
      },
    ],
    new Set(),
    new Set(["live-pty-1"]),
  );

  assert.deepEqual(externallyClosedIds, []);
  assert.equal(
    classifyPersistedMapSession(sessions[0], {
      isLive: true,
      isExplicitlyClosed: false,
    }),
    "live",
  );
});

test("dead plain-shell helper (service stop, no conversation) classifies honestly as ended-no-conversation", () => {
  const outcome = classifyPersistedMapSession(
    {
      id: "shell-helper-1",
      lifecycle: "recoverable",
    },
    { isLive: false, isExplicitlyClosed: false },
  );
  assert.equal(outcome, "ended-no-conversation");
});

test("connect click on dead terminal with missingRecovery does not lie about connecting to a live shell", () => {
  const dead = describeMapConnectOutcome(
    emptyReconnectResult({ missingRecovery: ["dead-1"] }),
    { isLive: false },
  );
  assert.equal(dead.auditKind, "ended-no-conversation");
  assert.match(dead.notice, /ended with no saved chat/i);
  assert.doesNotMatch(dead.notice, /connected to the shell/i);

  const live = describeMapConnectOutcome(
    emptyReconnectResult({ missingRecovery: ["live-1"] }),
    { isLive: true },
  );
  assert.equal(live.auditKind, "missing-recovery-live-shell");
  assert.match(live.notice, /connected to the live shell/i);
});

test("connect click with all-empty reconnect result is never silent", () => {
  const dead = describeMapConnectOutcome(emptyReconnectResult(), { isLive: false });
  assert.equal(dead.auditKind, "not-running-no-target");
  assert.ok(dead.notice.length > 0);
  assert.match(dead.notice, /no longer running/i);

  const live = describeMapConnectOutcome(emptyReconnectResult(), { isLive: true });
  assert.equal(live.auditKind, "attached-live");
  assert.ok(live.notice.length > 0);
});

test("pendingColdRestore reports asleep state and explicit audit kind", () => {
  const asleep = describeMapConnectOutcome(
    emptyReconnectResult({ pendingColdRestore: ["asleep-1"] }),
    { isLive: false },
  );
  assert.equal(asleep.auditKind, "pending-cold-restore");
  assert.match(asleep.notice, /asleep/i);
});
