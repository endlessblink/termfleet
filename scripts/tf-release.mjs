#!/usr/bin/env node
// One step to ship TermControl, one step to undo it.
//
//   node scripts/tf-release.mjs status            what runs now, and what an undo would restore
//   node scripts/tf-release.mjs build             make a release folder from this checkout's HEAD (clean tree only)
//   node scripts/tf-release.mjs ship [--yes]      build, smoke-check privately, switch the service, verify; undo by itself on failure
//   node scripts/tf-release.mjs rollback [--yes]  switch back to the release that ran before the last ship
//
// Live state that a ship changes, all recorded in history before it changes:
//   - the systemd drop-in that names the release the bridge runs from
//   - ~/.local/bin commands that point into a release folder
// No AI provider is ever launched: the smoke check runs the bridge with stand-in brains.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateCheckDecision } from './lib/private-check-gate.mjs';
import { fixProofDecision } from './lib/fix-proof.mjs';
import { privateBridgeEnvironment } from './lib/private-bridge-environment.mjs';
import { foldBotState } from '../termcontrol/bridge/bot-stores.mjs';
import { moveToFile } from '../termcontrol/bridge/chat-record.mjs';
import { STORE_FILE } from '../termcontrol/bridge/chat-store.mjs';
import { privateProcessSpec,privateHomeMounted } from './lib/private-process-boundary.mjs';
import { RELEASE_PARTS, assertReleaseImports } from './lib/release-imports.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const home = os.homedir();
const releases = process.env.TF_RELEASES_DIR || path.join(home, '.cache/termfleet/releases');
const historyDir = path.join(releases, '.history');
const dropIn = process.env.TF_DROPIN || path.join(home, '.config/systemd/user/termcontrol.service.d/zzz-request-workflow-20261030.conf');
const binDir = process.env.TF_BIN_DIR || path.join(home, '.local/bin');
const unit = 'termcontrol.service';
const livePort = Number(process.env.TF_LIVE_PORT || 7810);
function sharedLinks() {
  // Source location is not mutable runtime authority. Keep the existing store
  // when an exact source revision is built from another clean checkout.
  const live = currentRelease();
  if (!live) throw Error('Existing live release data authority is unavailable; nothing was built.');
  const data = fs.realpathSync(path.join(live, 'termcontrol/data'));
  if (!fs.statSync(data).isDirectory()) throw Error('Existing live release data is not a directory; nothing was built.');
  const nodeModules = fs.existsSync(path.join(repo, 'node_modules')) ? fs.realpathSync(path.join(repo, 'node_modules')) : path.join(repo, 'node_modules');
  return { node_modules: nodeModules, 'termcontrol/data': data };
}
const parts = RELEASE_PARTS;

const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const say = (line) => process.stdout.write(`${line}\n`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The release folder the drop-in currently names. */
export function currentRelease(text = fs.readFileSync(dropIn, 'utf8')) {
  const m = text.match(/(\S+?)\/termcontrol\/bridge\/server\.mjs/);
  return m ? m[1] : null;
}

/** Commands in binDir that point into some release folder. */
function releaseLinks() {
  const out = {};
  for (const name of fs.readdirSync(binDir)) {
    const p = path.join(binDir, name);
    try { if (!fs.lstatSync(p).isSymbolicLink()) continue; } catch { continue; }
    const target = fs.readlinkSync(p);
    if (target.startsWith(releases + '/')) out[name] = target;
  }
  return out;
}

function build() {
  if (git('status', '--porcelain', '--untracked-files=no', '--', ...parts)) throw new Error('Uncommitted changes in shipped folders; commit first so the release equals a commit.');
  const links = sharedLinks();
  const sha = git('rev-parse', '--short=10', 'HEAD');
  const dest = path.join(releases, `unify-${sha}`);
  const files = git('ls-tree', '-r', '--name-only', 'HEAD', '--', ...parts).split('\n').filter(Boolean);
  if (fs.existsSync(dest)) {
    if (fs.realpathSync(path.join(dest, 'termcontrol/data')) !== links['termcontrol/data']) throw Error('Built release data differs from the existing live store; nothing was switched.');
    assertReleaseImports(dest, files);
    say(`Release already built: ${dest}`); return dest;
  }
  const tmp = `${dest}.partial-${process.pid}`;
  fs.mkdirSync(tmp, { recursive: true });
  try {
  const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', 'HEAD', ...parts], { maxBuffer: 1024 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', tmp], { input: tar });
  for (const [link, target] of Object.entries(links)) {
    const p = path.join(tmp, link);
    fs.rmSync(p, { recursive: true, force: true });
    fs.symlinkSync(target, p);
  }
  fs.writeFileSync(path.join(tmp, 'release-info.json'), JSON.stringify({ commit: git('rev-parse', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), builtAt: new Date().toISOString() }, null, 1));
  assertReleaseImports(tmp, files);
  fs.renameSync(tmp, dest);
  } catch (error) { fs.rmSync(tmp, { recursive: true, force: true }); throw error; }
  execFileSync('chmod', ['-R', 'a-w', dest]);
  say(`Built ${dest}`);
  return dest;
}

