// S2.76: every terminal an agent or a test started must trace to someone who asked for it. This reads the
// backend's own start records (child-requests/*.intake.json) and answers, for each, who owns it. It never
// closes anything: it lists, and closing is Noam's button.
import fs from 'node:fs';
import path from 'node:path';

const GRACE_MS = 2 * 60_000;

/** Pure. `records`: parsed intake records. `owners`: { helperPanes:Set, livePanes:Set (daemon sessions still running), askedBy:Map(requestId -> who) }. */
export function auditUnaskedTerminals({ records = [], owners = {}, now = Date.now() } = {}) {
  const helperPanes = owners.helperPanes || new Set();
  const live = owners.livePanes || new Set();
  const askedBy = owners.askedBy || new Map();
  const findings = [];
  for (const r of records) {
    if (!r || !['started', 'attached'].includes(r.state)) continue;
    const age = now - Number(r.startedAt || 0);
    if (age < GRACE_MS) continue;
    const pane = r.childPaneId;
    const owner = helperPanes.has(pane) ? 'bot-helper' : askedBy.get(r.requestId) || (r.parentPaneId && live.has(r.parentPaneId) ? 'live-parent' : null);
    const title = String(r.request?.title || r.request?.task || '').replace(/\s+/g, ' ').slice(0, 80);
    if (!owner) findings.push({ requestId: r.requestId, pane, provider: r.provider, kind: live.has(pane) ? 'no-owner' : 'dead-no-owner', title, ageMin: Math.round(age / 60_000) });
    else if (!live.has(pane)) findings.push({ requestId: r.requestId, pane, provider: r.provider, kind: 'dead', owner, title, ageMin: Math.round(age / 60_000) });
  }
  return findings;
}

/** Reads the real records and owners from disk; `live` is the set of running daemon session ids. */
export function readOwnership({ requestsDir, botsDir, live }) {
  const records = [];
  try {
    for (const name of fs.readdirSync(requestsDir)) {
      if (!name.endsWith('.intake.json')) continue;
      try { records.push(JSON.parse(fs.readFileSync(path.join(requestsDir, name), 'utf8'))); } catch { /* partial file */ }
    }
  } catch { /* no folder yet */ }
  const helperPanes = new Set();
  try {
    for (const id of fs.readdirSync(botsDir)) {
      try { for (const h of JSON.parse(fs.readFileSync(path.join(botsDir, id, 'helpers.json'), 'utf8'))) if (h?.paneId) helperPanes.add(h.paneId); } catch { /* none */ }
    }
  } catch { /* none */ }
  return { records, owners: { helperPanes, livePanes: live || new Set(), askedBy: new Map() } };
}

/** One sweep: read the real records, audit, write the result file. Never throws into the sweep. */
export function writeUnaskedAudit({ panes = [], file, requestsDir, botsDir, now = Date.now() }) {
  try {
    const live = new Set(panes.filter((p) => p?.alive !== false && p?.exited !== true).map((p) => p.id));
    const { records, owners } = readOwnership({ requestsDir, botsDir, live });
    const findings = auditUnaskedTerminals({ records, owners, now });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ at: now, count: findings.length, findings }));
    fs.renameSync(`${file}.tmp`, file);
    return findings;
  } catch { return []; }
}
