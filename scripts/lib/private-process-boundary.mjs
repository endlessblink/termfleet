import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {fileURLToPath} from 'node:url';

const userHome = os.userInfo().homedir;
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
function ownedRoot(root) {
  const canonical=fs.realpathSync(root),actualHome=fs.realpathSync(userHome),stat=fs.lstatSync(root);
  if(canonical!==path.resolve(root)||!canonical.startsWith('/tmp/')||!stat.isDirectory()||stat.uid!==process.getuid()
      ||canonical===actualHome||actualHome.startsWith(canonical+path.sep))throw Error('Private process requires an owned disposable root.');
  return canonical;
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
export function privateProcessSpec(command, args, { root, home = path.join(root, 'home'), env, cwd = process.cwd() }) {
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
  mounts.push('--proc', '/proc', '--dev', '/dev', '--chdir', cwd, '--', command, ...args);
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
