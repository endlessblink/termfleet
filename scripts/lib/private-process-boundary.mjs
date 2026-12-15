import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { createHash } from 'node:crypto';

const userHome = os.userInfo().homedir;
export const PRIVATE_NATIVE_CODEX_PATH = path.join(userHome, '.npm-global/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex');
const nativeCodexArtifacts = [
  [PRIVATE_NATIVE_CODEX_PATH, 'ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d'],
  [path.join(path.dirname(PRIVATE_NATIVE_CODEX_PATH), 'codex-code-mode-host'), '1800682c85429ff546b23a1aa96b5c1405fe74ac6743690d89d6dc5cfaf3b4f1'],
];
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
function ownedRoot(root) {
  const canonical=fs.realpathSync(root),actualHome=fs.realpathSync(userHome),stat=fs.lstatSync(root);
  if(canonical!==path.resolve(root)||!canonical.startsWith('/tmp/')||!stat.isDirectory()||stat.uid!==process.getuid()
      ||canonical===actualHome||actualHome.startsWith(canonical+path.sep))throw Error('Private process requires an owned disposable root.');
  return canonical;
}

function nativeCodexSnapshot(root, executable, expectedHash) {
  let source, snapshot, directory;
  try {
    if (fs.realpathSync(executable) !== executable) throw Error();
    source = fs.openSync(executable, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(source);
    if (!stat.isFile() || ![0, process.getuid()].includes(stat.uid) || stat.nlink !== 1
      || !(stat.mode & 0o111) || stat.size < 1 || stat.size > 512 * 1024 * 1024) throw Error();
    // The installed file is group-writable. Snapshot before hashing so replacing
    // or modifying its original path cannot change the executable we mount.
    directory = fs.mkdtempSync(path.join(root, '.native-codex-'));
    const filename = path.join(directory, path.basename(executable));
    fs.copyFileSync(`/proc/self/fd/${source}`, filename, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(filename, 0o500);
    snapshot = fs.openSync(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const hash = createHash('sha256'), buffer = Buffer.alloc(1024 * 1024);
    let size;
    while ((size = fs.readSync(snapshot, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, size));
    if (hash.digest('hex') !== expectedHash) throw Error();
    return { directory, filename };
  } catch {
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
    throw Error('Pinned native Codex executable is unavailable or changed.');
  } finally {
    if (snapshot !== undefined) fs.closeSync(snapshot);
    if (source !== undefined) fs.closeSync(source);
  }
}

/** Neutral harness settings: product policy belongs to each individual fixture. */
export function privateProcessEnvironment(root) {
  root=ownedRoot(root);
  const home=path.join(root,'home'),runtime=path.join(root,'runtime');
  return {PATH:'/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8',HOME:home,
    XDG_CONFIG_HOME:path.join(home,'.config'),XDG_CACHE_HOME:path.join(home,'.cache'),
    XDG_DATA_HOME:path.join(home,'.local/share'),XDG_RUNTIME_DIR:runtime,TMPDIR:root};
}

/** This checks the mount itself, rather than trusting a child environment flag. */
export function privateHomeMounted(home) {
  try {
    const root=ownedRoot(path.dirname(home));
    if(path.resolve(home)!==path.join(root,'home'))return false;
    if (fs.lstatSync(home).isSymbolicLink() || fs.realpathSync(home) !== path.resolve(home)) return false;
    const mounted = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line => line.split(' ')[4] === userHome);
    return mounted && sameFile(fs.statSync(userHome), fs.statSync(home));
  } catch { return false; }
}

/** A disposable process tree: private loopback, home, sockets, temporary files and PIDs. */
export function privateProcessSpec(command, args, { root, home = path.join(root, 'home'), env, cwd = process.cwd(), nativeCodexArtifact = false }) {
  if (typeof nativeCodexArtifact !== 'boolean') throw Error('Native Codex artifact requires an explicit boolean opt-in.');
  root = ownedRoot(root);
  // Validate containment before mkdir; an invalid destination must have no effect.
  if(path.resolve(home)!==path.join(root,'home')||(fs.existsSync(home)&&fs.lstatSync(home).isSymbolicLink()))throw Error('Private home must be the owned root home directory.');
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  home = fs.realpathSync(home);
  const actualHome = fs.realpathSync(userHome);
  if (!home.startsWith(root + path.sep) || root === actualHome || actualHome.startsWith(root + path.sep)
      || fs.statSync(root).uid !== process.getuid() || fs.statSync(home).uid !== process.getuid()) {
    throw new Error('Private process requires an owned disposable root and home.');
  }
  fs.accessSync('/usr/bin/bwrap', fs.constants.X_OK); // Missing confinement fails closed.
  const mounts = ['--die-with-parent', '--unshare-net', '--unshare-pid', '--ro-bind', '/', '/',
    '--tmpfs', '/tmp', '--tmpfs', '/run', '--bind', root, root];
  if(cwd.startsWith('/tmp/') && !cwd.startsWith(root+path.sep) && cwd!==root)mounts.push('--ro-bind',cwd,cwd);
  for (const target of new Set([actualHome, userHome])) mounts.push('--bind', home, target);
  // The running Node distribution is also an installed executable artifact.
  const nodeRuntime = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  if (nodeRuntime.startsWith(actualHome + path.sep) || nodeRuntime.startsWith(userHome + path.sep)) {
    mounts.push('--ro-bind', nodeRuntime, nodeRuntime);
  }
  // Browser executables are installed artifacts, never authentication or session data.
  const browsers = path.join(actualHome, '.cache', 'ms-playwright');
  if (fs.existsSync(browsers)) {
    for (const target of new Set([path.join(userHome, '.cache', 'ms-playwright'), path.join(home, '.cache', 'ms-playwright')])) mounts.push('--ro-bind', browsers, target);
    // Keep executable discovery stable across nested disposable HOME aliases.
    env={...env,PLAYWRIGHT_BROWSERS_PATH:path.join(userHome,'.cache','ms-playwright')};
  }
  if (nativeCodexArtifact) {
    const snapshots = [];
    try {
      for (const [executable, hash] of nativeCodexArtifacts) {
        const artifact = nativeCodexSnapshot(root, executable, hash);
        snapshots.push(artifact);
        mounts.push('--ro-bind', artifact.filename, executable,
          // Hide every writable source alias in the disposable test root.
          '--tmpfs', artifact.directory);
      }
    } catch (error) {
      for (const artifact of snapshots) fs.rmSync(artifact.directory, {recursive:true,force:true});
      throw error;
    }
  }
  // /dev/fuse lets a test make its own stand-in drive that stops answering (S2.164 proof), only inside a private
  // namespace of its own; it opens no host path and the network stays cut.
  mounts.push('--proc', '/proc', '--dev', '/dev', '--dev-bind-try', '/dev/fuse', '/dev/fuse', '--chdir', cwd, '--', command, ...args);
  return { command: '/usr/bin/bwrap', args: mounts, options: { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] } };
}

/** Re-enter a complete CLI harness before it creates any bridge or browser. */
export function enterPrivateHarness(prefix) {
  const inheritedRoot = process.env.TF_PRIVATE_PROCESS_ROOT;
  if (inheritedRoot && privateHomeMounted(path.join(inheritedRoot, 'home'))) return inheritedRoot;
  const root = inheritedRoot || fs.mkdtempSync(path.join('/tmp', prefix));
  const home = path.join(root, 'home');
  const env = {...privateProcessEnvironment(root),TF_PRIVATE_TMP:root,TF_PRIVATE_PROCESS_ROOT:root};
  for (const key of ['TC_TEST_SOURCE_ROOT', 'TF_PRIVATE_CHROMIUM_EXECUTABLE', 'TF_PRIVATE_CHECK_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const spec = privateProcessSpec(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { root, home, env });
  try {
    const result = spawnSync(spec.command, spec.args, spec.options);
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return null;
  } finally { if(!inheritedRoot)fs.rmSync(root, { recursive: true, force: true }); }
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url) && process.argv[2]==='--release-smoke') {
  const [, , , dest,root]=process.argv;
  if(!privateHomeMounted(path.join(root,'home')))throw Error('Private smoke requires its mounted disposable home.');
  // Finish loading this shared module before the release module imports it again.
  setImmediate(async()=>{try {
    const {smokeInsideBoundary}=await import('../tf-release.mjs');
    await smokeInsideBoundary(dest,root);
  } catch(error) { console.error(error.message);process.exitCode=1; }});
}
