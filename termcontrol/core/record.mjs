import { createHash } from 'node:crypto';
import { importedView } from './import/index.mjs';

const importedViews = new WeakMap();

function importedProjection(db, conversation) {
  // Legacy entries are immutable. Rebuild only when another one is imported, not on each poll.
  const revision = db.prepare("SELECT MAX(ordinal) AS revision FROM entries WHERE conversation=? AND kind='legacy-unknown'").get(conversation).revision;
  if (revision === null) return null;
  if (!importedViews.has(db)) importedViews.set(db, new Map());
  const cache = importedViews.get(db), previous = cache.get(conversation);
  if (previous?.revision === revision) return previous.view;
  const items = db.prepare("SELECT payload FROM entries WHERE conversation=? AND kind='legacy-unknown' ORDER BY ordinal").all(conversation)
    .map(row => JSON.parse(row.payload).legacy).filter(item => item?.store && item.original);
  const identities = [...new Set(items.filter(item => item.store === 'ledger' && item.original.e === 'capture' && /^bot:/.test(item.original.source ?? ''))
    .map(item => item.original.source.slice(4)))];
  // An unscoped or mixed import is unknown; do not invent a bot identity.
  const view = identities.length === 1 ? { botId: identities[0], ...importedView(items, identities[0]) } : null;
  cache.set(conversation, { revision, view });
  return view;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROOTS = new Set(['message', 'request', 'question', 'handoff', 'legacy']);
const STATES = new Set(['waiting', 'delivered', 'received', 'working', 'waiting-for-answer', 'finished-claimed', 'failed', 'dismissed', 'closed']);
const TERMINAL = new Set(['finished-claimed', 'finished-proven', 'failed', 'dismissed', 'closed', 'held-after-stop']);
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };

export function validateEnvelope(e, source) {
  requireValue(e && UUID.test(e.id), 'invalid entry id');
  requireValue(e.protocol === 1, 'INCOMPATIBLE_CLIENT: protocol 1 required');
  requireValue(source && e.token === source.token, 'unauthorized source');
  requireValue(e.source === source.id && e.conversation === source.conversation && e.run === source.run, 'conversation/run scope mismatch');
  requireValue(Number.isSafeInteger(e.sequence) && e.sequence > 0, 'invalid source sequence');
  requireValue(typeof e.created === 'string' && Number.isFinite(Date.parse(e.created)), 'invalid created time');
  requireValue(e.payload && typeof e.payload === 'object' && !Array.isArray(e.payload), 'payload required');
  requireValue(Object.hasOwn(e, 'expected'), 'expected state required');
}

