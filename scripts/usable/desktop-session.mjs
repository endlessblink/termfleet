// Runs INSIDE the private virtual screen and message bus started by desktop.mjs (never on his screen: DISPLAY here
// is the private one xvfb-run made). Drives the installed release with mouse and keys like he would, and reads
// what it shows through the accessibility tree and the private terminal service.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const E = process.env;
const REPO = E.USABLE_REPO, SHOTS = E.USABLE_SHOTS, BIN = E.USABLE_DESKTOP_BIN, SOCK = E.USABLE_PRIVATE_SOCKET;
const ONLY = (E.USABLE_ONLY || '').split(',').filter((x) => x.startsWith('D'));
const { requestDaemon } = await import(path.join(REPO, 'scripts', 'termfleetctl.mjs'));
const { DESKTOP_JOURNEYS } = await import(path.join(REPO, 'scripts', 'usable', 'desktop.mjs'));
const log = (...a) => console.log('@@', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!E.DISPLAY || E.DISPLAY === ':0' || !E.USABLE_WORLD) { console.error('refusing: not on a private screen'); process.exit(2); }

// ---- throwaway home: made-up project, harmless stub agent that reports through the REAL status hook ----
const H = E.HOME;
fs.mkdirSync(path.join(H, 'bin'), { recursive: true });
fs.mkdirSync(path.join(H, 'projects', 'shop-site', 'src'), { recursive: true });
fs.writeFileSync(path.join(H, 'projects', 'shop-site', 'src', 'checkout.js'), '// checkout\n');
fs.writeFileSync(path.join(H, '.bashrc'), `export PATH="$HOME/bin:/usr/local/bin:/usr/bin:/bin"\nPS1='dev:\\w$ '\ncd ~/projects/shop-site 2>/dev/null\n`);
fs.writeFileSync(path.join(H, '.profile'), '[ -f ~/.bashrc ] && . ~/.bashrc\n');
const hook = path.join(REPO, 'scripts', 'termfleet-claude-status-hook.mjs');
fs.writeFileSync(path.join(H, 'bin', 'claude'), `#!/usr/bin/env bash
# Stand-in agent for npm run usable: no model is called. It reports its state through the real TermFleet status hook.
HOOK="${hook}"
SID="$(cat /proc/sys/kernel/random/uuid)"; CWD="$(pwd)"; TR="$HOME/.claude/projects/stub/$SID.jsonl"; mkdir -p "$(dirname "$TR")"
esc() { node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$1"; }
ev() { printf '{"session_id":"%s","cwd":%s,"transcript_path":%s,"hook_event_name":"%s"%s}' "$SID" "$(esc "$CWD")" "$(esc "$TR")" "$1" "\${2:+,$2}" | node "$HOOK" >/dev/null 2>>"$HOME/stub-hook.log"; }
say() { printf '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":%s}]}}\\n' "$(esc "$1")" >>"$TR"; printf '\\n● %s\\n' "$1"; }
tool() { ev PostToolUse "\\"tool_name\\":\\"$1\\",\\"tool_input\\":$2\${3:+,\\"tool_response\\":$3}"; }
printf '✻ Stand-in agent (no real model)\\n'; ev SessionStart '"source":"startup"'
while true; do
  printf '\\n> '; IFS= read -r line || break
  case "$line" in
    /quit) break ;;
    /ask) say "I need your approval to delete 3 old files."; ev PermissionRequest '"tool_name":"Bash","tool_input":{"command":"rm old/*.log"}'
          ev Notification '"notification_type":"permission_prompt","message":"Claude needs your permission to use Bash"'
          printf '\\n  Allow rm old/*.log ?  1. Yes   2. No\\n  > '; IFS= read -r _a || break; say "Deleted."; ev Stop ;;
    "") ;;
    *) printf '{"type":"user","message":{"role":"user","content":%s}}\\n' "$(esc "$line")" >>"$TR"; ev UserPromptSubmit "\\"prompt\\":$(esc "$line")"
       say "Goal: $line"; tool TaskCreate '{"subject":"Fix the total price","activeForm":"Fixing the total price"}' '{"task":{"id":"1"}}'
       tool TaskUpdate '{"taskId":"1","status":"in_progress"}'
       for i in 1 2 3 4 5 6 7 8 9 10; do tool Read '{"file_path":"'"$CWD"'/src/checkout.js"}'; printf '  ⎿ Read src/checkout.js (%d)\\n' "$i"; sleep 2; done
       tool TaskUpdate '{"taskId":"1","status":"completed"}'; say "Done. The total price is fixed."; ev Stop ;;
  esac
done
ev SessionEnd '"reason":"exit"'
`);
fs.chmodSync(path.join(H, 'bin', 'claude'), 0o755);
fs.writeFileSync(path.join(H, 'bin', 'codex'), '#!/usr/bin/env bash\necho "[stand-in codex, no real model]"\n');
fs.chmodSync(path.join(H, 'bin', 'codex'), 0o755);

