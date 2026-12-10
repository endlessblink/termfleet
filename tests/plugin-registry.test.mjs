import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadTsModule(relPath, extraRewrite = (s) => s) {
  const raw = readFileSync(path.join(root, relPath), 'utf8');
  const compiled = ts.transpileModule(extraRewrite(raw), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
}

const storeMod = await loadTsModule('src/plugins/pluginStore.ts', (src) =>
  src
    .replace(/import \{ create \} from "zustand";/, 'const create = (fn) => { let state; const set = (p) => { state = { ...state, ...p }; }; const get = () => state; state = fn(set, get); return { getState: get }; };')
    .replace(/import type .*?;\n/g, ''),
);

const registryMod = await loadTsModule('src/plugins/registry.ts', (src) =>
  src.replace(/import type .*?;\n/g, ''),
);

test('Phase 0: existing users default the 6 original plugins ON and Watchpost off; fresh users default core dev plugins ON and keep per-project hooks opt-in', () => {
  const existing = storeMod.defaultPluginSettings(true);
  assert.deepEqual(existing.enabled, {
    map: true,
    'master-plan': true,
    'agent-providers': true,
    'git-monitor': true,
    termcontrol: true,
    quests: true,
    watchpost: false,
  });

  const fresh = storeMod.defaultPluginSettings(false);
  assert.deepEqual(fresh.enabled, {
    map: true,
    'master-plan': true,
    'agent-providers': true,
    'git-monitor': true,
    termcontrol: false,
    quests: false,
    watchpost: false,
  });
  assert.deepEqual(fresh.masterPlanProjects, {});
});

test('Phase 0: parsePluginSettings merges saved toggles, normalizes per-project master-plan keys, and ignores corrupt JSON', () => {
  const parsed = storeMod.parsePluginSettings(
    JSON.stringify({
      version: 1,
      enabled: { quests: false, 'master-plan': true },
      masterPlanProjects: { '/repo/termfleet///': true, '/repo/other': false },
    }),
    true,
  );
  assert.equal(parsed.enabled.quests, false);
  assert.equal(parsed.enabled['master-plan'], true);
  assert.equal(parsed.enabled['agent-providers'], true);
  assert.equal(parsed.masterPlanProjects['/repo/termfleet'], true);
  assert.equal(parsed.masterPlanProjects['/repo/other'], false);

  const corrupt = storeMod.parsePluginSettings('{not-json', false);
  assert.equal(corrupt.enabled['agent-providers'], true);
  assert.equal(corrupt.enabled.quests, false);
});

test('Phase 1: quests pilot slot loads ONLY when quests plugin is enabled', () => {
  const enabledSlots = registryMod.getEnabledSlotLoaders('headerActions', {
    quests: true,
    watchpost: false,
    'master-plan': true,
    'agent-providers': true,
    termcontrol: true,
  });
  assert.deepEqual(enabledSlots.map((e) => e.id), ['quests']);

  const disabledSlots = registryMod.getEnabledSlotLoaders('headerActions', {
    quests: false,
    watchpost: false,
    'master-plan': true,
    'agent-providers': true,
    termcontrol: true,
  });
  assert.deepEqual(disabledSlots, []);

  const mp = registryMod.getBuiltInPlugin('master-plan');
  assert.equal(mp?.supportsPerProjectToggle, true);
});

test('Phases 2-4: all view plugins are gated cleanly across rail and surface, and DrawingBoardButton is removed from main rail', () => {
  const read = (p) => readFileSync(path.join(root, p), 'utf8');
  assert.match(read('src/components/AgentOperationsBoard.tsx'), /usePluginEnabled\("master-plan"\)/);
  assert.match(read('src/components/ProjectPlansBoard.tsx'), /setMasterPlanProjectEnabled/);
  assert.match(read('src/components/CanvasNodeView.tsx'), /usePluginEnabled\("master-plan"\)/);
  assert.match(read('src/components/CanvasNodeView.tsx'), /usePluginEnabled\("agent-providers"\)/);
  assert.match(read('src/components/SplitPane.tsx'), /usePluginEnabled\("agent-providers"\)/);
  assert.match(read('src/components/Terminal.tsx'), /usePluginEnabled\("agent-providers"\)/);
  assert.match(read('src/components/WorkbenchHeader.tsx'), /usePluginEnabled\("agent-providers"\)/);
  assert.match(read('src/components/WorkspaceSurface.tsx'), /usePluginEnabled\("map"\)/);
  assert.match(read('src/components/WorkspaceSurface.tsx'), /usePluginEnabled\("git-monitor"\)/);
  assert.match(read('src/components/WorkspaceSurface.tsx'), /usePluginEnabled\("termcontrol"\)/);
  assert.match(read('src/components/WorkbenchSidebarSessions.tsx'), /usePluginEnabled\("termcontrol"\)/);

  const rail = read('src/components/WorkbenchSidebarRail.tsx');
  assert.match(rail, /usePluginEnabled\("map"\)/);
  assert.match(rail, /usePluginEnabled\("git-monitor"\)/);
  assert.match(rail, /usePluginEnabled\("termcontrol"\)/);
  assert.match(rail, /usePluginEnabled\("master-plan"\)/);
  assert.doesNotMatch(rail, /<DrawingBoardButton\s*\/>/);
});