const get = (port, p = '/login') => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port, path: p, timeout: 3000 }, (res) => { res.resume(); resolve(res.statusCode); });
  req.on('error', () => resolve(0)); req.on('timeout', () => { req.destroy(); resolve(0); });
});

/** Starts the release's bridge privately (own config, stand-in brains) and checks it answers. */
async function smoke(dest) {
  for (const f of ['termcontrol/bridge/server.mjs', 'termcontrol/bridge/bots.mjs', 'scripts/termfleet-asks.mjs', 'scripts/termfleet-team.mjs']) execFileSync(process.execPath, ['--check', path.join(dest, f)]);
  const tmp = fs.mkdtempSync('/tmp/tf-release-smoke-');
  let artifactRoot;
  try {
    // Installed artifacts may live below the OS home that confinement replaces.
    // Stage their exact bytes and symlinks, never rebuild or expose the host home.
    // The existing boundary mounts this separate artifact cwd read-only.
    if(fs.existsSync(path.join(dest,'release-info.json'))) {
      artifactRoot=fs.mkdtempSync('/tmp/tf-smoke-artifact-');
      const staged=path.join(artifactRoot,'release');
      fs.cpSync(dest,staged,{recursive:true,dereference:false,verbatimSymlinks:true,errorOnExist:true,force:false});
      dest=staged;
    }
    const env=privateBridgeEnvironment(tmp,{port:0});
    const spec=privateProcessSpec(process.execPath,[path.join(dest,'scripts/lib/private-process-boundary.mjs'),'--release-smoke',dest,tmp],{root:tmp,env,cwd:dest});
    const child=spawn(spec.command,spec.args,{...spec.options,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>code===0?resolve():reject(Error(`Private smoke failed (${signal||code}); nothing was switched.`)));});
    return true;
  } finally {
    if(artifactRoot) {
      const staged=path.join(artifactRoot,'release');
      if(fs.existsSync(staged))execFileSync('chmod',['-R','u+w',staged]);
      fs.rmSync(artifactRoot,{recursive:true,force:true});
    }
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}

