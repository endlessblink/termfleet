import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, tinyPicture, until } from './fixture.mjs';

test('existing signed-in identity gates every trial path; ingress defaults held and scope is fixed', async t => {
  const f = await fixture(t, { enabled: false });
  for (const path of ['/app/trial/', '/api/trial-chat/view', '/api/trial-chat/attachments/' + randomUUID()]) assert.equal((await fetch(f.base + path)).status, 401);
  assert.equal((await f.api('/message', { id: randomUUID(), text: 'hello', pictures: [] })).status, 409);
  assert.equal((await f.api('/view?conversation=' + randomUUID())).status, 403);
  assert.equal((await f.api('/stop', {}, { origin: 'https://other.example.test' })).status, 403);
  assert.equal((await f.api('/view')).body.source, 'record-core/1');
});

test('text and picture go to real private core once, render-safe view keeps exact text, fake runner replies', async t => {
  const f = await fixture(t), id = randomUUID();
  const body = { id, text: 'שלום health-coach · 12:30', pictures: [tinyPicture] };
  assert.equal((await f.api('/message', body)).status, 200);
  await f.runner.drain();
  const view = (await f.api('/view')).body.view;
  assert.equal(view.entries.filter(e => e.id === id).length, 1);
  assert.equal(view.entries.find(e => e.id === id).payload.text, body.text);
  assert.ok(view.entries.some(e => e.kind === 'bot-answer' && e.payload.text === 'Your plan is ready.'));
  const attachment = view.entries.find(e => e.kind === 'attachment');
  assert.ok(attachment); assert.equal(attachment.state, 'waiting');
  assert.equal(attachment.payload.location, undefined); assert.equal(attachment.payload.file, undefined);
  const image = await fetch(`${f.base}/api/trial-chat/attachments/${attachment.id}`, { headers: { cookie: f.cookie } });
  assert.equal(image.status, 200); assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal((await f.api('/message', body)).status, 200);
  assert.equal((await f.runner.view()).entries.filter(e => e.id === id).length, 1);
});

test('Stop through gateway ends only owned fake process and holds queued messages', async t => {
  const f = await fixture(t, { hang: true });
  await f.api('/message', { id: randomUUID(), text: 'stop me', pictures: [] });
  await until(() => f.runner.processes.size > 0);
  await f.api('/message', { id: randomUUID(), text: 'hold this', pictures: [] });
  assert.equal((await f.api('/stop', {})).status, 200);
  await f.runner.draining;
  assert.equal(f.runner.processes.size, 0);
  const view = (await f.api('/view')).body.view;
  assert.equal(view.stopped, true);
  assert.ok(view.entries.some(e => e.state === 'held-after-stop'));
  f.runner.env.FIXTURE_HANG = 'no';
  assert.equal((await f.api('/message', { id: randomUUID(), text: 'carry on', pictures: [] })).status, 200);
  await until(async () => (await f.api('/view')).body.view.entries.some(e => e.kind === 'bot-answer' && e.state === 'closed'));
  const after = (await f.api('/view')).body.view;
  assert.equal(after.stopped, false);
  assert.equal(after.entries.filter(e => e.kind === 'bot-answer').length, 1, 'only the new message is answered');
  assert.equal(after.entries.find(e => e.payload.text === 'hold this').state, 'held-after-stop');
});
