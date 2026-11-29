import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveTerminalState,
  cleanTerminalHeadline,
  terminalStatusPresentation,
  phoneTerminalCss,
} from '../app/terminal-state.mjs';

const uiEn = (en) => en;
const uiHe = (_en, he) => he;

test('S2.90: a finished/exited helper never reads Connection unknown even if processState is unknown', () => {
  const pane = { id: 't1', provider: 'codex', alive: false, turn: 'finished', processState: 'unknown' };
  assert.equal(resolveTerminalState(pane), 'exited');
  const pres = terminalStatusPresentation(pane, uiEn);
  assert.equal(pres.label, 'Finished');
  assert.notEqual(pres.state, 'unknown');
});

test('S2.126 R-37383: a working Codex helper shows Working (never Connection unknown) and never uses Prompt submitted as headline', () => {
  const pane = {
    id: 't2',
    provider: 'codex',
    project: 'termfleet',
    title: 'Prompt submitted',
    task: 'Build startup question policy',
    producing: true,
    turn: 'unknown',
    processState: 'unknown',
  };
  assert.equal(resolveTerminalState(pane), 'working');
  assert.equal(terminalStatusPresentation(pane, uiHe).label, 'עובד');
  assert.equal(cleanTerminalHeadline(pane, (x) => x, uiEn), 'Build startup question policy');
});

test('S2.126 R-37381: an unreachable/stopped helper shows Stopped with plain reason instead of silent idle', () => {
  const pane = {
    id: 't3',
    provider: 'codex',
    project: 'termfleet',
    turn: 'idle',
    alive: true,
    inputReach: { ok: false, code: 'nested-sub-agent', reason: 'one of its sub-agents started a sub-agent of its own' },
  };
  assert.equal(resolveTerminalState(pane), 'stopped');
  const pres = terminalStatusPresentation(pane, uiHe);
  assert.equal(pres.label, 'עצר');
  assert.match(pres.reason, /sub-agent/i);
});

test('S2.126: true daemon disconnect still reports Status unclear (unknown)', () => {
  const pane = { id: 't4', provider: 'codex', connection: 'unavailable', turn: 'working' };
  assert.equal(resolveTerminalState(pane), 'unknown');
  assert.equal(terminalStatusPresentation(pane, uiHe).label, 'המצב לא ברור');
});

test('S2.127: phone terminal CSS enforces compact header and 16.5px/1.7 readable chat text and is wired in index.html', () => {
  assert.match(phoneTerminalCss, /@media \(max-width: 720px\)/);
  assert.match(phoneTerminalCss, /font-size:16\.5px/);
  assert.match(phoneTerminalCss, /line-height:1\.7/);
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../app/index.html'), 'utf8');
  assert.match(html, /import \{ resolveTerminalState, cleanTerminalHeadline, terminalStatusPresentation, phoneTerminalCss \} from '\/app\/terminal-state\.mjs';/);
  assert.match(html, /phoneTerminalCss/);
});
