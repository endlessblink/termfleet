// Q.51 G (17 Dec 2026): in a Claude or Codex chat, a message that starts with "!" runs as a shell command (the agent's
// own "!" mode). Claude records it as <bash-input> and its output as <bash-stdout>/<bash-stderr>, sometimes in one turn
// and sometimes in two. On the phone that reads as "!command" from him and the output as one clean code block.

/** "!ls -la" -> true. A lone "!" or "!!" is not a command; neither is a message of several lines. */
export function isBangCommand(text) {
  const t = String(text || '').trim();
  return /^!\s*[^\s!]/.test(t) && !t.includes('\n');
}

const tag = (text, name) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text);
  return m ? m[1] : null;
};

/** A fenced block that no backtick run inside the output can close early. */
export function fence(body) {
  const longest = Math.max(2, ...[...String(body).matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}\n${body}\n${ticks}`;
}

const ONLY_BASH = /^(?:\s*<(bash-input|bash-stdout|bash-stderr)>[\s\S]*?<\/\1>)+\s*$/;

/** One feed event -> the events he should see. A recorded "!" turn becomes his "!command" and/or the output block. */
export function shellTurn(event, he = true) {
  if (event?.kind !== 'user') return [event];
  const text = String(event.text || '').trim();
  if (!ONLY_BASH.test(text)) return [event];
  const out = [];
  const input = tag(text, 'bash-input');
  if (input !== null) out.push({ ...event, text: `!${input.trim()}`, bang: true });
  const stdout = tag(text, 'bash-stdout'), stderr = tag(text, 'bash-stderr');
  if (stdout !== null || stderr !== null) {
    const body = [stdout, stderr].map((s) => String(s || '').replace(/\s+$/, '')).filter(Boolean).join('\n') || (he ? '(אין פלט)' : '(no output)');
    out.push({ ...event, kind: 'assistant', text: fence(body), bangResult: true });
  }
  return out;
}

export function shellTurns(events, he = true) {
  return (events || []).flatMap((event) => shellTurn(event, he));
}
