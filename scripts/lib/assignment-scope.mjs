import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// A pre-effect record, not an authorization issuer. Only the private host intake
// can supply typed scope; owner-word provenance alone never does. Native
// preparation remains distinct from enforced execution and session enrollment.
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const fail = message => { throw new Error(`Assignment scope: ${message}`); };
const delivery = value => typeof value === 'string' && /^D-[A-Za-z0-9_-]{8,100}$/.test(value);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function authoritySnapshot(input, authority) {
  if (!authority || !/^[0-9a-f]{12}$/.test(authority.botId || '')) fail('current bot authority unavailable');
  if (!uuid(authority.generationId)) fail('current bot generation unavailable');
  const owner = authority.owner;
  if (!owner || owner.id !== input.ownerRef || owner.botId !== authority.botId || typeof owner.text !== 'string' || !owner.text.trim()) fail('original authenticated owner unavailable');
  if (!text(authority.ownerMessageId)) fail('current owner message unavailable');
  if (!Array.isArray(authority.items) || authority.items.length !== input.requestIds.length) fail('canonical requests unavailable');
  const items = input.requestIds.map(id => {
    const matches = authority.items.filter(item => item.id === id);
    if (matches.length !== 1 || matches[0].msgId !== owner.id || matches[0].source !== `bot:${authority.botId}`) fail('request does not belong to the original owner message');
    const item = matches[0];
    if (!Array.isArray(item.assigned) || !text(item.status)) fail('canonical request revision unavailable');
    return { id, msgId: item.msgId, status: item.status, locked: item.locked === true,
      statusAt: item.statusAt ?? null, updatedAt: item.updatedAt ?? null,
      latestAssignment: item.assigned.at(-1) ?? null, open: item.open ?? null,
      evidenceSha256: hash(item.evidence ?? null) };
  });
  return { botId: authority.botId, generationId: authority.generationId, ownerMessageId: authority.ownerMessageId,
    originalOwner: { id: owner.id, textSha256: hash(owner.text) }, items, target: authority.target ?? null,
    scopeGrantBinding: authority.scopeGrant?.bindingSha256 ?? null };
}

function matchingHostGrant(input, authority) {
  const grant = authority.scopeGrant;
  return grant?.version === 1 && grant.kind === 'original-assignment-scope-v1'
    && ['authenticated-app', 'controlled-e2e'].includes(grant.origin)
    && grant.botId === authority.botId && grant.generationId === authority.generationId && grant.ownerRef === input.ownerRef
    && authority.ownerMessageId === input.ownerRef
    && grant.ownerTextSha256 === hash(authority.owner.text) && same(grant.requestIds, input.requestIds)
    && grant.scope?.version === 1 && grant.scope.kind === 'scoped-local-coding-v1'
    && grant.scope.checkout === input.checkout && same(grant.scope.writableRoots, [input.checkout])
    && ['network', 'plugins', 'hooks', 'mcp', 'delegation', 'postExitShell'].every(field => grant.scope[field] === false)
    && authority.items.every(item => item.status === 'new' && !item.locked && item.assigned.length === 0)
    && same(grant.requestRevisions, authority.items.map(item => ({ id: item.id, msgId: item.msgId, status: item.status,
      statusAt: item.statusAt ?? null, latestAssignment: item.assigned.at(-1) ?? null })))
    && grant.authorizationGranted === true && grant.executionEnforced === false && grant.executionAllowed === false
    && /^[0-9a-f]{64}$/.test(grant.bindingSha256 || '') ? grant : null;
}

