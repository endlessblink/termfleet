import test from "node:test";
import assert from "node:assert/strict";
import { pendingText, stopAction } from "../app/bot-recovery.mjs";

function fixture() {
  const data = new Map([["tc-bot-draft:a", "newer draft"]]);
  const storage = () => ({
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i],
    getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  });
  return { data, open: (id) => pendingText(id, storage) };
}
test("reload preserves two identities without replacing a draft or crossing bots", () => {
  const { data, open } = fixture(),
    chat = open("a");
  for (const sendId of ["one", "two"])
    chat.remember({ sendId, text: "same text" });
  assert.deepEqual(open("b").pending, []);
  const restored = open("a");
  assert.deepEqual(
    restored.pending.map((e) => e.sendId),
    ["one", "two"],
  );
  assert.ok(
    restored.pending.every(
      (e) => e.state === "failed" && e.uncertain && !e.delivering,
    ),
  );
  restored.reconcile([
    { role: "operator", sendId: "one" },
    { role: "bot", sendId: "two" },
  ]);
  assert.deepEqual(
    open("a").pending.map((e) => e.sendId),
    ["two"],
  );
  restored.remove({ sendId: "missing" });
  assert.equal(restored.pending.length, 1);
  restored.remove(restored.pending[0]);
  assert.deepEqual(open("a").pending, []);
  assert.equal(data.get("tc-bot-draft:a"), "newer draft");
});
test("a pending send cannot be removed underneath a live retry", () => {
  const { open } = fixture();
  open("a").remember({ sendId: "one", text: "test" });
  const chat = open("a");
  chat.pending[0].delivering = true;
  chat.reconcile([{ role: "operator", sendId: "one" }]);
  assert.equal(chat.pending.length, 1);
  chat.remove(chat.pending[0]);
  assert.deepEqual(open("a").pending, []);
});
test("never restore incomplete payloads as plain text", () => {
  const { open } = fixture();
  for (const extra of [
    { files: ["file"] },
    { images: ["image"] },
    { replyTo: {} },
    { answerTo: "q" },
    { listTo: "l" },
    { goAheadTo: "g" },
  ])
    open("a").remember({ sendId: "one", text: "test", ...extra });
  assert.deepEqual(open("a").pending, []);
});
test("blocked tab storage still allows in-memory delivery", () => {
  const chat = pendingText("a", () => {
    throw Error("private");
  });
  const entry = { sendId: "one", text: "test" };
  chat.pending.push(entry);
  chat.remember(entry);
  assert.equal(chat.pending.length, 1);
  chat.remove(entry);
  assert.equal(chat.pending.length, 0);
});

test("stop sends once while busy and ignores a late failure after navigation", async (t) => {
  let finish, calls = 0, current = true, redraws = 0;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "/api/bot/stop");
    assert.deepEqual(JSON.parse(options.body), { id: "a" });
    return new Promise((resolve) => { finish = resolve; });
  };
  const send = {}, stopBtn = {};
  const stop = stopAction({
    id: "a", bar: { dataset: { stopMode: "true" } }, send, stopBtn,
    grow: () => { redraws++; }, current: () => current,
  });
  const attempt = stop();
  await stop();
  assert.equal(calls, 1);
  assert.equal(send.disabled, true);
  assert.equal(stopBtn.disabled, true);
  current = false;
  finish({ ok: false });
  await attempt;
  assert.equal(redraws, 0);
  assert.equal(stopBtn.disabled, false);
});

test("a confirmed stop restores composer state and permits the next action", async (t) => {
  let redraws = 0;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true }) });
  const send = {};
  const stop = stopAction({
    id: "a", bar: { dataset: { stopMode: "true" } }, send,
    grow: () => { send.disabled = false; redraws++; }, current: () => true,
  });
  await stop();
  assert.equal(send.disabled, false);
  await stop();
  assert.equal(redraws, 2);
});
