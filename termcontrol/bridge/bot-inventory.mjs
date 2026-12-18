import fs from 'node:fs';

// Keep ordinary callers' behavior. The web list must distinguish an unreadable
// directory from an initial installation with no bot directory yet.
export function sortedBots(store, reportFailure) {
  let ids;
  try {
    ids = fs.readdirSync(store.dir).filter(id => /^[0-9a-f]{12}$/.test(id));
  } catch (error) {
    if (reportFailure && error.code !== 'ENOENT') throw error;
    return [];
  }
  return ids.map(id => {
    if (!reportFailure) return store.summary(id);
    try {
      const bot = store.summary(id);
      if (bot) return bot;
    } catch { /* Continue listing the other independent conversations. */ }
    reportFailure();
    return null;
  }).filter(Boolean).sort((a,b) => Number(b.pinned)-Number(a.pinned) || (b.lastAt||0)-(a.lastAt||0));
}

export function createBotInventory({bots,currentPanes,helperState,minutes,models,skills,timeout=300}) {
  let usual;
  return async function inventory() {
    const missing = new Set();
    function optional(key,read) {
      try { return read(); } catch { missing.add(key); return undefined; }
    }
    const rows = bots.list({onUnavailable:()=>missing.add('bots')});
    if (!rows.length && missing.has('bots')) throw Error('Bot records unavailable');
    let timer;
    let panes;
    try {
      panes = await Promise.race([
        Promise.resolve().then(()=>currentPanes()).then(r=>r.panes),
        new Promise(resolve=>{timer=setTimeout(resolve,timeout);}),
      ]);
    } catch { /* Terminal inventory is independent of the bot directory. */ }
    finally { clearTimeout(timer); }
    if (!Array.isArray(panes)) missing.add('panes');
    if (rows.length && (!usual || Date.now()-usual.at>60000)) {
      const value = optional('duration',()=>minutes(rows[0].id));
      if (value !== undefined) usual = {at:Date.now(),value};
    }
    const listed=rows.map(bot=>({
      ...bot,
      ...(Array.isArray(panes) ? optional('helpers',()=>helperState(bot,panes,Date.now(),{bots})) : {}),
      helperUsualMinutes:usual?.value,
    }));
    const result={
      bots:listed,groups:optional('groups',()=>bots.groups.list()),
      archived:optional('archived',()=>bots.archived()),
      models:optional('models',models),skillsWaiting:optional('skills',skills),
    };
    if (missing.size) result.unavailable=[...missing];
    return result;
  };
}
