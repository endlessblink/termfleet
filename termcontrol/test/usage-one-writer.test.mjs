import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-one-writer-'));
const inbox = path.join(dir, 'usage', 'claude.json');
process.env.TC_CLAUDE_USAGE_FILE = inbox;
process.env.TC_PROVIDER_STATE_FILE = path.join(dir, 'provider-state.json');
const { recordClaudeRunUsage, readUsageLimits } = await import('../bridge/usage-limits.mjs');
const SOON = Math.floor(Date.now() / 1000) + 3600;

test('a bot run writes only the one record, never the status line inbox', () => {
  assert.equal(recordClaudeRunUsage({ unifiedWindows: { five_hour: { utilization: 0.4, resetsAt: SOON } } }), true);
  assert.equal(fs.existsSync(inbox), false, 'the legacy copy is no longer written');
  assert.equal(JSON.parse(fs.readFileSync(process.env.TC_PROVIDER_STATE_FILE, 'utf8')).usage.claude.source, 'claude-run');
});
test('a newer status line reading is ingested into the one record, an older one is ignored', () => {
  fs.mkdirSync(path.dirname(inbox), { recursive: true });
  fs.writeFileSync(inbox, JSON.stringify({ observedAt: Date.now() + 5, rate_limits: { five_hour: { used_percentage: 70, resets_at: SOON } } }));
  const claude = readUsageLimits().providers.find((p) => p.id === 'claude');
  assert.equal(claude.windows.find((w) => w.kind === 'fiveHour').remainingPercent, 30);
  assert.equal(JSON.parse(fs.readFileSync(process.env.TC_PROVIDER_STATE_FILE, 'utf8')).usage.claude.source, 'status-line');
  fs.writeFileSync(inbox, JSON.stringify({ observedAt: 1, rate_limits: { five_hour: { used_percentage: 1, resets_at: SOON } } }));
  readUsageLimits();
  assert.equal(JSON.parse(fs.readFileSync(process.env.TC_PROVIDER_STATE_FILE, 'utf8')).usage.claude.rate_limits.five_hour.used_percentage, 70);
});
