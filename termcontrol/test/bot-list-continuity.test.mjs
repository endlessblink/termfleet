import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Bots } from '../bridge/bots.mjs';

test('a broken neighbor cannot hide a readable conversation from the web inventory', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-list-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const healthy = '111111111111';
  const broken = '222222222222';
  for (const id of [healthy, broken]) fs.mkdirSync(path.join(dir, id));
  const store = {
    dir,
    summary(id) {
      if (id === broken) throw Error('damaged bot record');
      return {id};
    },
  };
  let failures = 0;
  const list = () => Bots.prototype.list.call(store, {onUnavailable: () => failures++});
  let visible;
  assert.doesNotThrow(() => { visible = list(); }, 'a broken record must not abort the whole list');
  assert.deepEqual(visible, [{id:healthy}]);
  assert.equal(failures, 1);
  store.summary = id => ({id});
  assert.deepEqual(list().map(b => b.id).sort(), [healthy, broken]);
  assert.equal(failures, 1);
});
