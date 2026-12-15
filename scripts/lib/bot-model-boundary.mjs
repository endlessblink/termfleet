import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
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
  return boundarySpec({ workspace, gatewaySocket, privateScope, command, args, artifacts, relay });
}

// This fixture cannot accept a real credential: the only permitted document is
// the fixed, publicly synthetic value below, and its file stays outside /work.
const syntheticClaims = Buffer.from(JSON.stringify({ email: 'fixture@example.invalid', exp: 4102444800,
  'https://api.openai.com/auth': { chatgpt_account_id: 'synthetic-budget-fixture', chatgpt_plan_type: 'plus' },
})).toString('base64url');
const syntheticJwt = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${syntheticClaims}.synthetic`;
export const SYNTHETIC_MODEL_AUTH = JSON.stringify({ auth_mode: 'chatgpt',
  tokens: { id_token: syntheticJwt, access_token: syntheticJwt, refresh_token: 'SYNTHETIC_NOT_A_CREDENTIAL', account_id: 'synthetic-budget-fixture' },
  last_refresh: '2099-01-01T00:00:00Z',
});

/** Synthetic-only compatibility proof; never use this entry point with login data. */
export function modelSyntheticAuthBoundarySpec({ syntheticAuthFile, ...options } = {}) {
  validateSyntheticAuth(syntheticAuthFile, options.workspace);
  return boundarySpec(options, syntheticAuthFile);
}

function validateSyntheticAuth(syntheticAuthFile, workspace, pinned = false) {
  try {
    if (typeof syntheticAuthFile !== 'string' || !syntheticAuthFile.startsWith('/tmp/tf-model-auth-')
      || path.basename(syntheticAuthFile) !== 'auth.json' || fs.realpathSync(syntheticAuthFile) !== syntheticAuthFile
      || syntheticAuthFile.startsWith(`${workspace}/`)) throw new Error();
    const stat = fs.lstatSync(syntheticAuthFile), parent = fs.statSync(path.dirname(syntheticAuthFile));
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600
      || parent.uid !== process.getuid() || (parent.mode & (pinned ? 0o002 : 0o077)) || stat.size !== Buffer.byteLength(SYNTHETIC_MODEL_AUTH)
      || fs.readFileSync(syntheticAuthFile, 'utf8') !== SYNTHETIC_MODEL_AUTH) throw new Error();
  } catch { throw new Error('Only the exact private synthetic auth fixture is permitted'); }
}

export const AUTHENTICATED_MODEL_AUTH_FILE = path.join(os.userInfo().homedir, '.codex/auth.json');
export const AUTHENTICATED_MODEL_NATIVE_CLI = path.join(os.userInfo().homedir, '.npm-global/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex');
export const AUTHENTICATED_MODEL_CODE_MODE_HOST = `${path.dirname(AUTHENTICATED_MODEL_NATIVE_CLI)}/codex-code-mode-host`;
const authenticatedNativeHash = 'ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d';
const authenticatedCodeModeHostHash = '1800682c85429ff546b23a1aa96b5c1405fe74ac6743690d89d6dc5cfaf3b4f1';
export const AUTHENTICATED_MODEL_RESULT = 'TF_AUTH_PILOT_OK';

const boundaryReasons = new Set(['boundary_refused', 'auth_metadata_unavailable', 'auth_not_regular', 'auth_owner_mismatch',
  'auth_hardlinked', 'auth_mode_refused', 'auth_size_refused', 'auth_path_not_canonical', 'auth_parent_invalid',
  'auth_parent_writable', 'auth_inode_changed', 'auth_pin_unavailable', 'native_cli_unavailable', 'native_cli_artifact_changed',
  'native_code_mode_host_unavailable', 'native_code_mode_host_artifact_changed', 'pilot_option_refused', 'model_or_effort_invalid']);
export class ModelBoundaryRefusal extends Error {
  constructor(reason) {
    const safeReason = boundaryReasons.has(reason) ? reason : 'boundary_refused';
    super(`Model boundary metadata rejected: ${safeReason}`); this.reason = safeReason;
  }
}

function assertAuthStat(stat) {
  if (!stat.isFile()) throw new ModelBoundaryRefusal('auth_not_regular');
  if (stat.uid !== process.getuid()) throw new ModelBoundaryRefusal('auth_owner_mismatch');
  if (stat.nlink !== 1) throw new ModelBoundaryRefusal('auth_hardlinked');
  if ((stat.mode & 0o777) !== 0o600) throw new ModelBoundaryRefusal('auth_mode_refused');
  if (stat.size < 1 || stat.size > 1024 * 1024) throw new ModelBoundaryRefusal('auth_size_refused');
}

// Only metadata is inspected. Credential contents belong exclusively to the
// installed CLI's normal loader inside the outer boundary.
function validateAuthMetadata(source, metadata = fs) {
  try {
    const stat = metadata.lstatSync(source), parent = metadata.lstatSync(path.dirname(source));
    assertAuthStat(stat);
    if (metadata.realpathSync(source) !== source) throw new ModelBoundaryRefusal('auth_path_not_canonical');
    if (!parent.isDirectory() || parent.uid !== process.getuid()) throw new ModelBoundaryRefusal('auth_parent_invalid');
    if (parent.mode & 0o002) throw new ModelBoundaryRefusal('auth_parent_writable');
    return stat;
  } catch (error) {
    if (error instanceof ModelBoundaryRefusal) throw error;
    throw new ModelBoundaryRefusal('auth_metadata_unavailable');
  }
}

function pinAuthFile(source) {
  const before = validateAuthMetadata(source);
  let fd;
  try {
    fd = fs.openSync(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const pinned = fs.fstatSync(fd), after = validateAuthMetadata(source);
    assertAuthStat(pinned);
    if (pinned.dev !== before.dev || pinned.ino !== before.ino || pinned.dev !== after.dev || pinned.ino !== after.ino) {
      throw new ModelBoundaryRefusal('auth_inode_changed');
    }
    let closed = false;
    return { fd, dispose() { if (!closed) { closed = true; fs.closeSync(fd); } } };
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    if (error instanceof ModelBoundaryRefusal) throw error;
    throw new ModelBoundaryRefusal('auth_pin_unavailable');
  }
}

function pinnedAuthBoundary(options, source) {
  const pinned = pinAuthFile(source);
  try { return { ...boundarySpec(options, pinned), dispose: pinned.dispose }; }
  catch (error) { pinned.dispose(); throw error; }
}

export function validateStandardModelAuthMetadata() {
  validateAuthMetadata(AUTHENTICATED_MODEL_AUTH_FILE);
}

/** Explicit metadata-only test seam; never resolves or reads a real login. */
export function validateStandardModelAuthMetadataForTest(metadata) {
  if (!metadata || metadata === fs) throw new Error('A mock metadata reader is required');
  validateAuthMetadata(AUTHENTICATED_MODEL_AUTH_FILE, metadata);
}

function codeModeHostArtifact() {
  let fd;
  try {
    if (fs.realpathSync(AUTHENTICATED_MODEL_CODE_MODE_HOST) !== AUTHENTICATED_MODEL_CODE_MODE_HOST) throw new ModelBoundaryRefusal('native_code_mode_host_artifact_changed');
    fd = fs.openSync(AUTHENTICATED_MODEL_CODE_MODE_HOST, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || ![0, process.getuid()].includes(stat.uid) || stat.nlink !== 1 || !(stat.mode & 0o111)
      || stat.size < 1 || stat.size > 512 * 1024 * 1024) throw new ModelBoundaryRefusal('native_code_mode_host_artifact_changed');
    const hash = createHash('sha256'), buffer = Buffer.alloc(1024 * 1024); let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytes));
    if (hash.digest('hex') !== authenticatedCodeModeHostHash) throw new ModelBoundaryRefusal('native_code_mode_host_artifact_changed');
    return { source: AUTHENTICATED_MODEL_CODE_MODE_HOST, name: 'codex-code-mode-host' };
  } catch (error) {
    if (error instanceof ModelBoundaryRefusal) throw error;
    throw new ModelBoundaryRefusal('native_code_mode_host_unavailable');
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}

function authenticatedPilotOptions(options, nativeBinary, includeCodeModeHost = false) {
  const allowed = new Set(['workspace', 'gatewaySocket', 'privateScope', 'model', 'effort']);
  if (!options || Object.keys(options).some(key => !allowed.has(key))) throw new ModelBoundaryRefusal('pilot_option_refused');
  const { workspace, gatewaySocket, privateScope, model = 'gpt-5.3-codex', effort = 'high' } = options;
  if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model)
    || !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(effort)) throw new ModelBoundaryRefusal('model_or_effort_invalid');
  const provider = `{name="Budgeted native CLI",base_url="${MODEL_GATEWAY_URL_TOKEN}/backend-api/codex",wire_api="responses",requires_openai_auth=true,supports_websockets=false,request_max_retries=0,stream_max_retries=0}`;
  return { workspace, gatewaySocket, privateScope, command: '/opt/tools/codex',
    artifacts: [{ source: nativeBinary, name: 'codex' }, ...(includeCodeModeHost ? [codeModeHostArtifact()] : [])],
    args: ['exec', '--skip-git-repo-check', '--ephemeral', '--json', '-c', 'approval_policy="never"',
      '-c', 'default_permissions="budget_tools"',
      '-c', 'permissions.budget_tools.filesystem={":root"="read","/work"="write","/tmp"="write","/run/codex-home"="deny"}',
      '-c', 'permissions.budget_tools.network.enabled=true', '-c', 'cli_auth_credentials_store="file"',
      '-c', 'features.apps=false', '-c', 'features.plugins=false', '-c', 'web_search="disabled"',
      '-c', 'model_provider="budget_gateway"', '-c', `model_providers.budget_gateway=${provider}`,
      '-c', `model=${JSON.stringify(model)}`, '-c', `model_reasoning_effort=${JSON.stringify(effort)}`,
      '-c', 'check_for_update_on_startup=false',
      `Use an available shell tool to write exactly ${AUTHENTICATED_MODEL_RESULT} to /work/tool-proof.txt, then reply exactly ${AUTHENTICATED_MODEL_RESULT}.`],
  };
}

/** Deliberate real-auth entry point. Merely importing this module does no auth I/O. */
export function modelAuthenticatedPilotBoundarySpec(options) {
  const fixed = authenticatedPilotOptions(options, AUTHENTICATED_MODEL_NATIVE_CLI, true);
  validateStandardModelAuthMetadata();
  try {
    const native = fs.lstatSync(AUTHENTICATED_MODEL_NATIVE_CLI);
    if (!native.isFile() || !(native.mode & 0o111) || fs.realpathSync(AUTHENTICATED_MODEL_NATIVE_CLI) !== AUTHENTICATED_MODEL_NATIVE_CLI
      || createHash('sha256').update(fs.readFileSync(AUTHENTICATED_MODEL_NATIVE_CLI)).digest('hex') !== authenticatedNativeHash) {
      throw new ModelBoundaryRefusal('native_cli_artifact_changed');
    }
  } catch (error) {
    if (error instanceof ModelBoundaryRefusal) throw error;
    throw new ModelBoundaryRefusal('native_cli_unavailable');
  }
  return pinnedAuthBoundary(fixed, AUTHENTICATED_MODEL_AUTH_FILE);
}

/** Same immutable command with only the existing public synthetic fixture. */
export function modelAuthenticatedPilotBoundarySpecForTest(options, { syntheticAuthFile, nativeBinary, includeCodeModeHost = false }) {
  if (typeof includeCodeModeHost !== 'boolean') throw new Error('Synthetic companion artifact requires a boolean');
  const fixed = authenticatedPilotOptions(options, nativeBinary, includeCodeModeHost);
  validateSyntheticAuth(syntheticAuthFile, fixed.workspace, true);
  return pinnedAuthBoundary(fixed, syntheticAuthFile);
}

function boundarySpec({ workspace, gatewaySocket, privateScope, command, args = [], artifacts = [], relay = true }, authFile) {
  assertPrivateScope(privateScope);
  privateWorkspace(workspace);
  socketPath(gatewaySocket, workspace);
  if (typeof command !== 'string' || !path.isAbsolute(command) || !Array.isArray(args) || args.some(arg => typeof arg !== 'string')) throw new Error('An absolute sandbox command and string arguments are required');
  fs.accessSync('/usr/bin/bwrap', fs.constants.X_OK);
  const mounts = ['--die-with-parent', '--new-session', '--unshare-all', '--unshare-user', ...(!authFile ? ['--disable-userns'] : []), '--cap-drop', 'ALL', '--clearenv',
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
  if (authFile) {
    mounts.push('--dir', '/run/codex-home', '--ro-bind', typeof authFile === 'string' ? authFile : '/proc/self/fd/3', '/run/codex-home/auth.json');
    environment.CODEX_HOME = '/run/codex-home';
    environment.HOME = '/tmp';
  }
  for (const [key, value] of Object.entries(environment)) mounts.push('--setenv', key, value);
  if (relay) mounts.push('--ro-bind', relayFile, '/opt/bot-model-relay.mjs');
  mounts.push('--chdir', '/work', '--', ...(relay ? ['/opt/node/bin/node', '/opt/bot-model-relay.mjs', command, ...args] : [command, ...args]));
  // Auth uses one deliberate descriptor only during bwrap setup. Never preserve
  // it into the relay/CLI: bwrap closes non-standard descriptors by default.
  const stdio = ['ignore', 'pipe', 'pipe'];
  if (authFile && typeof authFile !== 'string') stdio.push(authFile.fd);
  return { command: '/usr/bin/bwrap', args: mounts, options: { cwd: '/', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio } };
}
