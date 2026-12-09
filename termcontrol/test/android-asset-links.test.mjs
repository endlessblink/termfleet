import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The Android app (android/) opens this site full screen, without an address bar, only when
// the site vouches for the app at /.well-known/assetlinks.json. Android fetches it without
// the sign-in cookie, so it must load before the sign-in check and name the app's package.
const root = path.resolve(import.meta.dirname, '..');
const server = fs.readFileSync(path.join(root, 'bridge/server.mjs'), 'utf8');
const linksFile = path.join(root, 'app/assetlinks.json');

test('asset links are served before the sign-in check', () => {
  const route = server.indexOf("url.pathname === '/.well-known/assetlinks.json'");
  assert.ok(route > 0, 'the route exists');
  assert.ok(route < server.indexOf('if (!currentUser(req))'), 'it loads before sign-in');
});

test('asset links name the Android app and one signing fingerprint', () => {
  // Read here, not at load, so a version without the file fails this check instead of crashing the whole test.
  assert.ok(fs.existsSync(linksFile), 'the asset links file exists');
  const links = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  const gradle = fs.readFileSync(path.join(root, '../android/app/build.gradle'), 'utf8');
  const app = links.find(entry => entry.target?.namespace === 'android_app');
  assert.ok(app, 'an android_app statement exists');
  assert.deepEqual(app.relation, ['delegate_permission/common.handle_all_urls']);
  assert.match(gradle, new RegExp(`applicationId "${app.target.package_name.replace(/\./g, '\\.')}"`));
  assert.equal(app.target.sha256_cert_fingerprints.length, 1);
  assert.match(app.target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
