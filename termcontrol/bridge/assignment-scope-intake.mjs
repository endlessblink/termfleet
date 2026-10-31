import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { resolveProject } from './projects.mjs';

// Composition boundary: issue is called ONLY by the authenticated operator
// intake's synchronous pre-dispatch hook, never by manager/worker routes. The
// host supplies origin and registry readers; request fields cannot choose roots.
// The private store must be outside declared manager work roots. Ordinary
// unsandboxed tools can act as this UID: integrity uses the existing trusted
// host-file boundary, not isolation from every manager or same-UID process.
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const botId = value => typeof value === 'string' && /^[0-9a-f]{12}$/.test(value);
const nonempty = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const contains = (root, target) => root === target || target.startsWith(root + path.sep);
const fail = message => { throw new Error(`Scope intake: ${message}`); };

export function createHostScopeIntake({ directory, readWorkspace, readBotWritableRoots, now = Date.now } = {}) {
  if (!path.isAbsolute(directory || '') || path.resolve(directory) !== directory || typeof readWorkspace !== 'function' || typeof readBotWritableRoots !== 'function') fail('host registry and writable-root readers are required');
  let existingAncestor = directory;
  while (!fs.existsSync(existingAncestor)) existingAncestor = path.dirname(existingAncestor);
  if (fs.realpathSync(existingAncestor) !== existingAncestor) fail('host authorization store has a symlink ancestor');
  const assertOutsideBotRoots = checkout => {
    const roots = readBotWritableRoots();
    if (!Array.isArray(roots) || roots.some(root => !path.isAbsolute(root || ''))) fail('bot writable-root coverage unavailable');
    for (const root of [...roots, ...(checkout ? [checkout] : [])]) {
      const canonical = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
      if (contains(canonical, directory)) fail('host authorization storage is inside a bot-writable root or authorized checkout');
    }
  };
  assertOutsideBotRoots();
  const nameOf = (id, ownerRef) => {
    if (!botId(id) || !nonempty(ownerRef)) fail('invalid original owner reference');
    return path.join(directory, hash([id, ownerRef]) + '.json');
  };
  const checkDirectory = () => {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o077)) fail('authorization store is not host-private');
  };
  const readFile = (id, ownerRef) => {
    checkDirectory();
    const file = nameOf(id, ownerRef), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o077)) fail('authorization record is not host-private');
    const grant = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (grant.version !== 1 || grant.kind !== 'original-assignment-scope-v1' || grant.botId !== id || grant.ownerRef !== ownerRef
      || grant.authorizationGranted !== true || grant.executionAllowed !== false || grant.executionEnforced !== false
      || grant.scope?.kind !== 'scoped-local-coding-v1' || !Array.isArray(grant.requestIds) || !grant.requestIds.length) fail('unsupported authorization record');
    const { bindingSha256, at, ...binding } = grant;
    if (hash(binding) !== bindingSha256) fail('authorization binding changed');
    return grant;
  };
  return Object.freeze({
    issue({ bot, msg, items, intent, origin }) {
      if (!['authenticated-app', 'controlled-e2e'].includes(origin)) fail('only an authenticated intake origin may issue scope');
      if (!intent || intent.preset !== 'local-coding-v1' || Object.keys(intent).some(key => !['preset', 'projectId'].includes(key))) fail('only the host-selected registered-project scope preset is supported');
      if (!botId(bot?.id) || !uuid(bot?.generationId)) fail('current bot generation unavailable');
      if (!nonempty(msg?.id) || msg.role !== 'operator' || typeof msg.text !== 'string' || !msg.text.trim() || msg.deleted) fail('saved original operator request unavailable');
      if (!Array.isArray(items) || !items.length || items.length > 100 || new Set(items.map(item => item.id)).size !== items.length
        || items.some(item => !nonempty(item.id) || item.msgId !== msg.id || item.source !== `bot:${bot.id}` || item.status !== 'new'
          || item.locked || !Array.isArray(item.assigned) || item.assigned.length)) fail('fresh canonical requests do not belong to the original operator message');
      const project = resolveProject(readWorkspace(), intent.projectId);
      const checkout = fs.realpathSync(project.cwd);
      if (checkout !== project.cwd) fail('registered project checkout must be canonical');
      assertOutsideBotRoots(checkout);
      const binding = { version: 1, kind: 'original-assignment-scope-v1', origin,
        authorizationLabel: origin === 'controlled-e2e' ? 'Authorized controlled test request' : 'Authenticated operator local coding request',
        botId: bot.id, generationId: bot.generationId, ownerRef: msg.id, ownerTextSha256: hash(msg.text),
        requestIds: items.map(item => item.id),
        requestRevisions: items.map(item => ({ id: item.id, msgId: item.msgId, status: item.status,
          statusAt: item.statusAt ?? null, latestAssignment: item.assigned.at(-1) ?? null })),
        project: { id: project.id, checkout },
        scope: { version: 1, kind: 'scoped-local-coding-v1', checkout, writableRoots: [checkout],
          network: false, plugins: false, hooks: false, mcp: false, delegation: false, postExitShell: false },
        authorizationGranted: true, executionAllowed: false, executionEnforced: false };
      const grant = { ...binding, bindingSha256: hash(binding), at: now() };
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 }); checkDirectory();
      const file = nameOf(bot.id, msg.id);
      let fd;
      try { fd = fs.openSync(file, 'wx', 0o600); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = readFile(bot.id, msg.id);
        if (existing.bindingSha256 !== grant.bindingSha256) fail('intake changed; refusing to replace original authority');
        return existing;
      }
      try { fs.writeFileSync(fd, JSON.stringify(grant)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      const parentFd = fs.openSync(directory, 'r');
      try { fs.fsyncSync(parentFd); } finally { fs.closeSync(parentFd); }
      return structuredClone(grant);
    },
    find({ botId: id, ownerRef, generationId }) {
      try {
        assertOutsideBotRoots();
        const grant = readFile(id, ownerRef);
        if (grant.generationId !== generationId) return null;
        const project = resolveProject(readWorkspace(), grant.project.id);
        if (fs.realpathSync(project.cwd) !== grant.project.checkout || project.cwd !== grant.project.checkout) return null;
        assertOutsideBotRoots(grant.scope.checkout);
        return grant;
      } catch { return null; }
    },
  });
}