export async function smokeInsideBoundary(dest,tmp) {
  if(!privateHomeMounted(path.join(tmp,'home')))throw Error('Smoke requires its exact mounted private home.');
  const port = 8600 + Math.floor(Math.random() * 300);
  const env = { ...privateBridgeEnvironment(tmp, { port }), TC_APP_DIR: path.join(dest, 'termcontrol/app') };
  const child = spawn(process.execPath, [path.join(dest, 'termcontrol/bridge/server.mjs')], { env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { if (await get(port) === 200) return true; await wait(250); }
    throw new Error('The release did not answer in a private smoke check; nothing was switched.');
  } finally {
    if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGKILL');});
  }
}

function record(note) {
  fs.mkdirSync(historyDir, { recursive: true });
  const entry = { at: new Date().toISOString(), note, dropIn: fs.readFileSync(dropIn, 'utf8'), links: releaseLinks() };
  const file = path.join(historyDir, `${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(entry, null, 1));
  return file;
}

/**
 * S2.24: a release from before the separate bot stores reads only bot.json. Before switching back to one, stop the
 * service and put every bot's stores back into its bot.json, so no helper event or waiting message is left behind.
 */
// A private or test run (its own releases folder or service settings) touches bot state only in a folder it names itself, never the live one.
const liveBotsDir = () => process.env.TF_BOTS_DIR || (process.env.TF_RELEASES_DIR || process.env.TF_DROPIN ? null : path.join(process.env.TC_CONFIG_DIR || path.join(home, '.config/termcontrol'), 'bots'));
export function foldForOlderRelease(target, { botsDir = liveBotsDir(), stop = () => execFileSync('systemctl', ['--user', 'stop', unit], { timeout: 180000 }) } = {}) {
  if (!botsDir || !target || fs.existsSync(path.join(target, 'termcontrol/bridge/bot-stores.mjs'))) return 0;
  stop();
  let folded = 0;
  for (const root of [botsDir, path.join(botsDir, 'archived')]) {
    let ids = [];
    try { ids = fs.readdirSync(root).filter((d) => /^[0-9a-f]{12}$/.test(d)); } catch { continue; }
    for (const id of ids) {
      try { if (foldBotState(path.join(root, id))) folded++; }
      catch (error) { if (error?.code !== 'ENOENT') say(`WARNING: could not put the saved state of bot ${id} back into one file (${error.message}); its store files are kept, check it after the switch.`); }
    }
  }
  if (folded) say(`Put the saved state of ${folded} bot(s) back into one file for the older release.`);
  return folded;
}

/**
 * A release from before the chat store reads only chat.jsonl; a bot on the record would look empty there and start a
 * second, separate chat. Its whole chat goes back into the file first. If that fails, the switch is refused: no words are left behind.
 */
export function returnChatsForOlderRelease(target, { botsDir = liveBotsDir() } = {}) {
  if (!botsDir || !target || fs.existsSync(path.join(target, 'termcontrol/bridge/chat-store.mjs'))) return 0;
  let returned = 0;
  for (const root of [botsDir, path.join(botsDir, 'archived')]) {
    let ids = [];
    try { ids = fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, STORE_FILE))); } catch { continue; }
    for (const id of ids) {
      try { if (!moveToFile(path.join(root, id)).already) returned++; }
      catch (error) { throw new Error(`Refused: the chat of bot ${id} could not be put back into its file (${error.message}), and the older release cannot read it. Nothing was switched.`); }
    }
  }
  if (returned) say(`Put the chat of ${returned} bot(s) back into the file the older release reads.`);
  return returned;
}

function apply(release, links) {
  const text = fs.readFileSync(dropIn, 'utf8');
  const from = currentRelease(text);
  if (!from) throw new Error('Could not find the release in the service settings; nothing was changed.');
  fs.writeFileSync(`${dropIn}.tmp`, text.split(from).join(release));
  fs.renameSync(`${dropIn}.tmp`, dropIn);
  for (const [name, target] of Object.entries(links)) {
    const p = path.join(binDir, name);
    fs.rmSync(`${p}.tf-new`, { force: true });
    fs.symlinkSync(target, `${p}.tf-new`);
    fs.renameSync(`${p}.tf-new`, p);
  }
  execFileSync('systemctl', ['--user', 'daemon-reload']);
  try {
    execFileSync('systemctl', ['--user', 'restart', unit], { timeout: 180000 });
  } catch (firstError) {
    // TF-238 (S2.121): retry once if the first restart raced the old bridge exiting, never skipping the health check.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
    execFileSync('systemctl', ['--user', 'restart', unit], { timeout: 180000 });
  }
}

async function healthy() {
  for (let i = 0; i < 60; i++) {
    let active = '';
    try { active = execFileSync('systemctl', ['--user', 'is-active', unit], { encoding: 'utf8' }).trim(); } catch { active = 'failed'; }
    if (active === 'active' && await get(livePort) === 200) return true;
    await wait(500);
  }
  return false;
}

const retarget = (links, release) => Object.fromEntries(Object.entries(links).map(([name, target]) => {
  const rel = target.slice(releases.length + 1).split('/').slice(1).join('/');
  return [name, path.join(release, rel)];
}));

async function ship(yes) {
  {
    // D97: protected changes need a recorded private end-to-end check on this exact commit.
    const liveSha = path.basename(currentRelease() || '').replace(/^unify-/, '');
    let changed = [];
    try {
      if (!liveSha) throw new Error('no live release revision');
      changed = git('diff', '--name-only', liveSha, 'HEAD').split('\n').filter(Boolean);
    } catch { say('Refused: cannot resolve the live revision and changed files required for release proof.'); process.exitCode = 5; return; }
    const decision = privateCheckDecision({ changedFiles: changed, headSha: git('rev-parse', 'HEAD') });
    // D101: a code change ships only with a regression test that failed on the live version and passes on this one.
    const proof = fixProofDecision({ changedFiles: changed, headSha: git('rev-parse', 'HEAD'), liveSha, repo });
    if (!proof.ok) { say(`Refused (D101): this change touches ${proof.files.slice(0, 6).join(', ')}. Prove it fixes the failure first: node scripts/verify-fix.mjs <regression test file> (the test must fail on the live version and pass now).`); process.exitCode = 5; return; }
    if (!decision.ok) { say(`Refused (D97): this change touches ${decision.files.join(', ')}. Run the private end-to-end check first: node scripts/private-check.mjs`); process.exitCode = 4; return; }
  }
  const dest = build();
  await smoke(dest);
  say('Private smoke check passed.');
  const from = currentRelease();
  if (from === dest) { say('Already live.'); return; }
  if (!yes) { say(`Would switch ${from} -> ${dest}. Run again with --yes.`); return; }
  const saved = record(`before shipping ${path.basename(dest)}`);
  try {
    apply(dest, retarget(releaseLinks(), dest));
  } catch (restartError) {
    say(`Restart reported an error (${restartError.message || restartError}); running health check before deciding.`);
  }
  if (await healthy()) {
    say(`Live: ${dest}\nUndo: node scripts/tf-release.mjs rollback --yes (restores ${path.basename(from)})`);
    // D101: an advisory second-model review runs detached after the ship; it never delays or blocks anything. Off: TERMFLEET_FIX_REVIEW=off or ~/.config/termfleet/fix-review.off
    try { spawn(process.execPath, [path.join(repo, 'scripts/review-fix.mjs'), git('rev-parse', 'HEAD')], { detached: true, stdio: 'ignore', env: { ...process.env, TF_LIVE_BEFORE: path.basename(from || '').replace(/^unify-/, '') } }).unref(); } catch { /* advisory only */ }
    return;
  }
  say('The live service did not come back healthy; undoing.');
  const prev = JSON.parse(fs.readFileSync(saved, 'utf8'));
  returnChatsForOlderRelease(currentRelease(prev.dropIn));
  foldForOlderRelease(currentRelease(prev.dropIn));
  apply(currentRelease(prev.dropIn), prev.links);
  throw new Error(await healthy() ? 'Ship failed and was undone; the previous release is live again.' : 'Ship failed AND the undo did not come back healthy - check the service now.');
}

async function rollback(yes) {
  const entries = fs.existsSync(historyDir) ? fs.readdirSync(historyDir).filter((f) => f.endsWith('.json')).sort() : [];
  if (!entries.length) throw new Error('No earlier release recorded.');
  const prev = JSON.parse(fs.readFileSync(path.join(historyDir, entries.at(-1)), 'utf8'));
  const target = currentRelease(prev.dropIn);
  if (!yes) { say(`Would switch back to ${target}. Run again with --yes.`); return; }
  record(`before rolling back to ${path.basename(target)}`);
  returnChatsForOlderRelease(target);
  foldForOlderRelease(target);
  apply(target, prev.links);
  say(await healthy() ? `Rolled back: ${target} is live.` : 'Rolled back, but the service is not healthy - check it now.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [cmd, flag] = process.argv.slice(2);
  const yes = flag === '--yes';
  try {
    if (cmd === 'status') {
      say(`Live release: ${currentRelease()}`);
      for (const [n, t] of Object.entries(releaseLinks())) say(`  ${n} -> ${t}`);
    } else if (cmd === 'build') build();
    else if (cmd === 'ship') await ship(yes);
    else if (cmd === 'rollback') await rollback(yes);
    else { say('Usage: tf-release.mjs status|build|ship [--yes]|rollback [--yes]'); process.exitCode = 2; }
  } catch (error) { say(String(error.message || error)); process.exitCode = 1; }
}
