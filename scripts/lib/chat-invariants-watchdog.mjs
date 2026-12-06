// Layer 1 (E2E Dogfood Gate): Read-only Runtime Invariant Watchdog for TermControl chats.
// Evaluates high-signal silent-failure invariants across recent bot history so
// protocol tag leaks, masked OAuth failures, blocked system taps, and English system
// boxes in Hebrew chats surface immediately in `npm run doctor`.
import fs from 'node:fs';
import path from 'node:path';

const RAW_TAG = /\[\/?(?:question|שאלה|checklist|רשימה|done-when|order-done)\]|\[done:\s*R-\d+/i;
const OAUTH_ERR = /failed to authenticate|oauth session expired|authentication_failed|invalid_grant/i;
const EN_SYSTEM_BOX = /I could not write a reply that passes the reply checks|Your message has been waiting more than 3 minutes|I could not start this message of yours/i;
const HEBREW = /[\u0590-\u05ff]/;

function stripCodeFences(text) {
  return String(text || '').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, '');
}

export function scanChatInvariants(configDir, { windowMs = 48 * 3_600_000, now = Date.now() } = {}) {
  const cutoff = now - windowMs;
  const issues = [];
  const botsDir = path.join(configDir, 'bots');
  if (fs.existsSync(botsDir)) {
    for (const entry of fs.readdirSync(botsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(botsDir, entry.name);
      const chatPath = path.join(dir, 'chat.jsonl');
      if (!fs.existsSync(chatPath)) continue;
      let botName = entry.name;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, 'bot.json'), 'utf8'));
        if (meta?.name) botName = meta.name;
      } catch { /* fallback to dir id */ }
      let rows = [];
      try {
        rows = fs.readFileSync(chatPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      } catch (err) {
        issues.push({ code: 'UNREADABLE_CHAT', bot: botName, detail: String(err?.message || err).slice(0, 120) });
        continue;
      }
      const isHebrewBot = rows.slice(-40).some((r) => r.role === 'operator' && HEBREW.test(String(r.text || '')));
      for (const row of rows) {
        if (Number(row.at || 0) < cutoff) continue;
        if (row.role === 'bot' && typeof row.text === 'string' && RAW_TAG.test(stripCodeFences(row.text))) {
          issues.push({ code: 'RAW_TAG_LEAKED', bot: botName, id: row.id, at: row.at });
        }
        if (row.role === 'error' && row.publication?.stage === 'reply-language' && OAUTH_ERR.test(String(row.publication?.draft || ''))) {
          issues.push({ code: 'OAUTH_MASKED_AS_REPLY', bot: botName, id: row.id, at: row.at });
        }
        if (isHebrewBot && (row.role === 'error' || row.role === 'needs-you' || row.ownerHold) && EN_SYSTEM_BOX.test(String(row.text || row.question?.text || ''))) {
          issues.push({ code: 'ENGLISH_SYSTEM_BOX_IN_HEBREW_CHAT', bot: botName, id: row.id, at: row.at });
        }
      }
    }
  }
  const tapPath = path.join(configDir, 'tap-trace.jsonl');
  if (fs.existsSync(tapPath)) {
    try {
      for (const line of fs.readFileSync(tapPath, 'utf8').split('\n').filter(Boolean)) {
        const row = JSON.parse(line);
        if (Number(row.at || 0) < cutoff) continue;
        if (row.kind === 'send-failed' && /preview link/i.test(String(row.why || ''))) {
          issues.push({ code: 'BLOCKED_SYSTEM_TAP', bot: 'phone-ui', detail: `${row.button || ''}: ${row.why}`, at: row.at });
        }
      }
    } catch { /* ignore unreadable tap trace */ }
  }
  return issues;
}
