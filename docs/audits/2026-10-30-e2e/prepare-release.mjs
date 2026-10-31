#!/usr/bin/env node
// Prepare source only. This program never starts, signals, configures or deploys a service.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const source = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
const sha256 = value => createHash('sha256').update(value).digest('hex');
const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
const inside = (root, target) => target !== root && target.startsWith(root + path.sep);
const fail = message => { throw new Error(message); };

function options(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--destination', '--bridge-pid'].includes(argv[i]) || !argv[i + 1] || out[argv[i]]) fail('Use --destination <new absolute directory> --bridge-pid <verified loaded PID>.');
    out[argv[i]] = argv[i + 1];
  }
  if (!out['--destination'] || !/^[1-9]\d*$/.test(out['--bridge-pid'] || '')) fail('An explicit destination and verified bridge PID are required.');
  return out;
}

function regular(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail(`Expected a regular file: ${file}`);
  return stat;
}

function moduleGraph(serverBytes, read) {
  const match = serverBytes.toString('utf8').match(/source_sha256:[\s\S]*?\.update\(\[([\s\S]*?)\]\.map\(name => fs\.readFileSync/);
  if (!match) fail('Cannot identify the exact runtime source digest expression.');
  const names = [...match[1].matchAll(/'([^']+)'/g)].map(item => item[1]);
  if (!names.length || match[1].replace(/'[^']*'/g, '').replace(/[\s,]/g, '')) fail('Runtime digest list has an unsupported expression.');
  const files = names.map(name => path.posix.normalize(path.posix.join('termcontrol/bridge', name)));
  if (files.some(file => file.startsWith('../') || path.isAbsolute(file))) fail('Runtime graph escapes the source snapshot.');
  return { files, source_sha256: sha256(files.map(file => read(file).toString('utf8')).join('\n')) };
}

function loadedDatabase(canonical, pid) {
  const directory = fs.realpathSync(path.join(canonical, 'termcontrol/data'));
  const database = path.join(directory, 'agent_events.db');
  const stat = regular(database);
  const descriptors = fs.readdirSync(`/proc/${pid}/fd`).filter(name => /^\d+$/.test(name));
  const matches = descriptors.filter(fd => {
    try {
      const file = `/proc/${pid}/fd/${fd}`;
      if (fs.readlinkSync(file) !== database) return false;
      const observed = fs.statSync(file);
      return observed.dev === stat.dev && observed.ino === stat.ino;
    } catch { return false; }
  });
  if (!matches.length) fail('Verified bridge PID does not hold the canonical agent_events.db; no stage was created.');
  return { directory, database, pid, descriptors: matches.sort(), device: String(stat.dev), inode: String(stat.ino) };
}

function dependencies(canonical, snapshot) {
  const directory = fs.realpathSync(path.join(canonical, 'node_modules'));
  if (directory !== path.join(canonical, 'node_modules')) fail('Canonical node_modules must be a real directory, not an unreviewed external link.');
  const lockBytes = snapshot.get('package-lock.json');
  if (!lockBytes || sha256(fs.readFileSync(path.join(canonical, 'package-lock.json'))) !== sha256(lockBytes)) fail('Canonical dependencies and candidate lockfile do not share an exact lockfile.');
  const lock = JSON.parse(lockBytes);
  if (!lock.packages) fail('A package-lock packages map is required.');
  const packages = [], native = [], missingOptional = [];
  for (const [relative, entry] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b))) {
    if (!relative) continue;
    if (!relative.startsWith('node_modules/') || relative.split('/').includes('..') || entry.link) fail('Unsupported dependency lock path or linked package.');
    const folder = path.join(canonical, relative), manifest = path.join(folder, 'package.json');
    if (!fs.existsSync(manifest)) {
      if (entry.optional) { missingOptional.push(relative); continue; }
      fail(`Required installed dependency is missing: ${relative}`);
    }
    regular(manifest);
    if (!inside(directory, fs.realpathSync(manifest))) fail('Dependency manifest escapes canonical node_modules.');
    const bytes = fs.readFileSync(manifest), installed = JSON.parse(bytes);
    if (entry.version !== installed.version) fail(`Installed dependency differs from candidate lock: ${relative}`);
    packages.push({ path: relative + '/package.json', name: installed.name, version: installed.version, sha256: sha256(bytes) });
    const walk = current => {
      for (const item of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (item.name === 'node_modules') continue; // Nested packages have their own lock entries.
        const file = path.join(current, item.name);
        if (item.isSymbolicLink()) {
          if (item.name.endsWith('.node')) fail('Native binding symlinks are unsupported.');
          continue;
        }
        if (item.isDirectory()) walk(file);
        else if (item.isFile() && item.name.endsWith('.node')) native.push({ path: path.relative(canonical, file), size: fs.statSync(file).size, sha256: sha256(fs.readFileSync(file)) });
      }
    };
    walk(folder);
  }
  // Match the installed v13 loader's platform/architecture/libc choice, not the
  // retired node-gyp filename or an arbitrary binary from another platform.
  const loaderFile = path.join(directory, 'better-sqlite3/lib/binding.js');
  regular(loaderFile);
  const loaderBytes = fs.readFileSync(loaderFile);
  const loader = createRequire(import.meta.url)(loaderFile);
  if (typeof loader.getPrebuildPath !== 'function') fail('Unsupported SQLite loader: explicit prebuild selection is unavailable.');
  const libc = process.platform === 'linux' ? (process.report.getReport().header.glibcVersionRuntime ? 'glibc' : 'musl') : null;
  const target = `${libc === 'musl' ? 'linuxmusl' : process.platform}-${process.arch}`;
  const expectedBinding = path.join(directory, 'better-sqlite3/prebuilds', `${target}.node`);
  const selectedBinding = loader.getPrebuildPath(); // Selection only; never loads the native addon or opens a database.
  if (selectedBinding !== expectedBinding || sha256(fs.readFileSync(loaderFile)) !== sha256(loaderBytes)) fail('SQLite loader did not select the exact current platform/architecture/libc prebuild.');
  regular(selectedBinding);
  const selectedNative = native.find(item => item.path === path.relative(canonical, selectedBinding));
  if (!selectedNative || selectedNative.sha256 !== sha256(fs.readFileSync(selectedBinding))) fail('The selected SQLite native binding is missing or changed.');
  return { directory, lock_sha256: sha256(lockBytes), packages, native: native.sort((a, b) => a.path.localeCompare(b.path)), missing_optional: missingOptional,
    sqlite_binding: { platform: process.platform, architecture: process.arch, libc, target, ...selectedNative,
      loader: { path: path.relative(canonical, loaderFile), sha256: sha256(loaderBytes) } },
    limitation: 'External dependency directory is shared, not frozen; hashes must be rechecked before deployment.' };
}

function prepare(argv) {
  const args = options(argv);
  const common = fs.realpathSync(path.resolve(source, git('rev-parse', '--git-common-dir')));
  const canonical = path.dirname(common);
  if (!inside(path.join(canonical, '.worktrees'), source)) fail('Run this builder from the isolated candidate worktree only.');
  const destination = args['--destination'];
  if (!path.isAbsolute(destination) || path.resolve(destination) !== destination) fail('Destination must be a normalized absolute path.');
  const allowed = [path.join(os.homedir(), '.cache/termfleet/releases'), path.join(canonical, '.worktrees')];
  if (!allowed.some(root => inside(root, destination)) || inside(source, destination) || destination === source) fail('Destination must be outside the candidate, below the release cache or canonical .worktrees.');
  if (fs.existsSync(destination)) fail('Destination already exists; it will never be overwritten.');
  // Reject symlink ancestors before creating anything.
  let ancestor = path.dirname(destination);
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  if (fs.realpathSync(ancestor) !== ancestor) fail('Destination ancestors contain a symlink.');
  const head = git('rev-parse', 'HEAD');
  const tracked = git('ls-files', '-z').split('\0').filter(Boolean).sort();
  const selected = tracked.filter(file => file === 'package.json' || file === 'package-lock.json'
    || /^(termcontrol\/(bridge|app|skills)\/|scripts\/|shared\/|\.agents\/skills\/)/.test(file))
    .filter(file => !file.split('/').some(part => part === '__pycache__' || part === 'node_modules') && !file.endsWith('.pyc'));
  const privatePath = /(^|\/)(?:\.env(?:\..*)?|credentials?[^/]*|authorization[^/]*|secrets?[^/]*|data|uploads|transcripts?|sessions)(\/|$)/i;
  const snapshot = new Map(), rows = [], importEdges = [];
  const trackedSet = new Set(tracked);
  // Use the already installed compiler's syntax tree, so quoted examples in
  // tests/comments are not mistaken for imports. This does not execute source.
  const ts = createRequire(path.join(canonical, 'package.json'))('typescript');
  const capture = file => {
    if (privatePath.test(file)) fail(`A selected path resembles private runtime data: ${file}`);
    const full = path.join(source, file), stat = regular(full), bytes = fs.readFileSync(full);
    snapshot.set(file, bytes);
    rows.push({ path: file, size: bytes.length, sha256: sha256(bytes), mode: stat.mode & 0o111 ? '0555' : '0444' });
  };
  const resolveImport = (from, specifier) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
    if (target.startsWith('../') || path.isAbsolute(target)) fail(`Relative import escapes the snapshot: ${from}`);
    const candidates = [target];
    // TS sources use extensionless imports; runtime .mjs imports must resolve
    // exactly, rather than accepting a similarly named source by accident.
    if (!path.posix.extname(target)) candidates.push(...['.mjs', '.js', '.ts', '.tsx', '.json', '/index.mjs', '/index.js', '/index.ts', '/index.tsx'].map(suffix => target + suffix));
    const resolved = candidates.find(candidate => trackedSet.has(candidate));
    if (!resolved) fail(`Static relative import is not a tracked source file: ${from} -> ${specifier}`);
    return resolved;
  };
  for (const file of selected) capture(file);
  // Grow only the exact tracked relative-import closure of selected source.
  // This includes shared runtime helpers without copying arbitrary directories.
  for (let index = 0; index < rows.length; index++) {
    const file = rows[index].path;
    if (!/\.(?:mjs|cjs|js|jsx|ts|tsx|mts|cts)$/.test(file)) continue;
    const parsed = ts.createSourceFile(file, snapshot.get(file).toString('utf8'), ts.ScriptTarget.Latest, true, ts.getScriptKindFromFileName(file));
    const visit = node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        if (specifier.startsWith('.')) {
          const resolved = resolveImport(file, specifier);
          importEdges.push({ from: file, specifier, to: resolved });
          if (!snapshot.has(resolved)) capture(resolved);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed);
  }
  rows.sort((a, b) => a.path.localeCompare(b.path));
  importEdges.sort((a, b) => `${a.from}\0${a.specifier}`.localeCompare(`${b.from}\0${b.specifier}`));
  const graph = moduleGraph(snapshot.get('termcontrol/bridge/server.mjs'), file => snapshot.get(file) ?? fail(`Runtime module is not tracked/selected: ${file}`));
  const database = loadedDatabase(canonical, Number(args['--bridge-pid']));
  const deps = dependencies(canonical, snapshot);
  const changed = git('diff', 'HEAD', '--name-only', '-z').split('\0').filter(Boolean).sort();
  const uiFiles = rows.filter(row => row.path.startsWith('termcontrol/app/'));
  const uiDifferences = uiFiles.filter(row => {
    try { return sha256(fs.readFileSync(path.join(canonical, row.path))) !== row.sha256; } catch { return true; }
  }).map(row => row.path);
  // Snapshot includes current tracked candidate changes, never canonical dirty source.
  for (const row of rows) if (sha256(fs.readFileSync(path.join(source, row.path))) !== row.sha256) fail('Candidate changed during capture; run again with a new destination.');
  if (git('rev-parse', 'HEAD') !== head) fail('Candidate HEAD changed during capture.');
  const manifest = { version: 1, kind: 'prepare-only-source-release', source, canonical, head, files: rows,
    static_relative_imports: { all_resolved: true, edges: importEdges },
    candidate_changed_tracked: changed, runtime: graph, dependencies: deps, database_link: database,
    ui: { source: 'isolated candidate baseline', differences_from_current_canonical: uiDifferences,
      note: 'This snapshot does not import canonical dirty UI. A separately reviewed TC_APP_DIR can preserve the currently served UI at deployment.' },
    exclusions: ['untracked files', 'private runtime data', 'environment/credential files', 'canonical dirty runtime source'],
    deployment_performed: false };
  const manifestBytes = JSON.stringify(manifest, null, 2) + '\n';
  fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
  fs.mkdirSync(destination, { mode: 0o700 }); // exclusive mkdir; never reuse a stage
  const directories = new Set();
  for (const row of rows) {
    const target = path.join(destination, row.path);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    let directory = path.dirname(target);
    while (directory !== destination) { directories.add(directory); directory = path.dirname(directory); }
    const fd = fs.openSync(target, 'wx', Number.parseInt(row.mode, 8));
    try { fs.writeFileSync(fd, snapshot.get(row.path)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  fs.symlinkSync(deps.directory, path.join(destination, 'node_modules'), 'dir');
  fs.symlinkSync(database.directory, path.join(destination, 'termcontrol/data'), 'dir');
  const manifestFd = fs.openSync(path.join(destination, 'release-manifest.json'), 'wx', 0o444);
  try { fs.writeFileSync(manifestFd, manifestBytes); fs.fsyncSync(manifestFd); } finally { fs.closeSync(manifestFd); }
  for (const row of rows) if (sha256(fs.readFileSync(path.join(destination, row.path))) !== row.sha256) fail('Staged file failed exact read-back.');
  for (const edge of importEdges) if (!fs.statSync(path.join(destination, edge.to)).isFile()) fail('Staged static import target is missing.');
  const stagedGraph = moduleGraph(fs.readFileSync(path.join(destination, 'termcontrol/bridge/server.mjs')), file => fs.readFileSync(path.join(destination, file)));
  if (JSON.stringify(stagedGraph) !== JSON.stringify(graph)) fail('Staged runtime graph differs from the candidate.');
  for (const directory of [...directories].sort((a, b) => b.length - a.length)) {
    const fd = fs.openSync(directory, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.chmodSync(directory, 0o555);
  }
  const rootFd = fs.openSync(destination, 'r');
  try { fs.fsyncSync(rootFd); } finally { fs.closeSync(rootFd); }
  console.log(JSON.stringify({ prepared: true, deployment_performed: false, destination,
    manifest_sha256: sha256(manifestBytes), source_sha256: graph.source_sha256, runtime_graph_matches: true,
    files: rows.length, packages: deps.packages.length, native_bindings: deps.native.length,
    ui_differences_from_current_canonical: uiDifferences,
    limitation: deps.limitation }, null, 2));
}

try { prepare(process.argv.slice(2)); }
catch (error) { console.error(`Preparation stopped: ${error.message}`); process.exitCode = 1; }
