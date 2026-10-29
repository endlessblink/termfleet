// One bounded readback through the product's existing loopback sign-in route.
// No pages, persistent browser profile, auth files, cookie values or transcripts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { request } from 'playwright';
const origin = 'http://127.0.0.1:7810';
const context = await request.newContext({ baseURL: origin });
try {
  // This is the existing local product route; do not forge browser headers or
  // follow its redirect into an application page that could trigger other work.
  const signIn = await context.get('/embed', { maxRedirects: 0 });
  assert.equal(signIn.status(), 302, 'Existing local product sign-in must succeed without bypass');
  const response = await context.get('/api/action-evidence?bot_id=315a7bfa1cef&request_id=audit-runtime-metadata-no-matching-request');
  assert.equal(response.status(), 200, 'Runtime evidence remains owner-authenticated');
  const payload = await response.json();
  assert.equal(payload.scope.bot_id, '315a7bfa1cef');
  assert.deepEqual(payload.events, [], 'The exact nonmatching scope must exclude action content');
  const runtime = payload.runtime;
  assert.ok(Number.isInteger(runtime.pid));
  assert.match(runtime.source_sha256, /^[a-f0-9]{64}$/);
  const proof = { observedAt: new Date().toISOString(), kind: 'authenticated-live-runtime-metadata',
    authProvenance: 'Existing loopback /embed route, no forged headers, API-only headless memory session; not a human sign-in.',
    credentialFilesRead: false, cookieValuesReadOrPrinted: false, privateTranscriptsRead: false,
    runtime: { pid: runtime.pid, loaded_at: runtime.loaded_at, source_sha256: runtime.source_sha256,
      paused: runtime.automatic_actions?.paused, protocol: runtime.automatic_actions?.protocol,
      maintenance: runtime.automatic_actions?.maintenance ?? null },
    scope: 'Loaded server identity and maintenance metadata only; no signal, reload, work admission or product-completion inference.' };
  fs.writeFileSync('docs/audits/2026-10-29-lifecycle/live-runtime-metadata-proof.json', JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify(proof));
  if (process.argv.includes('--hold')) {
    // Keep only this legitimate session in memory for a separately authorized
    // transition. Input cannot signal/restart or choose arbitrary routes.
    const input = createInterface({ input: process.stdin });
    const timer = setTimeout(() => input.close(), 20 * 60_000);
    try {
      console.log('Read-only session held; commands: identity, exit.');
      for await (const command of input) {
        if (command === 'exit') break;
        if (command !== 'identity') { console.log('Unknown read-only command.'); continue; }
        try {
          const response = await context.get('/api/maintenance/identity', { timeout: 5000 });
          if (response.status() !== 200) { console.log(JSON.stringify({ status: response.status(), verified: false })); continue; }
          const value = await response.json();
          assert.equal(value.mode, 'startup-maintenance');
          assert.equal(value.normalServerLoaded, false);
          assert.equal(value.dispatchEnabled, false);
          assert.equal(value.recoveryEnabled, false);
          assert.match(value.source_sha256, /^[a-f0-9]{64}$/);
          const readback = { observedAt: new Date().toISOString(), kind: 'authenticated-maintenance-readback',
            pid: value.pid, loaded_at: value.loaded_at, mode: value.mode, source_sha256: value.source_sha256,
            normalServerLoaded: value.normalServerLoaded, dispatchEnabled: value.dispatchEnabled,
            recoveryEnabled: value.recoveryEnabled, legacyOutcomes: value.legacyOutcomes };
          fs.writeFileSync('docs/audits/2026-10-29-lifecycle/live-maintenance-readback.json', JSON.stringify(readback, null, 2) + '\n');
          console.log(JSON.stringify(readback));
        } catch { console.log(JSON.stringify({ verified: false, error: 'Maintenance identity unavailable or contract mismatch.' })); }
      }
    } finally { clearTimeout(timer); input.close(); }
  }
} finally { await context.dispose(); }