// ---- helpers ----
const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', env: E, timeout: 30000 });
const x = (...a) => sh('xdotool', a.map(String));
let app = null, wid = null;
const findWindow = async (ms = 60000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const id of (x('search', '--name', 'TermFleet').stdout || '').split('\n').filter(Boolean)) {
      const geo = x('getwindowgeometry', '--shell', id).stdout || '';
      if (Number((geo.match(/WIDTH=(\d+)/) || [])[1] || 0) >= 400) return id;
    }
    await sleep(500);
  }
  return null;
};
const startApp = async () => {
  app = spawn(BIN, [], { cwd: H, env: { ...E, LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_COMPOSITING_MODE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' }, stdio: ['ignore', fs.openSync(path.join(E.TMPDIR, 'app.log'), 'a'), fs.openSync(path.join(E.TMPDIR, 'app.log'), 'a')] });
  wid = await findWindow();
  if (wid) { x('windowsize', wid, 1600, 1000); x('windowmove', wid, 0, 0); await sleep(6000); }
  return !!wid;
};
const closeApp = async () => {
  if (wid) x('windowquit', wid);
  for (let i = 0; i < 20 && app && app.exitCode === null; i++) await sleep(500);
  if (app && app.exitCode === null) { app.kill('SIGTERM'); await sleep(2000); }
  if (app && app.exitCode === null) app.kill('SIGKILL');
  wid = null;
};
const shot = (name) => { const f = `${name}.png`; sh('import', ['-window', 'root', path.join(SHOTS, f)]); return f; };
const a11y = () => (sh('python3', [path.join(REPO, 'scripts', 'usable', 'desktop-a11y.py')]).stdout || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const names = () => a11y().map((r) => r.name).filter(Boolean);
const click = async (box) => { x('mousemove', Math.round(box[0] + box[2] / 2), Math.round(box[1] + box[3] / 2)); await sleep(150); x('click', 1); await sleep(800); };
const type = async (text) => { x('type', '--delay', 25, text); await sleep(300); };
const enter = async () => { x('key', 'Return'); await sleep(1200); };
const sessions = async () => { const r = await requestDaemon({ type: 'listSessions' }, SOCK); return r.ok ? (r.value?.sessions || []) : null; };
const screenOf = async (id) => { const r = await requestDaemon({ type: 'snapshotSession', id }, SOCK); return r.ok ? String(r.value?.data ?? r.value?.value?.data ?? '') : ''; };
const anyScreenHas = async (text) => { for (const s of (await sessions()) || []) if ((await screenOf(s.id)).includes(text)) return s.id; return null; };
const ourDaemons = () => fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).filter((p) => { try { return fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('--terminal-workspace-daemon') && fs.readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`USABLE_WORLD=${E.USABLE_WORLD}`); } catch { return false; } });
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await sleep(500); } return false; };
const terminalInput = () => a11y().find((r) => r.name === 'Terminal input' || /terminal input/i.test(r.name));

