import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as botFolders from '../termcontrol/bridge/bot-folders.mjs';

// S2.164: the search runs in the folder-probe helper, off the bridge's thread, so it answers asynchronously.
test('searchFolders finds nested project directories by name and skips node_modules/.git', async () => {
  assert.equal(typeof botFolders.searchFolders, 'function');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-folder-search-'));
  try {
    const desk = path.join(tmp, 'bots+automation', 'freelance-desk');
    const deskSub = path.join(desk, 'docs');
    const deskOther = path.join(tmp, 'desk-notes');
    const ignored = path.join(tmp, 'node_modules', 'desk-pkg');
    fs.mkdirSync(deskSub, { recursive: true });
    fs.mkdirSync(deskOther, { recursive: true });
    fs.mkdirSync(ignored, { recursive: true });

    const hits = await botFolders.searchFolders(tmp, 'desk');
    assert.deepEqual(
      hits.map((h) => h.name),
      ['desk-notes', 'freelance-desk'],
    );
    assert.ok(!hits.some((h) => h.name === 'docs'));
    assert.ok(hits.some((h) => h.cwd === desk));
    assert.ok(!hits.some((h) => h.cwd.includes('node_modules')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('bot folder picker UI queries /api/bot/folders?q= when typing a project name', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/index.html'), 'utf8');
  assert.match(html, /\/api\/bot\/folders\?q=/);
});
