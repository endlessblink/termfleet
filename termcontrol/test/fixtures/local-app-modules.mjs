import fs from 'node:fs';
import assert from 'node:assert/strict';

// API-only mocks must not replace the application's real module graph with JSON.
export function localAppModule(route) {
  const pathname = new URL(route.request().url()).pathname;
  if (!pathname.startsWith('/app/') || !pathname.endsWith('.mjs')) return null;
  const root = new URL('../../app/', import.meta.url);
  const file = new URL(pathname.slice('/app/'.length), root);
  if (!file.href.startsWith(root.href) || !fs.existsSync(file)) return route.fulfill({status:404,body:''});
  return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(file,'utf8')});
}

export function checkAppModules(page) {
  const errors = [], loaded = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const pathname = new URL(response.url()).pathname;
    if (!pathname.startsWith('/app/') || !pathname.endsWith('.mjs')) return;
    if (response.ok() && /javascript/.test(response.headers()['content-type'] || '')) loaded.add(pathname);
    else errors.push('Application module was not served as JavaScript: '+pathname);
  });
  return () => {
    assert.deepEqual(errors, [], 'the real application module graph must execute without page errors');
    for (const file of ['interactive-question-contract.mjs','reply-content.mjs','task-card.mjs'])
      assert.ok(loaded.has('/app/'+file), 'real application dependency loaded: '+file);
  };
}
