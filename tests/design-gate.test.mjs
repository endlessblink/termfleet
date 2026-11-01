import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { designDecision, recordSkill, designKind, isDesignFile } from '../scripts/lib/design-gate.mjs';

const marker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dg-')), 'm.json');
const edit = (file) => ({ tool_name: 'Edit', session_id: 's1', tool_input: { file_path: file } });
test('design files and design pictures are recognised; code is not', () => {
  assert.equal(designKind(edit('/r/termcontrol/app/index.html')), 'file');
  assert.equal(designKind(edit('/r/termcontrol/trial-chat/design-a.css')), 'file');
  assert.equal(designKind(edit('/r/docs/design/chat-mockups/index.html')), 'file');
  assert.equal(designKind({ tool_name: 'Bash', tool_input: { command: '~/.claude/bin/codex-image "a hero"' } }), 'picture');
  assert.equal(designKind({ tool_name: 'mcp__higgsfield__generate_image', tool_input: {} }), 'picture');
  assert.equal(designKind({ tool_name: 'Bash', tool_input: { command: 'cd /x && ~/.claude/bin/codex-image "hero"' } }), 'picture');
  assert.equal(designKind({ tool_name: 'Bash', tool_input: { command: 'echo the gate also covers the picture tool codex-image today' } }), null, 'text that mentions a tool is not a picture');
  assert.equal(designKind(edit('/r/termcontrol/bridge/bots.mjs')), null);
  assert.equal(isDesignFile('/r/notes.md'), false);
});
test('refused without the skill, allowed after it was loaded in this session, refused again for another session or when old', () => {
  assert.equal(designDecision(edit('/r/termcontrol/app/index.html'), { marker }).allow, false);
  assert.match(designDecision(edit('/r/x.css'), { marker }).message, /impeccable/i);
  assert.equal(recordSkill({ tool_name: 'Skill', session_id: 's1', tool_input: { skill: 'impeccable' } }, { marker }), true);
  assert.equal(designDecision(edit('/r/x.css'), { marker }).allow, true);
  assert.equal(designDecision({ ...edit('/r/x.css'), session_id: 's2' }, { marker }).allow, false);
  assert.equal(designDecision(edit('/r/x.css'), { marker, now: Date.now() + 5 * 3600_000 }).allow, false);
});
test('only the Impeccable skill unlocks it', () => {
  const m2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dg2-')), 'm.json');
  assert.equal(recordSkill({ tool_name: 'Skill', tool_input: { skill: 'polish' } }, { marker: m2 }), false);
  assert.equal(designDecision(edit('/r/x.css'), { marker: m2 }).allow, false);
});
