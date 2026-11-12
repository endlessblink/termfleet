import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkStalledBots, STALL_AFTER_MS, STALL_EVERY_MS, STALL_SAME_SET_MS } from '../bridge/stall-wake.mjs';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stall-'));
  const bots = new Bots({ dir: path.join(dir, 'bots'), run: async () => ({}) });
  const { bot } = bots.create({ name: 'Desk', cwd: os.tmpdir() });
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  const items = [{ id: 'R-1', status: 'assigned', words: 'fix the serif font', at: 1000, where: null }];
  bots.openWork = () => items;
  return { bots, bot, woke, items };
}

test('a bot with open requests and nothing running is woken after 15 quiet minutes, then at most once an hour', () => {
  const { bots, bot, woke } = setup();
  bots.append(bot.id, { role: 'operator', text: 'fix it' });
  const t0 = Date.now();
  assert.deepEqual(checkStalledBots({ bots, now: t0 + 5 * 60_000 }), [], 'too soon');
  assert.deepEqual(checkStalledBots({ bots, now: t0 + STALL_AFTER_MS + 1000 }), [bot.id]);
  assert.match(woke[0], /R-1/);
  assert.deepEqual(checkStalledBots({ bots, now: t0 + STALL_AFTER_MS + 10 * 60_000 }), [], 'not again within the hour');
  assert.deepEqual(checkStalledBots({ bots, now: t0 + STALL_AFTER_MS + STALL_EVERY_MS + 5000 }), [], 'an unchanged list is not woken again after an hour');
  assert.deepEqual(checkStalledBots({ bots, now: t0 + STALL_AFTER_MS + STALL_SAME_SET_MS + 5000 }), [bot.id], 'but once a day');
});

test('a changed list wakes again after an hour; a request waiting on Noam never wakes the bot', () => {
  const { bots, bot, woke, items } = setup();
  bots.append(bot.id, { role: 'operator', text: 'fix it' });
  const t0 = Date.now() + STALL_AFTER_MS + 1000;
  assert.deepEqual(checkStalledBots({ bots, now: t0 }), [bot.id]);
  items.push({ id: 'R-2', status: 'new', words: 'second thing', at: 1000, where: null });
  assert.deepEqual(checkStalledBots({ bots, now: t0 + STALL_EVERY_MS + 5000 }), [bot.id], 'a new open request changes the list');
  items.length = 0;
  items.push({ id: 'R-3', status: 'waiting', words: 'needs Noam', at: 1000, where: null });
  assert.deepEqual(checkStalledBots({ bots, now: t0 + 3 * STALL_SAME_SET_MS }), [], 'waiting on Noam is not stalled');
  assert.equal(woke.length, 2);
});

test('quiet when a terminal is working on it, when nothing is open, or when switched off', () => {
  const { bots, bot, woke, items } = setup();
  const later = Date.now() + 2 * STALL_AFTER_MS;
  items[0].where = 'terminal-a';
  assert.deepEqual(checkStalledBots({ bots, panes: [{ id: 'terminal-a', turn: 'working' }], now: later }), []);
  assert.deepEqual(checkStalledBots({ bots, now: later, env: { TERMFLEET_STALL_WAKE: '0' } }), []);
  items.length = 0;
  assert.deepEqual(checkStalledBots({ bots, now: later }), []);
  assert.equal(woke.length, 0);
});

test('explicit Stop suppresses the same owner stall reminder across restart, but a new owner request can wake',()=>{
 const {bots,bot,woke,items}=setup();
 bots.append(bot.id,{role:'operator',text:'Do this fixture work'});
 bots.append(bot.id,{role:'bot',text:'The fixture result is available'});
 bots.stop(bot.id);
 const now=Date.now()+2*STALL_AFTER_MS;
 assert.deepEqual(checkStalledBots({bots,now}),[],'Stop must prevent the quiet reminder from restarting the stopped request');
 assert.equal(woke.length,0);
 assert.equal(fs.existsSync(path.join(bots.folder(bot.id),'stall-wake.json')),false,'a suppressed reminder consumes no future wake allowance');
 const restarted=new Bots({dir:bots.dir,run:async()=>({})});restarted.openWork=()=>items;restarted.wake=bots.wake;
 assert.deepEqual(checkStalledBots({bots:restarted,now:now+STALL_SAME_SET_MS}),[],'saved stop remains effective after reconstruction');
 restarted.append(bot.id,{role:'operator',text:'Now continue with a new request'});
 assert.deepEqual(checkStalledBots({bots:restarted,now:now+STALL_SAME_SET_MS}),[bot.id],'an explicit newer request restores ordinary reminder eligibility');
 assert.equal(woke.length,1);
});

test('the final wake boundary respects Stop even when called without the scheduler',()=>{
 const {bots,bot}=setup();bots.append(bot.id,{role:'operator',text:'Fixture'});bots.stop(bot.id);
 bots.wake=Bots.prototype.wake.bind(bots);let drains=0;bots.drain=()=>{drains++;};
 assert.equal(bots.wake(bot.id,'Idle reminder',undefined,{quiet:true,respectOwnerStop:true}).skipped,'owner stopped this work');
 assert.equal(drains,0);assert.equal(bots.queues.get(bot.id)?.length||0,0);
 bots.append(bot.id,{role:'operator',text:'New explicit request'});
 assert.equal(bots.wake(bot.id,'Idle reminder',undefined,{quiet:true,respectOwnerStop:true}).ok,true);
 assert.equal(drains,1);
});

for(const malformed of ['generation','stop-id','bot-id','owner-id','timestamp','unreadable-chat'])test(`stop authority fails closed for ${malformed}`,()=>{
 const {bots,bot,woke}=setup();bots.append(bot.id,{role:'operator',text:'Fixture'});bots.stop(bot.id);
 const saved=bots.read(bot.id);
 if(malformed==='generation')saved.helperStop.generationId='different';
 if(malformed==='stop-id')saved.helperStop.stopId='different';
 if(malformed==='bot-id')saved.helperStop.botId='different';
 if(malformed==='owner-id')delete saved.helperStop.ownerMessageId;
 if(malformed==='timestamp')delete saved.helperStop.at;
 bots.writeHelperState(saved);
 if(malformed==='unreadable-chat')bots.strictTaskChat=()=>{throw Error('fixture unavailable');};
 assert.deepEqual(checkStalledBots({bots,now:Date.now()+2*STALL_AFTER_MS}),[]);assert.equal(woke.length,0);
});
