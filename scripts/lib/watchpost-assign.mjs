// S2.69: tell Watchpost which plan task this session is working on, so its Flow page does not say "No task assigned".
// Best effort: Watchpost being down or slow never blocks the plan tool.
export function watchpostAssignment({ taskId, env = process.env, cwd = process.cwd() } = {}) {
  const id = String(taskId || '').trim().toUpperCase().replace(/^([A-Z][A-Z0-9]*)\.(\d+)$/, '$1-$2');
  const sid = env.CLAUDE_CODE_SESSION_ID || env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || '';
  if (!/^[A-Z][A-Z0-9]*-\d+$/.test(id) || !sid) return null;
  return { sid, taskId: id, agent: env.CODEX_THREAD_ID || env.CODEX_SESSION_ID ? 'codex' : 'claude', cwd };
}
export async function assignInWatchpost(opts = {}, { fetchImpl = fetch, base = process.env.WATCHPOST_URL || 'http://localhost:6010', timeoutMs = 2000 } = {}) {
  const body = watchpostAssignment(opts);
  if (!body) return { sent: false, reason: 'no session or task id' };
  try {
    const response = await fetchImpl(`${base}/api/session-assignments?cwd=${encodeURIComponent(body.cwd)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: body.sid, taskId: body.taskId, agent: body.agent }), signal: AbortSignal.timeout(timeoutMs),
    });
    return { sent: response.ok, status: response.status, taskId: body.taskId };
  } catch (error) { return { sent: false, reason: String(error.message || error).slice(0, 80) }; }
}
