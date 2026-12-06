import { opendirSync } from 'node:fs';
import path from 'node:path';

const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLLOUT = /^rollout-.*?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;

// Resolve a single bounded source snapshot per search, never one full walk per pane.
export function codexTerminalSearchSources(root, sessionIds, { cap = 8192, maxDepth = 5 } = {}) {
  const targets = new Set(sessionIds.filter(id => typeof id === 'string' && SESSION.test(id)).map(id => id.toLowerCase()));
  const paths = new Map(), ambiguous = new Set();
  if (!targets.size || !Number.isSafeInteger(cap) || cap < 1) return paths;
  let seen = 0;
  const dirs = [{ directory: root, depth: 0 }];
  try {
    while (dirs.length) {
      const { directory, depth } = dirs.pop();
      const dir = opendirSync(directory);
      try {
        let e;
        while ((e = dir.readSync())) {
          if (++seen > cap) return new Map();
          const candidate = path.join(directory, e.name);
          if (e.isDirectory()) {
            if (depth >= maxDepth) return new Map();
            dirs.push({ directory: candidate, depth: depth + 1 });
          } else if (e.isFile()) {
            const id = ROLLOUT.exec(e.name)?.[1].toLowerCase();
            if (!id || !targets.has(id) || ambiguous.has(id)) continue;
            if (paths.has(id)) { paths.delete(id); ambiguous.add(id); }
            else paths.set(id, candidate);
          }
        }
      } finally { dir.closeSync(); }
    }
  } catch { return new Map(); } // incomplete inventory must never guess
  return paths;
}
