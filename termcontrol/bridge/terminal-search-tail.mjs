import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { TERMINAL_SEARCH_MAX_BYTES_PER_PANE } from './terminal-search.mjs';

const within = (root, file) => {
  const relative = path.relative(root, file);
  return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

// This Linux adapter reads only complete JSONL records from a uniquely resolved source.
export function readTerminalSearchTail(root, source, cap = TERMINAL_SEARCH_MAX_BYTES_PER_PANE) {
  if (process.platform !== 'linux' || typeof source !== 'string' || !Number.isSafeInteger(cap) ||
      cap < 1 || cap > TERMINAL_SEARCH_MAX_BYTES_PER_PANE) return [];
  let fd;
  try {
    const base = realpathSync(root);
    const absolute = path.resolve(source);
    const resolved = realpathSync(absolute);
    if (resolved !== absolute || !within(base, resolved)) return [];
    fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || realpathSync('/proc/self/fd/' + fd) !== resolved) return [];
    const start = Math.max(0, opened.size - cap);
    const bytes = Buffer.alloc(opened.size - start);
    let n = 0;
    while (n < bytes.length) {
      const count = readSync(fd, bytes, n, bytes.length - n, start + n);
      if (!count) return [];
      n += count;
    }
    if (realpathSync('/proc/self/fd/' + fd) !== resolved) return [];
    const first = start ? bytes.indexOf(10) + 1 : 0;
    const last = bytes.lastIndexOf(10);
    if ((start && !first) || last < first) return [];
    return bytes.toString('utf8', first, last).split('\n').flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch { return []; }
  finally { if (fd !== undefined) closeSync(fd); }
}