export function createAssignmentScopeStore({ directory, readAuthority, readRuntime = () => null, now = Date.now } = {}) {
  if (!path.isAbsolute(directory || '') || typeof readAuthority !== 'function' || typeof readRuntime !== 'function') fail('host readers and an absolute private directory are required');
  const fileOf = id => {
    if (!delivery(id)) fail('invalid delivery identity');
    return path.join(directory, id + '.json');
  };
  const syncDir = () => {
    const fd = fs.openSync(directory, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  };
  const checkDir = () => {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o077)) fail('scope directory is not private');
  };
  const read = id => {
    checkDir();
    const file = fileOf(id), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o077)) fail('scope record is not private');
    const row = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (row.version !== 1 || row.deliveryId !== id || !Number.isSafeInteger(row.revision) || row.revision < 0 || row.dispatchAllowed !== false) fail('invalid or unsupported scope record');
    return row;
  };
  const withLock = (id, action) => {
    fileOf(id); // Validate before constructing a lock pathname.
    checkDir();
    const lock = path.join(directory, id + '.lock');
    let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) { if (error.code === 'EEXIST') fail('unsettled reservation lock; no replay'); throw error; }
    try { fs.fsyncSync(fd); syncDir(); return action(); }
    finally { fs.closeSync(fd); fs.unlinkSync(lock); syncDir(); }
  };
  const replace = row => {
    const temporary = fileOf(row.deliveryId) + '.next';
    // A leftover temporary record is interrupted work, not reusable scratch.
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, fileOf(row.deliveryId)); syncDir();
    return structuredClone(row);
  };
  return Object.freeze({
    read,
    reserve(input) {
      if (!delivery(input?.deliveryId) || !text(input?.ownerRef) || !Array.isArray(input.requestIds) || !input.requestIds.length
        || input.requestIds.length > 100 || input.requestIds.some(id => !text(id)) || new Set(input.requestIds).size !== input.requestIds.length) fail('original owner and exact request identities are required');
      if (!path.isAbsolute(input.checkout || '') || fs.realpathSync(input.checkout) !== input.checkout || !fs.statSync(input.checkout).isDirectory()) fail('checkout must be an existing canonical directory');
      const retainedInput = { deliveryId: input.deliveryId, ownerRef: input.ownerRef, requestIds: [...input.requestIds], checkout: input.checkout };
      const authority = readAuthority(retainedInput);
      const snapshot = authoritySnapshot(retainedInput, authority);
      const grant = matchingHostGrant(retainedInput, authority);
      const assignmentSha256 = hash(snapshot);
      const prompt = typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt : authority.owner.text;
      if (Buffer.byteLength(prompt) > 64 * 1024) fail('scoped task is too long');
      const policy = { version: 1, kind: 'scoped-local-coding-v1', checkout: input.checkout, writableRoots: [input.checkout], network: false,
        plugins: false, hooks: false, mcp: false, delegation: false, postExitShell: false,
        prompt, deliveryId: input.deliveryId, ownerRef: input.ownerRef, requestIds: [...input.requestIds], assignmentSha256 };
      const row = { version: 1, deliveryId: input.deliveryId, revision: 0, state: 'reserved', at: now(), dispatchAllowed: false,
        input: retainedInput, assignment: snapshot, assignmentSha256, policy, policySha256: hash(policy),
        proposedOperations: ['edit', 'build', 'test', 'verify'], protectedEffects: 'deny',
        authorization: { source: grant ? 'host-authenticated-scope-intake' : 'original-authenticated-owner-words', reference: input.ownerRef,
          interpretedScope: Boolean(grant), grantBindingSha256: grant?.bindingSha256 ?? null, origin: grant?.origin ?? null },
        missing: [...(grant ? [] : ['authenticated typed original-assignment scope admission']), 'native enforced target/runtime binding', 'exact provider-session enrollment'] };
      // Validate first; rejected provenance must not create an apparent grant.
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 }); checkDir();
      return withLock(input.deliveryId, () => {
        if (fs.existsSync(fileOf(input.deliveryId))) fail('delivery already reserved; never overwrite');
        const fd = fs.openSync(fileOf(input.deliveryId), 'wx', 0o600);
        try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        syncDir(); return structuredClone(row);
      });
    },
    prepareNative(id, expectedRevision, attempt = null) {
      return withLock(id, () => {
        const row = read(id);
        if (row.revision !== expectedRevision || row.state !== 'reserved') fail('reservation revision or state changed');
        const authority = readAuthority(row.input), snapshot = authoritySnapshot(row.input, authority);
        const grant = matchingHostGrant(row.input, authority);
        if (!grant || !row.authorization.interpretedScope || grant.bindingSha256 !== row.authorization.grantBindingSha256
          || !same(snapshot, row.assignment)) fail('current typed host scope authority unavailable or changed');
        if (hash(row.policy) !== row.policySha256 || row.policy.assignmentSha256 !== hash(snapshot)) fail('scope policy binding changed');
        if (attempt) {
          if (!uuid(attempt.creationRequestId) || !/^terminal-[0-9a-f-]{36}-[0-9a-f-]{36}$/i.test(attempt.targetPaneId || '')) fail('invalid native attempt identity');
          replace({ ...row, revision: row.revision + 1, state: 'native-preparing', nativeAttempt: structuredClone(attempt), changedAt: now() });
        }
        return { policy: structuredClone(row.policy), policySha256: row.policySha256, grantBindingSha256: grant.bindingSha256,
          projectId: grant.project.id, executionAllowed: false };
      });
    },
    cancel(id, expectedRevision) {
      return withLock(id, () => {
        const row = read(id);
        if (row.revision !== expectedRevision) fail('revision changed');
        return replace({ ...row, revision: row.revision + 1, state: 'cancelled', reason: 'explicit cancellation', changedAt: now() });
      });
    },
    recordNativePreparation(id, expectedRevision, receipt) {
      return withLock(id, () => {
        const row = read(id);
        if (row.revision !== expectedRevision || row.state !== 'native-preparing') fail('native preparation revision or state changed');
        const authority = readAuthority(row.input), grant = matchingHostGrant(row.input, authority);
        if (!grant || grant.bindingSha256 !== row.authorization.grantBindingSha256
          || !same(authoritySnapshot(row.input, authority), row.assignment)) fail('authority changed during native preparation');
        if (receipt?.state !== 'prepared' || receipt.creationRequestId !== row.nativeAttempt.creationRequestId
          || receipt.targetPaneId !== row.nativeAttempt.targetPaneId || receipt.policySha256 !== row.policySha256) fail('native preparation binding changed');
        return replace({ ...row, revision: row.revision + 1, state: 'native-prepared',
          nativePreparation: structuredClone(receipt), changedAt: now() });
      });
    },
    claim(id, expectedRevision) {
      return withLock(id, () => {
        const row = read(id);
        if (row.revision !== expectedRevision) fail('revision changed');
        if (row.state !== 'reserved') return { allowed: false, reason: row.state };
        let snapshot;
        try { snapshot = authoritySnapshot(row.input, readAuthority(row.input)); } catch { snapshot = null; }
        if (!snapshot || !same(snapshot, row.assignment)) {
          replace({ ...row, revision: row.revision + 1, state: 'invalidated', reason: 'current owner, assignment, generation or target changed', changedAt: now() });
          return { allowed: false, reason: 'authority-changed' };
        }
        // No accepted native protocol exists on this integration yet. Reading a
        // current host snapshot is useful diagnosis; even native-looking caller
        // data cannot fill the missing semantic authorization/target enrollment.
        try { readRuntime(row); } catch { /* unavailable remains unknown */ }
        return { allowed: false, reason: 'launcher-enforcement-unavailable' };
      });
    },
  });
}