// ---- journeys ----
const results = [];
const J = (id) => {
  const def = DESKTOP_JOURNEYS.find((d) => d.id === id);
  const r = { id, title: def.title, core: def.core, size: 'desktop-app', verdict: 'pass', expects: [], universal: [], pressed: [], shot: null, cannot: null, seconds: 0, t0: Date.now() };
  r.expect = (ok, pass, fail) => { r.expects.push({ ok: !!ok, text: ok ? pass : fail }); return !!ok; };
  r.done = (shotFile) => { r.shot = shotFile || r.shot; if (r.cannot) r.verdict = 'could-not-run'; else if (r.expects.some((e) => !e.ok)) r.verdict = 'fail'; r.seconds = Math.round((Date.now() - r.t0) / 1000); delete r.t0; delete r.expect; delete r.done; results.push(r); log(`${id} -> ${r.verdict}${r.expects.filter((e) => !e.ok).map((e) => ': ' + e.text).join('')}`); };
  return r;
};
const want = (id) => !ONLY.length || ONLY.includes(id);
const marker = `usable-${Date.now() % 100000}`;
let started = false;

try {
  // D01
  const d1 = J('D01');
  started = await startApp();
  d1.expect(started, 'The app window opens.', 'The app window never opened.');
  const term1 = started && await until(() => !!terminalInput(), 30000);
  const ses1 = await sessions();
  d1.expect(term1 && ses1 && ses1.length >= 1, 'A terminal is there, ready to type in.', `No terminal is ready after opening (terminals in the service: ${ses1 ? ses1.length : 'service not reachable'}).`);
  // Isolation check, not a journey rule: the app must have made its own private terminal service.
  if (!fs.existsSync(SOCK) || SOCK === E.USABLE_LIVE_SOCKET) { log('isolation not proven: no private terminal service socket; stopping'); d1.cannot = 'The app did not start its own private terminal service, so the run stopped.'; }
  d1.done(shot('D01-open-desktop-app'));
  if (!started) throw new Error('app did not open');

  // D02
  if (want('D02') || want('D04') || want('D05')) {
    const d2 = J('D02');
    const ti = terminalInput();
    if (ti) await click(ti.box);
    await type(`echo ${marker}-ok`); await enter();
    const seen = await until(async () => { const id = await anyScreenHas(`${marker}-ok`); if (!id) return false; return (await screenOf(id)).split(`${marker}-ok`).length >= 3; }, 8000);
    d2.expect(seen, 'What he types runs and its output shows.', 'What he typed did not reach the terminal or did not run.');
    const titles = names().filter((n) => n.includes('echo') && n.includes(marker));
    d2.expect(!titles.length, 'The card keeps a sensible name.', `The card's title was built from his typed keys ("${(titles[0] || '').slice(0, 60)}").`);
    d2.done(shot('D02-typed-command'));
  }

  // D03
  if (want('D03')) {
    const d3 = J('D03');
    const ti = terminalInput();
    if (ti) await click(ti.box);
    await type('claude'); await enter(); await sleep(2500);
    await type('fix the total price on checkout'); await enter();
    // The card's own status words (short names only, so a long text that merely contains "running" does not count).
    const status = () => names().filter((t) => t.length <= 70 && /^(?:Finished|Working|Running|Busy|Idle|Ready|Needs you|Waiting|Thinking|Asking|Awaiting)\b|waiting for your next message|needs you|waiting for (?:your )?(?:approval|answer|permission)/i.test(t));
    const WORK = /^(?:Working|Running|Busy|Thinking)\b/i, NEEDS = /needs you|waiting for (?:your )?(?:approval|answer|permission)|^Asking|^Awaiting/i, DONE = /^Finished|waiting for your next message|^Idle|^Ready/i;
    let seenWhileWorking = [];
    const sawWork = await until(() => { seenWhileWorking = status(); return seenWhileWorking.some((t) => WORK.test(t)) && !seenWhileWorking.some((t) => DONE.test(t)); }, 15000);
    const shotWork = shot('D03-agent-working');
    d3.expect(sawWork, 'While the agent works, its card says it is working.', `While the agent works, its card says "${(seenWhileWorking.find((t) => DONE.test(t)) || seenWhileWorking[0] || 'nothing').slice(0, 70)}".`);
    await sleep(24000); // the stand-in finishes its first task
    await type('/ask'); await enter();
    let seenWhileAsking = [];
    const sawNeeds = await until(() => { seenWhileAsking = status(); return seenWhileAsking.some((t) => NEEDS.test(t)) && !seenWhileAsking.some((t) => DONE.test(t)); }, 15000);
    const shotNeeds = shot('D03-agent-needs-him');
    d3.expect(sawNeeds, 'When the agent asks for his approval, the card says it needs him.', `The agent is waiting for his approval, but the card says "${(seenWhileAsking.find((t) => DONE.test(t)) || seenWhileAsking[0] || 'nothing about it').slice(0, 70)}".`);
    await type('1'); await enter();
    d3.done(!sawWork ? shotWork : shotNeeds);
  }

  // D04
  if (want('D04')) {
    const d4 = J('D04');
    const before = (await sessions()) || [];
    await closeApp(); await sleep(1500);
    const daemonsAlive = ourDaemons().length;
    await startApp();
    const back = await until(() => !!terminalInput(), 30000);
    const after = (await sessions()) || [];
    const text = await anyScreenHas(`${marker}-ok`);
    d4.expect(back && after.length >= before.length, 'After reopening, his terminals are all there.', `After reopening, ${after.length} of ${before.length} terminals are there.`);
    d4.expect(!!text && daemonsAlive > 0, 'Their text and running programs are still there.', 'The text of his terminal is gone after reopening.');
    d4.done(shot('D04-reopened'));
  }

  // D05
  if (want('D05')) {
    const d5 = J('D05');
    const before = (await sessions()) || [];
    await closeApp();
    for (const p of ourDaemons()) { try { process.kill(Number(p), 'SIGTERM'); } catch {} }
    await sleep(3000);
    await startApp();
    const back = await until(() => !!terminalInput(), 40000);
    await sleep(4000);
    const after = (await sessions()) || [];
    const text = await anyScreenHas(`${marker}-ok`);
    const dead = names().filter((n) => /not running|not attached/i.test(n));
    d5.expect(back && after.length >= before.length, 'All his terminals come back.', `${after.length} of ${before.length} terminals came back.`);
    d5.expect(!!text, 'Their text comes back.', 'The text of his terminals did not come back.');
    d5.expect(!dead.length, 'Every terminal is usable again, none is shown as dead.', `A terminal came back dead: "${(dead[0] || '').slice(0, 80)}".`);
    const deadShot = shot('D05-after-terminal-service-restart');
    // If a card offers "Start terminal", pressing it must give him a working terminal.
    const startBtn = a11y().find((r) => r.name === 'Start terminal' && /button/.test(r.role));
    if (startBtn) {
      const n0 = ((await sessions()) || []).length;
      await click(startBtn.box); await sleep(6000);
      const n1 = ((await sessions()) || []).length;
      const stillDead = names().some((n) => /not running/i.test(n));
      d5.pressed.push({ name: '"Start terminal"', ok: n1 > n0 && !stillDead, problem: n1 > n0 && !stillDead ? null : 'did nothing' });
      d5.expect(n1 > n0 && !stillDead, '"Start terminal" gives him a working terminal again.', 'He presses "Start terminal" and nothing happens.');
      if (!(n1 > n0 && !stillDead)) d5.universal.push({ rule: 'button', text: 'The desktop button "Start terminal" on a dead card did nothing.', journey: 'D05', shot: shot('D05-start-terminal-pressed') });
    }
    d5.done(deadShot);
  }

  // D06
  if (want('D06')) {
    const d6 = J('D06');
    d6.cannot = 'Not automated yet: adding a note needs the map view, reached only through a hover-only control; the run has no reliable way to reach it yet.';
    d6.done(null);
  }
} catch (e) {
  log('desktop session stopped early:', String(e.message || e).slice(0, 200));
} finally {
  for (const d of DESKTOP_JOURNEYS) if (!results.some((r) => r.id === d.id) && want(d.id)) results.push({ id: d.id, title: d.title, core: d.core, size: 'desktop-app', verdict: 'could-not-run', cannot: started ? 'The desktop session stopped before this journey.' : 'The app window never opened, so this journey could not start.', expects: [], universal: [], pressed: [], shot: null, seconds: 0 });
  fs.writeFileSync(E.USABLE_OUT, JSON.stringify(results, null, 1));
  await closeApp();
  for (const p of ourDaemons()) { try { process.kill(Number(p), 'SIGKILL'); } catch {} }
}
process.exit(0);
