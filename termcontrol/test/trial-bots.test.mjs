import test from 'node:test';
import assert from 'node:assert/strict';
import { routeTrialUrl, configuredBotIds, withNewBaseBots } from '../bridge/trial-bots.mjs';
import { withNewBaseBot } from '../bridge/trial-list.mjs';

const u = (s) => new URL(s, 'http://x');
test('the coach keeps its original addresses', () => {
  assert.equal(routeTrialUrl(u('/app/trial/')).botId, null);
  assert.equal(routeTrialUrl(u('/api/trial-chat/view?limit=60')).botId, null);
});
test('another bot is addressed by its id and the handler sees the plain path', () => {
  const page = routeTrialUrl(u('/app/trial/?bot=6986898abbcb'));
  assert.equal(page.botId, '6986898abbcb');
  const api = routeTrialUrl(u('/api/trial-chat/b/6986898abbcb/view?limit=60'));
  assert.equal(api.botId, '6986898abbcb');
  assert.equal(api.url.pathname, '/api/trial-chat/view');
  assert.equal(api.url.search, '?limit=60');
  assert.equal(routeTrialUrl(u('/api/trial-chat/b/6986898abbcb/switch')).url.pathname, '/api/trial-chat/switch');
});
test('a malformed id is refused, never guessed', () => {
  assert.equal(routeTrialUrl(u('/api/trial-chat/b/zz/view')).invalid, true);
  assert.equal(routeTrialUrl(u('/app/trial/?bot=../../x')).invalid, true);
});
test('configured ids are cleaned', () => {
  assert.deepEqual(configuredBotIds(' 6986898abbcb, nope,6986898abbcb,c0075cf70f9b '), ['6986898abbcb', 'c0075cf70f9b']);
  assert.deepEqual(configuredBotIds(undefined), []);
});
test('only bots whose switch is on get the new-screen flag', () => {
  const listed = [{ id: 'aaaaaaaaaaaa' }, { id: 'bbbbbbbbbbbb' }];
  const out = withNewBaseBots(listed, [{ botId: 'aaaaaaaaaaaa', state: { mode: 'on', bot: 'aaaaaaaaaaaa' } }, { botId: 'bbbbbbbbbbbb', state: { mode: 'off' } }], [], withNewBaseBot);
  assert.equal(out[0].trial, true);
  assert.equal(out[1].trial, undefined);
});
