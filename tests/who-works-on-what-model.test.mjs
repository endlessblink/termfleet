import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcPath = path.join(root, 'src/lib/whoWorksOnWhatModel.ts');
const compiled = ts.transpileModule(readFileSync(srcPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('S2.132 desktop: groupTasksForWhoWorksOnWhat buckets needs-decision, in-folder, and in-project cleanly', () => {
  const res = mod.groupTasksForWhoWorksOnWhat([
    { id: 'S2.106', title: 'Startup questions', status: 'review', owner: 'Codex' },
    { id: 'S2.132', title: 'Who works on what', status: 'in_progress', owner: 'Antigravity' },
    { id: 'S2.133', title: 'Task picker redesign', status: 'done', owner: 'Antigravity' },
    { id: 'S2.1', title: 'Needs approval', status: 'planned', owner: 'Claude', waitingOnNoam: true },
    { id: 'S2.99', title: 'Future planned', status: 'planned', owner: 'Claude' },
  ]);
  assert.deepEqual(res.needsDecision.map((x) => x.id), ['S2.106', 'S2.1']);
  assert.deepEqual(res.inFolder.map((x) => x.id), ['S2.132']);
  assert.deepEqual(res.inProject.map((x) => x.id), ['S2.133']);
  assert.equal(res.needsDecision[0].initial, 'X');
  assert.equal(res.inFolder[0].initial, 'A');
});
