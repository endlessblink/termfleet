import fs from 'node:fs';
import path from 'node:path';
import { isNoise, clean, technicalContext } from '../noise.mjs';
import { tailLines } from '../tail.mjs';
import { PATHS } from '../paths.mjs';

export const provider = 'codex';

let index = null;
let indexedAt = 0;
let duplicateSessionIds = new Set();

/** Codex files are date-foldered; index once, refresh at most every 30s. */
function rolloutIndex(fresh = false) {
  if (!fresh && index && Date.now() - indexedAt < 30_000) return index;
  const found = new Map();
  const duplicates = new Set();
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.jsonl')) {
        const m = e.name.match(/([0-9a-f-]{36})\.jsonl$/i);
        if (m) { if (found.has(m[1])) duplicates.add(m[1]); found.set(m[1], p); }
      }
    }
  };
  walk(PATHS.codexSessions);
  index = found;
  duplicateSessionIds = duplicates;
  indexedAt = Date.now();
  return index;
}

export function transcriptPath(pane, { unique = false } = {}) {
  const paths = rolloutIndex(unique);
  return unique && duplicateSessionIds.has(pane.sessionId) ? null : paths.get(pane.sessionId) || null;
}

/** Lifecycle authority for completion delivery. Byte cursors never use the visible feed tail. */
export function completionLifecycle(pane, enrolled = null, file = transcriptPath(pane)) {
  if (!file || !pane.sessionId) return { unresolved: 'Codex lifecycle source or session identity is missing.' };
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd), source = `${stat.dev}:${stat.ino}`;
    if (enrolled && (enrolled.source !== source || stat.size < enrolled.cursor)) return { unresolved: 'Codex lifecycle source was replaced or truncated.' };
    let cursor = enrolled?.cursor || 0, activeTurn = enrolled?.activeTurn || null, activeStartedAt = enrolled?.activeStartedAt || null;
    const completions = [];
    const buffer = Buffer.alloc(64 * 1024);
    let pending = Buffer.alloc(0), position = cursor, consumed = 0;
    const endBoundary = enrolled?.initializing ? Math.min(enrolled.enrollmentEnd, stat.size) : stat.size;
    while (position < endBoundary && consumed < 8 * 1024 * 1024) {
      const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, endBoundary - position), position);
      if (!n) break;
      position += n;
      consumed += n;
      pending = Buffer.concat([pending, buffer.subarray(0, n)]);
      let end;
      while ((end = pending.indexOf(10)) >= 0) {
        if (end > 4 * 1024 * 1024) return { unresolved: 'Codex lifecycle record exceeds the safe read bound.' };
        const line = pending.subarray(0, end).toString('utf8');
        const next = cursor + end + 1;
        let record;
        try { record = JSON.parse(line); } catch { return { unresolved: 'Codex lifecycle contains an unreadable record.' }; }
        // Compaction snapshots contain no lifecycle transitions. Validate the whole
        // bounded JSON record before allowing their larger stored message body.
        if (end > 1024 * 1024 && record?.type !== 'compacted') return { unresolved: 'Codex lifecycle record exceeds the safe read bound.' };
        const p = record.payload;
        if (record.type === 'event_msg' && ['task_started', 'task_complete'].includes(p?.type)) {
          if (!p.turn_id) return { unresolved: 'Codex lifecycle turn identity is missing.' };
          if (p.type === 'task_started') { activeTurn = p.turn_id; activeStartedAt = record.timestamp || null; }
          else {
            // A completion without its matched start is not trustworthy after truncation.
            if (activeTurn !== p.turn_id) return { unresolved: 'Codex completion has no matching active turn.' };
            completions.push({ turnId: p.turn_id, cursor: next, result: String(p.last_agent_message || '').slice(0, 2048), source: `${file}:${cursor}`, startedAt: activeStartedAt, completedAt: record.timestamp || null });
            activeTurn = null;
            activeStartedAt = null;
          }
        }
        cursor = next;
        pending = pending.subarray(end + 1);
        // Bound automatic fan-out as well as bytes: remaining results keep their cursor.
        if (completions.length >= 4) return { source, cursor, activeTurn, activeStartedAt, completions, more: cursor < endBoundary, endBoundary };
      }
      if (pending.length > 4 * 1024 * 1024) return { unresolved: 'Codex lifecycle record exceeds the safe read bound.' };
    }
    if (pending.length && position === endBoundary) return { unresolved: 'Codex lifecycle has a partial record; waiting for a complete record.' };
    return { source, cursor, activeTurn, activeStartedAt, completions, more: cursor < endBoundary, endBoundary };
  } catch { return { unresolved: 'Codex lifecycle source is unreadable.' }; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Called when a helper is registered, before the first bridge observation. */
export function completionEnrollment(pane, registeredAt = Date.now()) {
  const observed = completionLifecycle(pane);
  if (observed.unresolved) return { kind: 'registered-time', registeredAt };
  return { source: observed.source, cursor: observed.cursor, activeTurn: observed.activeTurn,
    activeStartedAt: observed.activeStartedAt, initializing: Boolean(observed.more), enrollmentEnd: observed.endBoundary, registeredAt };
}

export function pendingApproval(pane, { bytes = 1024 * 1024 } = {}) {
  const file = transcriptPath(pane);
  if (!file) return null;
  const records = [];
  for (const line of tailLines(file, bytes)) {
    try { records.push(JSON.parse(line)); } catch { /* partial tail record */ }
  }
  return pendingApprovalFromRecords(records);
}

export function pendingQuestion(pane, { bytes = 1024 * 1024, screen = '' } = {}) {
  const file = transcriptPath(pane);
  if (!file) return null;
  const records = [];
  for (const line of tailLines(file, bytes)) {
    try { records.push(JSON.parse(line)); } catch { /* partial tail record */ }
  }
  return pendingQuestionFromRecords(records, { screen });
}

export function pendingQuestionFromRecords(records, { screen = '' } = {}) {
  const completed = new Set();
  // S2.57: an async question (Codex request_user_input_async) never gets an output record; it stays open until Noam's next message in the same session.
  let lastUser = -1;
  for (let i = records.length - 1; i >= 0 && lastUser < 0; i--) if (records[i]?.payload?.type === 'message' && records[i].payload.role === 'user' && !/^\s*<hook_prompt/.test(String(records[i].payload.content?.[0]?.text ?? ''))) lastUser = i; // a hook's injected prompt is not Noam answering
  for (let i = records.length - 1; i >= 0; i--) {
    const payload = records[i]?.payload;
    if (payload?.type === 'custom_tool_call_output' || payload?.type === 'function_call_output') {
      if (payload.call_id) completed.add(payload.call_id);
      continue;
    }
    const isAsync = /(^|\.)request_user_input_async$/.test(String(payload?.name));
    // An async question gets an immediate "queued" output record, so its output never means it was answered.
    if (!['custom_tool_call', 'function_call'].includes(payload?.type) || (completed.has(payload.call_id) && !isAsync)) continue;
    if (isAsync && i < lastUser) continue;
    if (!['exec', 'functions.exec', 'request_user_input', 'functions.request_user_input', 'request_user_input_async', 'functions.request_user_input_async'].includes(payload.name)) continue;
    const source = String(payload.input ?? payload.arguments ?? '');
    const start = /request_user_input(_async)?$/.test(payload.name) ? source.indexOf('{')
      : source.search(/tools\.(?:functions__)?request_user_input\s*\(\s*\{/);
    if (start < 0) continue;
    const brace = source.indexOf('{', start);
    const end = matchingBrace(source, brace);
    if (end < 0) continue;
    let args;
    try {
      const literal = source.slice(brace, end + 1)
        .replace(/([,{]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
        .replace(/,\s*([}\]])/g, '$1');
      args = JSON.parse(literal);
    } catch { continue; }
    const questions = (args.questions || []).map((item) => (item && item.question === undefined && item.title !== undefined ? { ...item, question: item.title } : item));
    // The latest question drawn on screen is the open one; earlier ones stay above it.
    const flat = String(screen).replace(/\s+/g, ''), seen = (item) => item.question ? flat.lastIndexOf(String(item.question).replace(/\s+/g, '')) : -1;
    const q = questions.reduce((best, item) => (seen(item) > seen(best) ? item : best), questions[0]);
    if (!q) continue;
    // Freelance Desk helper, 10 Nov (Noam R-26071): an async question gives its choices as plain strings, not {label, description}.
    // They were read as empty labels, so the card showed two blank buttons.
    const options = (q.options || []).slice(0, 9).map((option, index) => ({
      key: String(index + 1), label: String(typeof option === 'string' ? option : option?.label || '').slice(0, 160),
      detail: String(typeof option === 'string' ? '' : option?.description || '').slice(0, 600),
    })).filter((option) => option.label);
    return {
      // The same question was 431 characters; cut at 400 it lost its last words, which were the question itself.
      kind: 'question', title: String(q.question || 'The agent is asking you something.').slice(0, 1500),
      header: String(q.header || '').slice(0, 40), options,
      questionIndex: questions.indexOf(q), questionCount: questions.length,
      ...(questions.length > 1 ? { questions: questions.slice(0, 8).map((item) => ({ title: String(item.question || '').slice(0, 400), header: String(item.header || '').slice(0, 40), multiSelect: false, options: (item.options || []).slice(0, 9).map((o) => ({ label: String(o.label || '').slice(0, 160), detail: String(o.description || '').slice(0, 600) })) })) } : {}),
      sourceId: payload.call_id || records[i]?.timestamp || '',
      // This kind of question draws no form on the terminal screen: it stays open until his next message in that conversation (R-26082).
      ...(isAsync ? { async: true } : {}),
    };
  }
  return finalNeedFromRecords(records, lastUser);
}

// S2.77: the agent's own signal that its last message hands a step to Noam. Open until his next message in the session.
// The bare word manual_action_required is NOT a signal: a helper also writes it about a question it recorded for the bot (Noam R-25777, Income-Zen 9 Nov).
const NEEDS_NOAM = /reply\s+[“"'`]?(granted|done|approved|yes)\b|\b(waiting for|needs?|awaiting) (your|noam'?s) (answer|reply|approval|decision|input|go-ahead)\b/i;
function finalNeedFromRecords(records, lastUser) {
  for (let i = records.length - 1; i > lastUser; i--) {
    const payload = records[i]?.payload;
    if (payload?.type !== 'task_complete') continue;
    const text = String(payload.last_agent_message || '');
    if (!NEEDS_NOAM.test(text)) return null;
    const after = /next steps?\s*[:\n]+([\s\S]*)/i.exec(text)?.[1];
    const sentence = text.split(/(?<=[.!?])\s+|\n+/).find((part) => NEEDS_NOAM.test(part));
    const title = String(after || sentence || text).replace(/[`*]/g, '').replace(/\s+/g, ' ').trim().slice(0, 400);
    return { kind: 'question', title, header: '', options: [], questionIndex: 0, questionCount: 1, sourceId: `final:${payload.turn_id || records[i]?.timestamp || ''}` };
  }
  return null;
}

export function pendingApprovalFromRecords(records) {
  const completed = new Set();
  for (let i = records.length - 1; i >= 0; i--) {
    const payload = records[i]?.payload;
    if (!payload || typeof payload !== 'object') continue;
    if (payload.type === 'custom_tool_call_output' || payload.type === 'function_call_output') {
      if (payload.call_id) completed.add(payload.call_id);
      continue;
    }
    if (
      payload.type !== 'custom_tool_call'
      || (payload.name !== 'exec' && payload.name !== 'functions.exec')
      || completed.has(payload.call_id)
    ) continue;
    const request = escalatedExecRequest(payload.input);
    if (!request) continue;
    return {
      kind: 'permission',
      title: request.command || 'Run the requested command?',
      detail: request.justification || 'This command needs your approval.',
      sourceId: payload.call_id || records[i]?.timestamp || '',
    };
  }
  return null;
}

function escalatedExecRequest(input) {
  const source = String(input || '');
  let offset = 0;
  let found = null;
  while ((offset = source.indexOf('tools.exec_command(', offset)) >= 0) {
    const start = source.indexOf('{', offset);
    if (start < 0) break;
    const end = matchingBrace(source, start);
    if (end < 0) break;
    const object = source.slice(start, end + 1);
    if (stringField(object, 'sandbox_permissions') === 'require_escalated') {
      found = {
        command: stringField(object, 'cmd') || stringField(object, 'command'),
        justification: stringField(object, 'justification'),
      };
    }
    offset = end + 1;
  }
  return found;
}

function matchingBrace(source, start) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return i;
  }
  return -1;
}

function stringField(object, name) {
  const match = object.match(new RegExp(`(?:^|[{,\\s])(?:["']?${name}["']?)\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`));
  if (!match) return '';
  if (match[1][0] === '"') {
    try { return JSON.parse(match[1]); } catch { return ''; }
  }
  return match[1].slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

const textOf = (content) => {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => c.text || c.input_text || c.output_text || '')
    .join('\n')
    .trim();
};

export function messageFromRecord(record) {
  const payload = record?.payload;
  if (payload?.type !== 'message' || !['user', 'assistant'].includes(payload.role)) return null;
  const raw = textOf(payload.content);
  const context=technicalContext(raw,{meta:record.isMeta===true || payload.isMeta===true});if(context)return {...context,at:record.timestamp || null};
  if (!raw || isNoise(raw)) return null;
  const text = clean(raw);
  if (!text) return null;
  return { kind: text.startsWith('Planning check blocked:') ? 'notice' : payload.role, at: record.timestamp || null, text, ...(text.startsWith('Planning check blocked:') ? {details:raw} : {}) };
}

/**
 * Rollout files are mostly noise (reasoning blobs, token counts, turn context).
 * Walk backwards and stop as soon as we have enough real conversation, so a
 * 1000-line file costs the same as a short one.
 */
export function readFeed(pane, { limit = 60, bytes = 512 * 1024 } = {}) {
  const file = transcriptPath(pane);
  if (!file) return { events: [], pending: [] };

  const lines = tailLines(file, bytes);
  const collected = [];

  for (let i = lines.length - 1; i >= 0 && collected.length < limit; i--) {
    let o;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    const payload = o.payload || {};
    const kind = payload.type;
    const at = o.timestamp || null;

    if (kind === 'message') {
      const message = messageFromRecord(o);
      if (message) collected.push(message);
      continue;
    }

    if (kind === 'function_call' || kind === 'local_shell_call' || kind === 'custom_tool_call') {
      collected.push({
        kind: 'tool',
        at,
        name: payload.name || 'shell',
        summary: summariseCall(payload),
      });
    }
  }

  return { events: collected.reverse(), pending: [] };
}


/**
 * Codex tool input arrives in three shapes: a JSON string of arguments, an
 * arguments object, or (for `exec`) a snippet of JS calling another tool.
 * Pull out the most human-readable line from whichever it is.
 */
function summariseCall(payload) {
  const raw = payload.arguments ?? payload.input;
  if (!raw) return '';

  if (typeof raw === 'object') return firstLine(raw.command ?? raw.path ?? raw.file_path ?? '');

  const text = String(raw);
  try {
    const args = JSON.parse(text);
    const c = args?.command;
    return firstLine(Array.isArray(c) ? c.join(' ') : (c ?? args?.path ?? args?.file_path ?? ''));
  } catch {
    // A JS snippet: prefer an inner command/pattern/name argument, else the call itself.
    const inner = text.match(/(?:command|pattern|name|path|file_path)\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (inner) return firstLine(inner[1].replace(/\\"/g, '"'));
    const call = text.match(/tools\.([A-Za-z0-9_]+)/);
    if (call) return call[1];
    return firstLine(text);
  }
}

function firstLine(v) {
  return String(v).split('\n').find((l) => l.trim()) ?.trim().slice(0, 140) ?? '';
}

export const approval = { yes: 'y\r', yesAlways: 'p\r', no: 'n\r' };

/**
 * What a Codex terminal was started with, short enough to find in its conversation record:
 * the child-task file it was told to read, else the start of its first request. null when it
 * was started without a request (R-7214).
 */
export function promptToken(command) {
  const m = String(command || '').match(/\bcodex\b[^']*'((?:[^']|'\\'')*)'/);
  if (!m) return null;
  const prompt = m[1].replace(/'\\''/g, "'");
  const task = prompt.match(/child-tasks\/[A-Za-z0-9._-]+\.md/);
  if (task) return task[0];
  const first = prompt.split('\n')[0].trim().slice(0, 60);
  return first.length >= 12 ? first : null;
}

const pad = (n) => String(n).padStart(2, '0');
const dayFolder = (root, ms) => { const d = new Date(ms); return path.join(root, String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate())); };
/** The file name's local time, e.g. rollout-2026-10-23T23-16-44-<id>.jsonl. */
function fileTime(name) {
  const m = name.match(/^rollout-(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)-([0-9a-f-]{36})\.jsonl$/i);
  return m ? { at: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(), id: m[7] } : null;
}

/**
 * The conversation record of a Codex terminal whose id was never recorded (R-7214): the main
 * (not forked) conversation in the same folder, begun within minutes of the terminal, whose
 * opening holds `token`. Returns { sessionId, file } or null.
 */
export function rolloutForStart({ cwd, startedAt, token, root = PATHS.codexSessions, readBytes = 4 * 1024 * 1024 }) {
  if (!cwd || !token || !startedAt) return null;
  const needle = JSON.stringify(token).slice(1, -1);
  const folders = [...new Set([startedAt - 6 * 3600_000, startedAt, startedAt + 6 * 3600_000].map((t) => dayFolder(root, t)))];
  for (const dir of folders) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const t = fileTime(name);
      if (!t || t.at < startedAt - 60_000 || t.at > startedAt + 5 * 60_000) continue;
      const file = path.join(dir, name);
      let head = '';
      try {
        const fd = fs.openSync(file, 'r');
        try { const buf = Buffer.alloc(readBytes); head = buf.subarray(0, fs.readSync(fd, buf, 0, readBytes, 0)).toString('utf8'); } finally { fs.closeSync(fd); }
      } catch { continue; }
      let meta;
      try { meta = JSON.parse(head.slice(0, head.indexOf('\n'))).payload || {}; } catch { continue; }
      if (meta.cwd !== cwd || meta.forked_from_id) continue;
      if (head.includes(needle)) return { sessionId: meta.id || t.id, file };
    }
  }
  return null;
}
