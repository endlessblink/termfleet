import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export function checkModel(provider, model) {
  // Explicit allowlist: widening it requires a reviewed model-policy change.
  const allowed = provider === 'claude' ? /^(sonnet|opus|claude-(sonnet|opus)-[46][\w.-]*)$/ : provider === 'codex' ? /^gpt-6\.1(?:-codex)?$/ : /$a/;
  if (!allowed.test(model)) {
    throw Error('model floor: use Sonnet/Opus or the approved GPT 6.1 model');
  }
}

export function directRun({ provider, model, cwd, env, input, onEvent, processes, signal, timeoutMs = 120000 }) {
  checkModel(provider, model);
  const binary = provider === 'claude' ? env.TC_CLAUDE_BIN || 'claude' : env.TC_CODEX_BIN || 'codex';
  const args = provider === 'claude'
    ? ['-p', '--verbose', '--output-format', 'stream-json', '--model', model, '--tools', '']
    : ['exec', '--json', '--ignore-user-config', '--skip-git-repo-check', '-C', cwd, '-s', 'read-only', '-m', model, '-'];
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve({ code: null, signal: 'stopped', result: null });
    const child = spawn(binary, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let result = null, fault = null, bytes = 0, chain = Promise.resolve();
    const hardStop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} };
    // These are disposable direct runs, never an operator terminal. Kill the
    // entire owned group even if a grandchild ignores SIGTERM.
    const abort = hardStop;
    processes.set(child.pid, { child, abort });
    signal.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => { fault = Error('provider timed out; outcome unknown'); abort(); }, timeoutMs);
    child.stderr.on('data', () => {}); // Never log provider private text or capabilities.
    child.stdin.on('error', error => { fault ??= error; });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      bytes += Buffer.byteLength(line);
      if (bytes > 1024 * 1024) { fault = Error('provider output budget exceeded'); abort(); return; }
      chain = chain.then(async () => {
        if (signal.aborted) return;
        const native = JSON.parse(line);
        const texts = provider === 'claude'
          ? native.type === 'assistant' ? (native.message?.content ?? []).filter(c => c.type === 'text').map(c => c.text) : []
          : native.type === 'item.completed' && native.item?.type === 'agent_message' ? [native.item.text] : [];
        for (const text of texts) {
          const events = JSON.parse(text);
          for (const event of Array.isArray(events) ? events : [events]) {
            if (event.protocol !== 'tc-run/1' || !Object.entries(input.identity).every(([key, value]) => event[key] === value)) throw Error('provider event identity mismatch');
            if (result) throw Error('provider reported after its result');
            if (!['received', 'progress', 'result'].includes(event.kind)) throw Error('unsupported provider event');
            await onEvent(event);
            if (event.kind === 'result') result = event;
          }
        }
      }).catch(error => { fault = error; abort(); });
    });
    child.on('error', error => { fault = error; });
    child.on('close', async (code, exitSignal) => {
      clearTimeout(timeout); signal.removeEventListener('abort', abort);
      processes.delete(child.pid);
      await chain;
      resolve({ code, signal: exitSignal, result, fault: signal.aborted ? null : fault });
    });
    child.stdin.end(JSON.stringify(input));
  });
}
