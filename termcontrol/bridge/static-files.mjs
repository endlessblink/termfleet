import fs from 'node:fs';
import path from 'node:path';

/** The phone app's own files (moved out of server.mjs, 10 Dec 2026). */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };

export function createStaticFiles({ appDir, json }) {
  return function serveStatic(res, name) {
    const file = path.join(appDir, name);
    if (!file.startsWith(appDir) || !fs.existsSync(file)) return json(res, 404, { error: 'not found' });
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      // Phones hold on to a page for a long time. Without this you keep using
      // last week's app and every fix looks like it never shipped.
      'cache-control': 'no-store, must-revalidate',
      pragma: 'no-cache',
      expires: '0',
    });
    res.end(body);
  };
}