export function applyEntry(db, e, source, storeAttachment) {
  const p = e.payload;
  const target = e.relatesTo ? db.prepare('SELECT * FROM entries WHERE id=? AND conversation=?').get(e.relatesTo, e.conversation) : null;
  const state = target ? db.prepare('SELECT * FROM states WHERE entry=?').get(target.id) : null;
  const conversation = db.prepare('SELECT * FROM conversations WHERE id=?').get(e.conversation);
  if ((ROOTS.has(e.action) || e.action === 'change') && p.version !== undefined) {
    requireValue(typeof p.content === 'string' && p.version === `sha256:${createHash('sha256').update(p.content).digest('hex')}`, 'version must match exact content hash');
  }
  if (e.relatesTo) {
    requireValue(target, 'related entry missing');
    const assignment = JSON.parse(target.payload).assignedRun;
    requireValue(source.role === 'owner' || (target.source === source.id && target.run === source.run) ||
      (target.recipient === source.sender && assignment === source.run), 'target outside source run');
    requireValue(state && e.expected?.revision === state.revision && e.expected?.state === state.state, 'STALE: already answered or state changed');
  } else {
    requireValue(e.action === 'policy' || (['stop','resume'].includes(e.action) ? e.expected?.revision === conversation.revision : e.expected === null), 'expected null for new entry, revision for Stop or resume');
  }
  let kind;
  if (ROOTS.has(e.action)) {
    requireValue(!['legacy'].includes(e.action) || source.role === 'importer', 'importer required');
    requireValue(e.action !== 'handoff' || source.role === 'bot', 'bot required for handoff');
    kind = ({ request: 'request', question: 'question', handoff: 'agent-hand-off', result: 'helper-result', legacy: 'legacy-unknown' })[e.action]
      ?? (source.role === 'owner' ? 'owner-message' : 'bot-answer');
  } else {
    kind = ({ state: 'delivery-event', progress: 'progress', answer: 'answer-to-question', dismiss: 'delivery-event',
      proof: 'proof', approve: 'approval', change: 'progress', attachment: 'attachment', receipt: 'delivery-event', result: 'helper-result',
      attempt: 'delivery-event', stop: 'delivery-event', resume: 'delivery-event', policy: 'policy', guard: 'guard-notice', row: 'chat-row', 'row-change': 'chat-row-change', erase: 'chat-row-erase' })[e.action];
    requireValue(kind, 'unknown action');
    // A chat row that is not a message (a step, an event, a note) and a later version of a row. Nothing here is work to run.
    if (['row', 'row-change'].includes(e.action)) requireValue(['bot', 'importer'].includes(source.role) && !target, 'bot chat row required');
    // Erasing is the owner's alone, of his own words, and leaves the marker he sees.
    if (e.action === 'erase') requireValue(source.role === 'owner' && !target && typeof p.rowId === 'string' && p.rowId && p.line !== undefined, 'owner erase required');
  }
  if (['state','progress','answer','dismiss','proof','approve','change','attachment','receipt','attempt','result'].includes(e.action)) requireValue(target, 'target required');
  if (e.action === 'result') {
    requireValue(['bot','agent'].includes(source.role), 'agent result required');
    requireValue(!conversation.stopped && !TERMINAL.has(state.state), 'late result after Stop or finish');
  }
  if (['approve','stop','resume','policy'].includes(e.action)) requireValue(source.role === 'owner', 'verified owner gateway required');
  if (e.action === 'resume') requireValue(conversation.stopped, 'conversation is not stopped');
  if (e.action === 'answer') requireValue(target.kind === 'question' && state.state === 'waiting-for-answer', 'question already answered');
  if (e.action === 'state') {
    requireValue(STATES.has(p.state), 'invalid state');
    requireValue(!TERMINAL.has(state.state), 'terminal state cannot regress');
    requireValue(!conversation.stopped, 'held after Stop');
    requireValue(typeof p.reason === 'string' && p.reason.length > 0, 'state reason required');
    const rank = { waiting: 0, delivered: 1, received: 2, working: 3 };
    requireValue(!(p.state in rank && state.state in rank) || rank[p.state] >= rank[state.state], 'stale state regression');
  }
  if (e.action === 'proof') {
    requireValue(state.state === 'finished-claimed', 'work has not finished');
    requireValue(Date.parse(e.created) > Date.parse(state.changed), 'proof predates completed work');
    const work = JSON.parse(target.payload);
    requireValue(p.request === target.id && p.acceptance === work.acceptance && typeof p.acceptance === 'string' && p.build === work.build && typeof p.build === 'string', 'proof does not match request, acceptance and build');
    requireValue(['test','screenshot','link'].includes(p.type) && typeof p.evidence === 'string' && p.evidence.length > 0, 'proof evidence required');
    // Link reachability must be attested by the signed-in gateway, not by an agent.
    if (p.type === 'link') requireValue(source.role === 'owner' && p.checkedFrom === 'owner-surface', 'link not checked from owner surface');
  }
  if (e.action === 'approve') requireValue(p.version && p.version === JSON.parse(target.payload).version, 'approval must match exact version');
  if (e.action === 'change') {
    const lock = db.prepare('SELECT * FROM approvals WHERE target=? ORDER BY rowid DESC LIMIT 1').get(target.id);
    const permission = p.authorization ? db.prepare('SELECT a.*,e.relates_to FROM approvals a JOIN entries e ON e.id=a.target WHERE a.id=? AND e.kind=\'question\'').get(p.authorization) : null;
    const authorized = permission && permission.relates_to === target.id && permission.version === p.version;
    if (lock && !authorized) {
      // The refused mutation is itself recorded, with one question, atomically.
      kind = 'question';
      e = { ...e, payload: { ...p, refused: true, guardNotice: true, approval: lock.id } };
    }
  }
  if (e.action === 'attachment') requireValue(p.id === e.id && /^[a-f0-9]{64}$/.test(p.digest), 'attachment entry id and checksum required');
  if (e.action === 'receipt') requireValue(db.prepare('SELECT id FROM attachments WHERE id=?').get(target.id), 'attachment missing');
  if (e.action === 'attempt') requireValue(UUID.test(p.id) && typeof p.result === 'string', 'attempt id/result required');
  if (e.action === 'policy') {
    const last = db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM policies WHERE name=?').get(p.name).version;
    requireValue(e.expected?.revision === last && p.version === last + 1, 'STALE policy version');
  }
  // A stored chat line is kept as its exact text, so reading it back is byte for byte what was said.
  if (p.line !== undefined) {
    requireValue(typeof p.line === 'string' && Number.isSafeInteger(p.order) && p.order > 0 && !p.line.includes('\n'), 'chat line and order required');
    const row = JSON.parse(p.line);
    requireValue(row && typeof row === 'object' && typeof row.id === 'string' && row.id && typeof row.role === 'string', 'chat row needs an id and a role');
    requireValue(e.action !== 'message' || (row.role === 'operator') === (source.role === 'owner'), 'only the owner source speaks for the owner');
  }
  const payload = { ...e.payload };
  if (e.action === 'attachment') {
    payload.location = storeAttachment(payload);
    delete payload.data;
    delete payload.file;
  }
  if (kind === 'owner-message') payload.verified = true;
  if (source.role === 'importer') payload.imported = true;
  const insert = (id, entryKind, related, body) => db.prepare('INSERT INTO entries(id,conversation,source,run,sender,recipient,kind,relates_to,created,sequence,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, e.conversation, e.source, e.run, source.sender, e.recipient ?? null, entryKind, related ?? null, e.created, e.sequence, JSON.stringify(body));
  insert(e.id, kind, e.relatesTo, payload);
  if (p.routine !== undefined || p.scheduled !== undefined) {
    requireValue(ROOTS.has(e.action) && typeof p.routine === 'string' && Number.isFinite(Date.parse(p.scheduled)), 'routine and scheduled time required');
    db.prepare('INSERT INTO scheduled_items VALUES(?,?,?,?)').run(e.conversation, p.routine, new Date(p.scheduled).toISOString(), e.id);
  }
  const setState = (id, value, reason) => db.prepare('INSERT INTO states(entry,state,reason,revision,changed) VALUES(?,?,?,1,?) ON CONFLICT(entry) DO UPDATE SET state=excluded.state,reason=excluded.reason,revision=states.revision+1,changed=excluded.changed')
    .run(id, value, reason, e.created);
  setState(e.id, ROOTS.has(e.action) ? (conversation.stopped ? 'held-after-stop' : e.action === 'question' ? 'waiting-for-answer' : 'waiting') : 'closed', ROOTS.has(e.action) ? (conversation.stopped ? 'Owner stopped this conversation' : p.reason ?? 'Awaiting recipient') : 'Recorded event');
  if (e.action === 'erase') {
    const marker = JSON.parse(p.line);
    requireValue(marker.id === p.rowId && marker.role === 'operator' && marker.deleted && marker.text === undefined, 'erase needs the deleted marker of that message');
    let found = 0;
    for (const row of db.prepare("SELECT id,payload FROM entries WHERE conversation=? AND kind IN ('legacy-unknown','owner-message','chat-row-change') ORDER BY ordinal").all(e.conversation)) {
      const old = JSON.parse(row.payload);
      if (old.erased || typeof old.line !== 'string') continue;
      const said = JSON.parse(old.line);
      if (said.id !== p.rowId) continue;
      requireValue(said.role === 'operator', 'only his own words can be erased');
      db.prepare('INSERT INTO erasures VALUES(?,?,?)').run(row.id, e.id, e.created);
      const erased = { ...old, line: p.line, erased: 1 };
      db.prepare('UPDATE entries SET payload=? WHERE id=?').run(JSON.stringify(erased), row.id);
      // The saved envelope holds the same words.
      const saved = db.prepare('SELECT envelope FROM inbox WHERE id=?').get(row.id);
      if (saved) db.prepare('UPDATE inbox SET envelope=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(saved.envelope), payload: erased }), row.id);
      const state = db.prepare('SELECT state FROM states WHERE entry=?').get(row.id)?.state;
      if (row.id !== e.id && state && !TERMINAL.has(state)) setState(row.id, 'dismissed', 'Noam deleted this message');
      found++;
    }
    requireValue(found, 'that message is not in this record');
  }
  // A bot's chat line was already said when it is stored: it waits for nobody.
  if (p.line !== undefined && kind === 'bot-answer') setState(e.id, 'closed', 'Said in the chat');
  if (e.action === 'state') setState(target.id, p.state, p.reason);
  if (e.action === 'result') setState(target.id, 'finished-claimed', 'Helper reported a result; acceptance proof required');
  if (e.action === 'answer') setState(target.id, 'closed', 'Answered');
  if (e.action === 'dismiss') setState(target.id, 'dismissed', p.reason ?? 'Dismissed');
  if (e.action === 'proof') setState(target.id, 'finished-proven', 'Acceptance proof recorded');
  if (e.action === 'attachment') {
    // Attachment is the event itself; its id must be allocated before send.
    requireValue(p.id === e.id, 'attachment id must equal entry id');
    db.prepare('INSERT INTO attachments VALUES(?,?,?,?)').run(e.id, target.id, p.digest, payload.location);
    setState(e.id, 'waiting', 'Attachment not yet received');
  }
  if (e.action === 'receipt') {
    db.prepare('INSERT INTO attachment_receipts VALUES(?,?,?)').run(target.id, source.sender, e.id);
    setState(target.id, 'received', 'Attachment received');
  }
  if (e.action === 'attempt') db.prepare('INSERT INTO attempts VALUES(?,?,?,?)').run(p.id, target.id, e.id, p.result);
  if (e.action === 'approve') db.prepare('INSERT INTO approvals VALUES(?,?,?)').run(e.id, target.id, p.version);
  if (e.action === 'approve' && target.kind === 'question') setState(target.id, 'closed', 'Owner approved this exact version');
  if (e.action === 'change' && payload.refused) {
    // Same event is a question and guard notice; state exposes it to the owner.
    setState(e.id, 'waiting-for-answer', `Change refused by approval ${payload.approval}; owner approval required`);
  }
  if (e.action === 'change' && !payload.refused) {
    if (p.authorization) db.prepare('INSERT INTO approval_uses VALUES(?,?)').run(p.authorization, e.id);
    setState(target.id, state.state, 'Exact approved change recorded');
  }
  if (e.action === 'stop') {
    db.prepare('UPDATE conversations SET stopped=1 WHERE id=?').run(e.conversation);
    db.prepare("UPDATE states SET state='held-after-stop',reason='Owner stopped this conversation',revision=revision+1,changed=? WHERE entry IN (SELECT id FROM entries WHERE conversation=?) AND state IN ('waiting','delivered','received','working','waiting-for-answer')").run(e.created, e.conversation);
  }
  // D38: continuing opens the chat for new work only. Everything held by Stop stays held.
  if (e.action === 'resume') db.prepare('UPDATE conversations SET stopped=0 WHERE id=?').run(e.conversation);
  if (e.action === 'policy') db.prepare('INSERT INTO policies VALUES(?,?,?,?,?,?)').run(p.name, p.version, JSON.stringify(p.body), source.sender, e.created, e.id);
  db.prepare('UPDATE conversations SET revision=revision+1 WHERE id=?').run(e.conversation);
  return { id: e.id, accepted: true, refused: payload.refused ?? false };
}

export function currentView(db, conversation, { before = Number.MAX_SAFE_INTEGER, limit = 100 } = {}) {
  const head = db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation);
  requireValue(head, 'conversation missing');
  const entries = db.prepare('SELECT e.*,s.state,s.reason,s.revision AS state_revision,s.changed AS state_changed FROM entries e JOIN states s ON s.entry=e.id WHERE e.conversation=? AND e.ordinal<? ORDER BY e.ordinal DESC LIMIT ?').all(conversation, before, Math.min(Math.max(limit, 1), 500)).reverse();
  // Current state is shared across every page; closed history payloads stay in SQLite.
  const open = db.prepare("SELECT e.*,s.state,s.reason,s.revision AS state_revision,s.changed AS state_changed FROM states s JOIN entries e ON e.id=s.entry WHERE e.conversation=? AND e.kind<>'legacy-unknown' AND s.state IN ('waiting','delivered','received','working','waiting-for-answer','finished-claimed','failed','held-after-stop') ORDER BY e.ordinal").all(conversation);
  const queue = open.filter(e => e.state === 'waiting');
  const positions = new Map(queue.map((e, i) => [e.id, i + 1]));
  const entryView = e => ({ ...e, payload: JSON.parse(e.payload), position: positions.get(e.id) ?? null });
  const openItems = open.map(entryView);
  const active = openItems.filter(e => ['owner-message','request','agent-hand-off'].includes(e.kind) && ['waiting','delivered','received','working'].includes(e.state));
  // Reports must relate to a still-active item; unrelated or finished work cannot animate it.
  const last = db.prepare("SELECT report.*,s.state,s.reason,s.revision AS state_revision,s.changed AS state_changed FROM entries report JOIN states s ON s.entry=report.id JOIN entries target ON target.id=report.relates_to JOIN states current ON current.entry=target.id WHERE target.conversation=? AND target.kind IN ('owner-message','request','agent-hand-off') AND current.state IN ('waiting','delivered','received','working') AND (report.kind='progress' OR (report.kind='delivery-event' AND json_extract(report.payload,'$.state') IN ('received','working'))) ORDER BY report.ordinal DESC LIMIT 1").get(conversation);
  const progress = db.prepare("SELECT payload FROM entries WHERE conversation=? AND kind='progress' ORDER BY ordinal DESC LIMIT 1").get(conversation);
  const pendingReports = db.prepare("SELECT i.id,i.sequence,s.sequence AS committed,s.id AS source FROM inbox i JOIN sources s ON s.id=i.source WHERE s.conversation=? AND i.status='pending' ORDER BY i.source,i.sequence").all(conversation)
    .map(e => ({ id: e.id, source: e.source, state: 'waiting', position: e.sequence - e.committed, reason: `Waiting for source event ${e.committed + 1}` }));
  const rejectedReports = db.prepare("SELECT i.id,i.source,i.sequence,i.error AS reason FROM inbox i JOIN sources s ON s.id=i.source WHERE s.conversation=? AND i.status='rejected' ORDER BY i.rowid DESC LIMIT 100").all(conversation);
  const viewVersion = `${head.revision}:${head.receipt_revision}`, asOf = new Date().toISOString();
  const imported = importedProjection(db, conversation);
  const importedOpen = imported ? imported.openRequests.length + imported.questions.length + imported.terminalQuestions.length + imported.queued.length : 0;
  const projection = { version: 1, viewVersion, asOf, openItems, imported,
    counts: { open: openItems.length + importedOpen, requests: openItems.filter(e => e.kind === 'request' && e.payload.ownerVisible === true).length + (imported?.openRequests.length ?? 0),
      questions: openItems.filter(e => e.kind === 'question').length + (imported?.questions.length ?? 0) + (imported?.terminalQuestions.length ?? 0), active: active.length, waiting: active.filter(e => e.state === 'waiting').length },
    activity: { active, running: active.filter(e => e.state === 'working'), waiting: active.filter(e => e.state === 'waiting'), latestReport: last ? entryView(last) : null } };
  return { conversation, revision: head.revision, viewVersion, asOf, stopped: !!head.stopped, projection,
    task: progress ? JSON.parse(progress.payload).text ?? 'not reported' : 'not reported', pendingReports, rejectedReports,
    entries: entries.map(entryView),
    nextBefore: entries[0]?.ordinal ?? null };
}
