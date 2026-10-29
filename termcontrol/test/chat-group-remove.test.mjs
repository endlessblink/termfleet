import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BotGroups } from '../bridge/bot-groups.mjs';

test('removing the chosen group persists its archive and preserves other groups and member histories', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-group-remove-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const member = 'aaaaaaaaaaaa', members = path.join(root, 'bots');
  fs.mkdirSync(members);
  const original = JSON.stringify({ id: member, state: 'working', history: ['original conversation'] });
  fs.writeFileSync(path.join(members, member), original);
  const dir = path.join(root, 'groups');
  const groups = new BotGroups({ dir, now: () => 123, botExists: id => id === member });
  const chosen = groups.create({ name: 'Chosen', members: [member] }).group;
  const other = groups.create({ name: 'Other', members: [member] }).group;
  groups.append(chosen.id, { role: 'operator', text: 'Keep group history' });
  const chat = fs.readFileSync(path.join(groups.folder(chosen.id), 'chat.jsonl'), 'utf8');
  assert.deepEqual(groups.remove(chosen.id), { ok: true });
  const reloaded = new BotGroups({ dir });
  assert.deepEqual(reloaded.list().map(g => g.id), [other.id]);
  assert.equal(fs.readFileSync(path.join(dir, 'archived', `${chosen.id}-123`, 'chat.jsonl'), 'utf8'), chat);
  assert.equal(fs.readFileSync(path.join(members, member), 'utf8'), original);
  assert.match(reloaded.remove(chosen.id).error, /no longer exists/);
});
