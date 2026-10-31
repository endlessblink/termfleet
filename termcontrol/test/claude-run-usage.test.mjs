import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// S2.2: the meter is true from a Claude run's own output, with no terminal session open.
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-usage-')), 'usage', 'claude.json');
process.env.TC_CLAUDE_USAGE_FILE = file;
process.env.TC_PROVIDER_STATE_FILE = path.join(path.dirname(file), 'provider-state.json');
const { recordClaudeRunUsage, claudeUsageFrom } = await import('../bridge/usage-limits.mjs');
const { parseBrainLine } = await import('../bridge/bots.mjs');

const SOON = Math.floor(Date.now() / 1000) + 3600;
// shape copied from a real run log on this PC
const event = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: SOON, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 0.4, resetsAt: SOON }, seven_day: { utilization: 0.18, resetsAt: SOON + 86400 } } } };

test('a run event writes a fresh reading the meter shows', () => {
  parseBrainLine('claude', JSON.stringify(event));
  const rec = JSON.parse(fs.readFileSync(process.env.TC_PROVIDER_STATE_FILE, 'utf8')).usage.claude;
  const u = claudeUsageFrom(rec, rec.observedAt + 1000);
  assert.equal(u.known, true);
  assert.equal(u.windows.find((w) => w.kind === 'fiveHour').remainingPercent, 60);
  assert.equal(u.windows.find((w) => w.kind === 'weekly').remainingPercent, 82);
});
test('events without usable numbers write nothing and a rejected one still reports the limit', () => {
  assert.equal(recordClaudeRunUsage({ status: 'allowed' }), false);
  assert.equal(recordClaudeRunUsage({ unifiedWindows: { five_hour: { utilization: 7 } } }), false);
  const out = parseBrainLine('claude', JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1792600200 } }));
  assert.equal(out.limit.text, 'usage limit reached');
});

test('the reading lands in the one provider-state file and the meter reads it from there', () => {
  recordClaudeRunUsage(event.rate_limit_info);
  const kept = JSON.parse(fs.readFileSync(process.env.TC_PROVIDER_STATE_FILE, 'utf8'));
  assert.equal(kept.usage.claude.source, 'claude-run');
  assert.equal(kept.usage.claude.rate_limits.five_hour.used_percentage, 40);
});
