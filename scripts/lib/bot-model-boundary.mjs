import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPrivateScope } from './bot-model-budget.mjs';

export const MODEL_GATEWAY_SOCKET = '/run/model-budget/gateway.sock';
export const MODEL_GATEWAY_URL_TOKEN = '__TERMFLEET_MODEL_GATEWAY_URL__';
const relayFile = fileURLToPath(new URL('./bot-model-relay.mjs', import.meta.url));

function privateWorkspace(workspace) {
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace) || !workspace.startsWith('/tmp/')) throw new Error('A private /tmp workspace is required');
  const stat = fs.lstatSync(workspace);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) || fs.realpathSync(workspace) !== workspace) throw new Error('Workspace must be private, owned, and canonical');
  // Never expose a host service socket, device, symlink tree, or writable hard link
  // through the otherwise writable fixture directory.
  const pending = [workspace]; let entries = 0;
  while (pending.length) {
    for (const entry of fs.readdirSync(pending.pop(), { withFileTypes: true })) {
      if (++entries > 100_000) throw new Error('Workspace is too large to validate');
      const filename = path.join(entry.parentPath, entry.name), item = fs.lstatSync(filename);
      if (item.isSymbolicLink()) throw new Error('Workspace symbolic links are not allowed');
      if (item.uid !== process.getuid() || (!item.isFile() && !item.isDirectory()) || (item.isFile() && item.nlink !== 1)) throw new Error('Workspace contains a shared file or non-file entry');
      if (item.isDirectory()) pending.push(filename);
    }
  }
}

function socketPath(gatewaySocket, workspace) {
  try {
    if (!path.isAbsolute(gatewaySocket) || fs.realpathSync(gatewaySocket) !== gatewaySocket || gatewaySocket.startsWith(`${workspace}/`)) throw new Error();
    const stat = fs.lstatSync(gatewaySocket);
    if (!stat.isSocket() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error();
  } catch { throw new Error('Gateway socket must be private, owned, canonical, and outside the workspace'); }
}

/** Strict disposable process tree for a model-call campaign, not a live bot.
 * Only the gateway socket crosses the network boundary. The host ledger, gateway
 * process/code, home, service sockets and host /proc are deliberately not mounted.
 * Additional artifacts are individual executable files, never directory mounts.
 * Authentication and installed CLI compatibility must be proven separately.
 */
export function modelBoundarySpec({ workspace, gatewaySocket, privateScope, command, args = [], artifacts = [], relay = true } = {}) {
  assertPrivateScope(privateScope);
  privateWorkspace(workspace);
  socketPath(gatewaySocket, workspace);
  if (typeof command !== 'string' || !path.isAbsolute(command) || !Array.isArray(args) || args.some(arg => typeof arg !== 'string')) throw new Error('An absolute sandbox command and string arguments are required');
  fs.accessSync('/usr/bin/bwrap', fs.constants.X_OK);
  const mounts = ['--die-with-parent', '--new-session', '--unshare-all', '--unshare-user', '--disable-userns', '--cap-drop', 'ALL', '--clearenv',
    '--ro-bind', '/usr', '/usr'];
  for (const systemPath of ['/bin', '/lib', '/lib64']) {
    if (!fs.existsSync(systemPath)) continue;
    const stat = fs.lstatSync(systemPath);
    if (stat.isSymbolicLink()) mounts.push('--symlink', fs.readlinkSync(systemPath), systemPath);
    else mounts.push('--ro-bind', systemPath, systemPath);
  }
  mounts.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/run', '--dir', '/run/model-budget',
    '--ro-bind', gatewaySocket, MODEL_GATEWAY_SOCKET, '--bind', workspace, '/work',
    '--dir', '/opt/node/bin', '--ro-bind', fs.realpathSync(process.execPath), '/opt/node/bin/node');
  const names = new Set();
  for (const artifact of artifacts) {
    try {
      if (!artifact || !/^[a-zA-Z0-9_-]{1,60}$/.test(artifact.name) || names.has(artifact.name) || !path.isAbsolute(artifact.source)) throw new Error();
      const stat = fs.lstatSync(artifact.source);
      if (!stat.isFile() || !(stat.mode & 0o111) || fs.realpathSync(artifact.source) !== artifact.source) throw new Error();
      names.add(artifact.name);
      mounts.push('--ro-bind', artifact.source, `/opt/tools/${artifact.name}`);
    } catch { throw new Error('Each artifact must be one canonical executable file with a unique simple name'); }
  }
  const environment = { PATH: '/opt/node/bin:/opt/tools:/usr/bin:/bin', LANG: 'C.UTF-8',
    XDG_RUNTIME_DIR: '/run', TMPDIR: '/tmp', TF_MODEL_PRIVATE_SCOPE: privateScope, TF_MODEL_GATEWAY_SOCKET: MODEL_GATEWAY_SOCKET };
  for (const [key, value] of Object.entries(environment)) mounts.push('--setenv', key, value);
  if (relay) mounts.push('--ro-bind', relayFile, '/opt/bot-model-relay.mjs');
  mounts.push('--chdir', '/work', '--', ...(relay ? ['/opt/node/bin/node', '/opt/bot-model-relay.mjs', command, ...args] : [command, ...args]));
  // No inherited descriptors or environment can provide an alternate host route.
  return { command: '/usr/bin/bwrap', args: mounts, options: { cwd: '/', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'] } };
}
