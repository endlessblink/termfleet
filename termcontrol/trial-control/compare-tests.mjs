#!/usr/bin/env node
import { readFileSync } from 'node:fs';

function results(path) {
  const text = readFileSync(path, 'utf8');
  const counts = Object.fromEntries([...text.matchAll(/^# (tests|pass|fail|cancelled|skipped) (\d+)$/gm)].map(match => [match[1], Number(match[2])]));
  const names = new Map();
  for (const match of text.matchAll(/^\s*not ok \d+ - (.+)$/gm)) {
    const name = match[1].replace(/^.*?\/(termcontrol|tests)\/(.*\.test\.mjs)$/, '$1/$2');
    names.set(name, (names.get(name) || 0) + 1);
  }
  return { counts, names };
}
const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) throw Error('Usage: node compare-tests.mjs <parent.tap> <working.tap>');
const before = results(beforePath), after = results(afterPath);
const difference = (left, right) => [...left].flatMap(([name, count]) => count > (right.get(name) || 0) ? [{ name, count: count - (right.get(name) || 0) }] : []);
console.log(JSON.stringify({ parent: before.counts, working: after.counts,
  introduced: difference(after.names, before.names), absent: difference(before.names, after.names),
  shared: [...after.names].filter(([name]) => before.names.has(name)).map(([name, count]) => ({ name, count: Math.min(count, before.names.get(name)) })),
}, null, 2));
