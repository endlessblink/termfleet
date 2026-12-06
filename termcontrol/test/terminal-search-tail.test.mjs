import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, linkSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readTerminalSearchTail as tail } from '../bridge/terminal-search-tail.mjs';

test('bounded tail keeps only whole JSONL entries and ignores trailing writes', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tf-tail-fixture-'));
  const file = path.join(dir, 'fixture.jsonl');
  try {
    const prefix = JSON.stringify({x:'א'.repeat(80)}) + '\n';
    const suffix = '{"text":"שלום"}\nmalformed\n{"partial":';
    writeFileSync(file, prefix + suffix);
    assert.deepEqual(tail(dir,file,Buffer.byteLength(suffix)+2),[{text:'שלום'}]);
    assert.deepEqual(tail(dir,file,4),[]);
    assert.deepEqual(tail(dir,file,0),[]);
    assert.deepEqual(tail(dir,file,2**30),[]);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('rejects outside paths, parent and final symlinks, and hardlinks', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tf-tail-fixture-'));
  try {
    const root = path.join(dir,'root'); mkdirSync(root);
    const outside=path.join(dir,'outside.jsonl'); writeFileSync(outside,'{"private":true}\n');
    const final=path.join(root,'final'); symlinkSync(outside,final);
    const parent=path.join(root,'parent'); symlinkSync(dir,parent);
    const hard=path.join(root,'hard'); linkSync(outside,hard);
    for (const source of [outside,final,path.join(parent,'outside.jsonl'),hard,root]) assert.deepEqual(tail(root,source),[]);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
