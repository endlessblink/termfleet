#!/usr/bin/env node
// S2.8 (D90): small live checks of what is running in production, with no AI call and nothing sent to anyone.
// Run: node scripts/small-checks.mjs   (prints PASS/FAIL lines; exit 1 on any FAIL)
import { readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const home = homedir();
const checks = [];
const check = (name, fn) => checks.push({ name, fn });
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));

check('the live release is the newest built one', () => {
  const dir = path.join(home, '.cache/termfleet/releases');
  const status = execFileSync('node', ['scripts/tf-release.mjs', 'status'], { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  const live = path.basename(status.match(/Live release: (\S+)/)?.[1] || '');
  const newest = readdirSync(dir).filter((n) => n.startsWith('unify-')).map((n) => ({ n, t: statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)[0].n;
  return live === newest ? `live ${newest}` : `live ${live} but newest is ${newest}`;
});
check('TermControl answers on its port', async () => {
  const r = await fetch('http://127.0.0.1:7810/api/trial-chat/state', { redirect: 'manual' });
  return r.status === 401 || r.status === 200 ? `HTTP ${r.status} (alive, sign-in required)` : `HTTP ${r.status}`;
});
check('Claude usage reading is fresh (under 30 minutes)', () => {
  const u = json(path.join(home, '.local/share/terminal-workspace/usage/claude.json'));
  const age = Math.round((Date.now() - u.observedAt) / 60000);
  return age <= 30 ? `${age} min old (${u.source || 'status line'})` : `${age} min old: reading is stale`;
});
check('Claude is not held back without a real 85% window', async () => {
  const { createProviderLaunchPolicy } = await import('./lib/provider-launch-policy.mjs');
  try { const r = createProviderLaunchPolicy().assertProviderLaunch('claude', { surface: 'small-checks' }); return `allowed (${r.via || r.usage})`; }
  catch (e) { return `held: ${e.reason}`; }
});
check('no backup banner is showing a made-up reset time', () => {
  let h = {}; try { h = json(path.join(home, '.config/termcontrol/bots/provider-state.json')).limits || {}; } catch { try { h = json(path.join(home, '.config/termcontrol/bots/provider-health.json')); } catch { h = {}; } }
  const bad = Object.entries(h).filter(([, v]) => /launch guard/i.test(v.text || '') && v.kind !== 'launch-guard');
  return bad.length ? `unmarked: ${bad.map(([k]) => k)}` : 'ok';
});
check('plan driver is installed', () => {
  const s = readFileSync(path.join(home, '.claude/settings.json'), 'utf8');
  return s.includes('termfleet-plan-continue.mjs') ? 'installed' : 'missing';
});
check('no-patch gate and fix proof are installed', () => {
  const s = readFileSync(path.join(home, '.claude/settings.json'), 'utf8');
  return s.includes('termfleet-no-patch-gate.mjs') ? 'installed' : 'missing';
});
check('latest advisory fix review (never blocks)', () => {
  const dir = process.env.TF_FIX_REVIEW_DIR || path.join(home, '.local/share/termfleet/fix-reviews');
  let files = []; try { files = readdirSync(dir).map((f) => ({ f, t: statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t); } catch { /* none yet */ }
  if (!files.length) return 'no review yet';
  const r = json(path.join(dir, files[0].f));
  return `${r.verdict}${r.reason ? ' — ' + r.reason : ''} (${String(r.sha).slice(0, 10)})`;
});
check('real chats since the last ship (scorecard)', () => {
  const since = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 16);
  const out = execFileSync('python3', ['scripts/real-use-scorecard.py', '--since', since], { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  return out.trim().split('\n').pop();
});

let failed = 0;
for (const { name, fn } of checks) {
  let result;
  try { result = await fn(); } catch (e) { result = `ERROR ${e.message}`; }
  const bad = /stale|held|missing|unmarked|ERROR|newest is|HTTP [45]\d\d(?! \(alive)/.test(result) && !/alive/.test(result);
  if (bad) failed++;
  console.log(`${bad ? 'FAIL' : 'PASS'}  ${name}: ${result}`);
}
process.exit(failed ? 1 : 0);
