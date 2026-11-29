import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  agentInitial,
  parseWorkOverview,
  renderWhoWorksOnWhatHtml,
} from '../app/who-works-on-what.mjs';

test('S2.132: parseWorkOverview groups needs-decision, in-folder, in-project, and counts finished folders', () => {
  const lines = [
    'Codex: Reliable request boundaries — cannot be joined, needs a decision (since 29 Nov 14:10)',
    "Claude: Who works on what — still only in that agent's folder",
    "Antigravity: Smooth map scroll — still only in that agent's folder",
    'Codex: Board claims — inside the project',
  ];
  const folderLines = [
    'main checkout\t/repo\tthe project itself; never cleaned',
    'finished\t.worktrees/old-1\tnobody holds it',
    'finished\t.worktrees/old-2\tnobody holds it',
    'in use\t.worktrees/active\theld by codex',
  ];
  const parsed = parseWorkOverview(lines, folderLines);
  assert.equal(parsed.needsDecision.length, 1);
  assert.equal(parsed.needsDecision[0].initial, 'X');
  assert.equal(parsed.inFolder.length, 2);
  assert.equal(parsed.inProject.length, 1);
  assert.equal(parsed.finishedFolders, 2);
  assert.equal(agentInitial('Antigravity'), 'A');
  assert.equal(agentInitial('Claude'), 'C');
});

test('S2.132 & S2.106: renderWhoWorksOnWhatHtml renders approved Hebrew variant B and index.html wires startup-questions + who-works-on-what', () => {
  const html = renderWhoWorksOnWhatHtml(
    {
      project: 'termfleet',
      lines: [
        'Codex: Request boundaries — cannot be joined, needs a decision (since 29 Nov 14:10)',
        "Antigravity: Task picker — still only in that agent's folder",
        'Claude: Coach record — inside the project',
      ],
      folderLines: ['finished\t.worktrees/a\tdone'],
    },
    (_en, he) => he,
  );
  assert.match(html, /מי עובד על מה/);
  assert.match(html, /צריך החלטה/);
  assert.match(html, /עדיין בתיקייה של הסוכן/);
  assert.match(html, /בתוך הפרויקט/);
  assert.match(html, /1 תיקיות עבודה גמורות אפשר לנקות/);

  const appHtml = fs.readFileSync(path.resolve(import.meta.dirname, '../app/index.html'), 'utf8');
  assert.match(appHtml, /\/app\/startup-questions\.mjs/);
  assert.match(appHtml, /\/app\/startup-questions\.css/);
  assert.match(appHtml, /\/app\/who-works-on-what\.mjs/);
});
