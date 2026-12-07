// The chat journeys of `npm run usable`: what a normal day with the bot chat is for him, pressed through the
// real app in a headless browser. Each journey says in plain words what he would experience when it fails.
// The list and the pass rules are explained in docs/usable/daily-journeys.md; the ids match.
//
// A journey gets `j` (see run.mjs): j.see(page, label, opts) reads and judges the screen and keeps a picture,
// j.expect(ok, sentence) records one pass rule, j.decisive(label) marks the picture that shows the verdict,
// j.cannot(reason) ends it as could-not-run.
import fs from 'node:fs';
import path from 'node:path';

const INCOME = '99d8f8a371b9';
const BOOK = '87343f93b7f1';
const ok = (text) => ({ delayMs: 4000, steps: ['ls', 'cat notes.md'], text });
const ANSWER = 'היו החודש 3 הכנסות: משכורת 12,400 ₪, החזר מס 1,150 ₪ ומלגה 2,000 ₪. יחד 15,550 ₪.';
const BOOK_ANSWER = 'העמוד הבא מתחיל בשורה: הרובוטים בנו עיר שקטה ליד הים, וכל בוקר הם סופרים את הגלים.';
const QUESTION = 'איזו כותרת לבחור לעמוד הבא?\n\n[question]\nאיזו כותרת לבחור לעמוד הבא?\n- עיר של רובוטים (מומלץ)\n- הרובוט שסופר גלים\n[/question]';
const stamp = () => String(Date.now() % 100000);

export const JOURNEYS = [
  {
    id: 'C01', core: true, size: 'phone', title: 'Open the app on the phone and see what needs him',
    async run(j, { world, phone }) {
      const t0 = Date.now();
      await j.open(phone, '/');
      const loaded = await j.until(() => phone.locator('button[aria-label="בוטים"]').count().then((n) => n > 0), 5000);
      j.expect(loaded, 'The app opens within 5 seconds.', `It took more than 5 seconds to show anything (${Date.now() - t0} ms).`);
      const screen = await j.see(phone, 'home', { home: true });
      const reach = await phone.locator('button.waiting-row, button.room-row').filter({ hasText: 'Income-Zen' }).count();
      j.expect(reach > 0, 'His most used bot (Income-Zen) is one tap away.', 'His most used bot is nowhere on the first screen.');
      const named = await phone.locator('button.room-row').count();
      j.expect(named >= world.bots.length, 'Every bot he used this fortnight is listed by name.', `Only ${named} of his ${world.bots.length} bots are listed under "שיחות אחרונות"; a bot with something waiting disappears from the list.`);
      j.decisive('home');
      return screen;
    },
  },
  {
    id: 'C02', core: true, size: 'phone', title: 'Come back after hours and see truthfully where things stand',
    async run(j, { world, phone }) {
      await j.open(phone, '/');
      await j.see(phone, 'home-return', { home: true });
      await j.open(phone, `/#bot:${INCOME}`);
      const s = await j.see(phone, 'income-return', { bot: INCOME, phoneChat: true });
      const newest = s.demands.length ? s.demands[s.demands.length - 1] : '';
      j.expect(!s.lines.some((l) => /Still waiting for your answer after/.test(l.text)) || s.demands.length <= 1, 'The chat shows what needs him now, not a pile of old reminders.', 'Old reminders and old cards fill the screen; what needs him now is not clear.');
      j.expect(!world.enginesRunning().length, 'Nothing is running, and nothing claims to be.', 'Something is still running in the background that he did not start.');
      j.decisive('income-return');
      return newest;
    },
  },
  {
    id: 'C03', core: true, size: 'phone', title: 'Ask a bot for something and get a real answer (phone)',
    async run(j, { world, phone }) {
      world.setEngine({ default: ok(ANSWER) });
      await j.open(phone, `/#bot:${INCOME}`);
      const words = `כמה הכנסות היו החודש? (${stamp()})`;
      const sent = await j.send(phone, words);
      const ack = await j.until(() => j.feedHas(phone, '👀') || j.busy(phone), 2000);
      j.expect(ack, 'Within 2 seconds he sees that his message arrived.', 'For 2 seconds after sending, nothing shows that his message arrived.');
      const progress = await j.until(() => j.busy(phone), 10000);
      j.expect(progress, 'Within 10 seconds he sees the bot working.', 'Ten seconds after sending there is still no sign the bot is working.');
      await j.see(phone, 'asked-working', { bot: INCOME, phoneChat: true });
      const answered = await j.until(() => j.feedHas(phone, '15,550'), 60000);
      j.expect(world.engineGot(words, sent), 'The bot received his exact words.', 'The bot never received what he wrote.');
      j.expect(answered, 'The answer appears in the chat within a minute.', 'No answer appeared within a minute.');
      await j.see(phone, 'asked-answered', { bot: INCOME, phoneChat: true });
      j.decisive('asked-answered');
    },
  },
  {
    id: 'C04', core: true, size: 'phone', title: 'Send more while the bot is busy',
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(ANSWER), delayMs: 12000 } });
      await j.open(phone, `/#bot:${INCOME}`);
      const first = `תבדוק גם את ההוצאות (${stamp()})`;
      await j.send(phone, first);
      await j.until(() => world.enginesRunning().length > 0, 8000);
      const second = `ותוסיף את החשבונות של דצמבר (${stamp()})`;
      const t2 = await j.send(phone, second);
      await phone.waitForTimeout(2000);
      const s = await j.see(phone, 'second-while-busy', { bot: INCOME, phoneChat: true });
      const said = s.lines.some((l) => /בתור|אחרי ש|אחרי התשובה|ממתינה|תטופל|queued|after the current/i.test(l.text));
      j.expect(said, 'He is told plainly that the second message waits its turn.', 'The second message gets only an eyes sign; nothing says it will be handled after the current one.');
      world.setEngine({ default: ok('הוספתי את החשבונות של דצמבר: ארבעה חשבונות, הגדול שבהם חשבון החשמל.') });
      const reached = await j.until(() => world.engineGot(second.slice(0, 25), t2), 90000);
      j.expect(reached, 'The bot gets the second message too.', 'The bot never received his second message.');
      const answered = await j.until(() => j.feedHas(phone, 'ארבעה חשבונות'), 60000);
      j.expect(answered, 'Both messages are answered.', 'The second message was never answered.');
      await j.see(phone, 'second-answered', { bot: INCOME, phoneChat: true });
      j.decisive(said ? 'second-answered' : 'second-while-busy');
    },
  },
  {
    id: 'C05', core: true, size: 'phone', title: "Answer a bot's question with one tap",
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(QUESTION), delayMs: 3000 } });
      await j.open(phone, `/#bot:${BOOK}`);
      await j.send(phone, `תציע לי כותרת לעמוד הבא (${stamp()})`);
      const card = phone.locator('.bot-question:not(.answered):not(.ended)').filter({ hasText: 'איזו כותרת' }).last();
      const shown = await j.until(() => card.count().then((n) => n > 0), 30000);
      j.expect(shown, 'The question arrives as a card with answer buttons.', 'The question never arrived as a card.');
      if (!shown) return j.decisive(await j.shotNow(phone, 'no-card'));
      await j.see(phone, 'card', { bot: BOOK, phoneChat: true });
      world.setEngine({ default: ok('בחרת עיר של רובוטים. כתבתי את השורה הראשונה: בעיר של רובוטים כל בוקר מתחיל בצפצוף.') });
      const t = Date.now();
      await j.press(phone, card.locator('button', { hasText: 'עיר של רובוטים' }).first(), 'the answer "עיר של רובוטים"');
      const got = await j.until(() => world.engineGot('עיר של רובוטים', t), 20000);
      j.expect(got, 'The bot receives his choice.', 'His tap never reached the bot.');
      const answered = await j.until(() => j.feedHas(phone, 'כל בוקר מתחיל בצפצוף'), 40000);
      j.expect(answered, 'The bot continues and answers.', 'After his tap the bot never continued.');
      await j.see(phone, 'card-answered', { bot: BOOK, phoneChat: true });
      j.decisive('card-answered');
    },
  },
  {
    id: 'C06', core: false, size: 'phone', title: "Write his own answer to a bot's question",
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(QUESTION), delayMs: 3000 } });
      await j.open(phone, `/#bot:${BOOK}`);
      await j.send(phone, `עוד כותרת בבקשה (${stamp()})`);
      const card = phone.locator('.bot-question:not(.answered):not(.ended)').last();
      if (!(await j.until(() => card.count().then((n) => n > 0), 30000))) return j.cannot('The question card never arrived, so his own answer could not be tried.');
      await j.press(phone, card.locator('button', { hasText: 'לכתוב תשובה משלי' }).first(), '"לכתוב תשובה משלי"');
      world.setEngine({ default: ok('הכותרת שבחרת נשמרה: גלים של מתכת.') });
      const t = Date.now();
      const own = `גלים של מתכת (${stamp()})`;
      const box = card.locator('textarea, input[type=text]').first();
      if (await box.count()) { await box.fill(own); await j.press(phone, card.locator('button', { hasText: 'שליחת התשובה' }).first(), '"שליחת התשובה"'); }
      else { await j.send(phone, own); }
      const got = await j.until(() => world.engineGot(own.slice(0, 10), t), 20000);
      j.expect(got, 'The bot receives his own words.', 'His own answer never reached the bot.');
      await j.until(() => j.feedHas(phone, 'גלים של מתכת.'), 30000);
      await j.see(phone, 'own-answer', { bot: BOOK, phoneChat: true });
      j.decisive('own-answer');
    },
  },
  {
    id: 'C07', core: true, size: 'phone', title: 'A message of his that was held: "send it anyway" really sends it',
    async run(j, { world, phone }) {
      world.setEngine({ default: ok('הנה אישור העיצוב: שלוש החלופות שמורות, והכהה מסומנת כמומלצת.') });
      await j.open(phone, `/#bot:${INCOME}`);
      const card = phone.locator('.bot-question:not(.answered):not(.ended)').filter({ has: phone.locator('button', { hasText: /send it anyway|לשלוח בכל זאת|כן, לשלוח/ }) }).first();
      if (!(await card.count())) return j.cannot('No held-message card is open in his copied chats today.');
      const quoted = ((await card.innerText()).match(/["“„]([^"”]{4,60})["”]/) || [])[1] || '';
      await j.see(phone, 'held-card', { bot: INCOME, phoneChat: true });
      const t = Date.now();
      await j.press(phone, card.locator('button', { hasText: /send it anyway|לשלוח בכל זאת|כן, לשלוח/ }).first(), '"send it anyway"');
      const got = await j.until(() => world.engineGot(quoted.slice(0, 20), t), 30000);
      j.expect(got, `The bot receives the held words ("${quoted.slice(0, 30)}").`, 'He pressed "send it anyway" and the bot never received his held message.');
      const working = await j.until(() => j.busy(phone), 10000);
      j.expect(working, 'He sees the bot start working on it.', 'After "send it anyway" nothing shows the bot working.');
      await j.see(phone, 'held-sent', { bot: INCOME, phoneChat: true });
      await j.until(() => j.feedHas(phone, 'שלוש החלופות שמורות'), 40000);
      j.decisive('held-sent');
    },
  },
  {
    id: 'C08', core: true, size: 'phone', title: 'A helper is stuck on "Trust this folder?" and one tap unsticks it',
    async run(j, { world, phone }) {
      if (!world.paneIds.length) return j.cannot('No stand-in stuck helper in this run.');
      await j.open(phone, '/');
      const home = await j.see(phone, 'home-with-stuck-helper', { home: true });
      const listed = home.lines.some((l) => /Trust this folder|לסמוך על התיקייה|תיקייה|helper|עוזר/.test(l.text)) || (await phone.locator('button.waiting-row').filter({ hasText: /Trust|תיקייה|מסוף|טרמינל/ }).count()) > 0;
      j.expect(listed, 'The stuck helper is listed under "מחכה לך".', 'A helper is stuck waiting for him, but "מחכה לך" does not show it; he has to think of opening the terminals tab.');
      await j.press(phone, phone.locator('button[aria-label="מסופים"]').first(), 'the terminals tab');
      const row = phone.locator('button').filter({ hasText: 'נדרש מענה' }).first();
      if (!(await j.until(() => row.count().then((n) => n > 0), 8000))) { j.expect(false, 'The terminals tab shows the stuck helper.', 'The terminals tab does not show the stuck helper.'); return j.decisive(await j.shotNow(phone, 'no-stuck-row')); }
      await j.press(phone, row, 'the stuck helper');
      const trust = phone.locator('button', { hasText: /Trust and continue|לסמוך ולהמשיך|לאשר/ }).last();
      if (!(await j.until(() => trust.count().then((n) => n > 0), 8000))) { j.expect(false, 'The helper card offers a button to trust the folder.', 'The helper view has no button to answer the trust question.'); return j.decisive(await j.shotNow(phone, 'no-trust-button')); }
      await j.see(phone, 'trust-card', { phoneChat: true });
      const before = world.daemonRequests().length;
      await j.press(phone, trust, '"Trust and continue"');
      const sent = await j.until(() => world.daemonRequests().slice(before).some((r) => r?.type === 'writeStartupMenuInput' || r?.type === 'writeInput' || r?.type === 'input'), 10000);
      j.expect(sent, 'His tap reaches the helper and it continues.', 'He tapped "Trust and continue" and nothing reached the helper.');
      await phone.waitForTimeout(2000);
      await j.see(phone, 'trust-after', { phoneChat: true });
      j.decisive('trust-after');
    },
  },
  {
    id: 'C09', core: true, size: 'phone', title: 'Stop an answer that is running',
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(ANSWER), delayMs: 60000, steps: ['ls', 'npm test', 'cat a', 'cat b'] } });
      await j.open(phone, `/#bot:${BOOK}`);
      await j.send(phone, `תעבור על כל הספר מההתחלה (${stamp()})`);
      const running = await j.until(() => world.enginesRunning().some((e) => e.bot === 'no-childerns-story'), 10000);
      if (!running) return j.cannot('The bot never started working, so stopping could not be tried.');
      await phone.waitForTimeout(1500);
      const stop = phone.locator('button.send[aria-label="עצירה"]');
      j.expect(await stop.count() > 0, 'A stop button is in reach while the bot works.', 'There is no stop button while the bot works.');
      if (await stop.count()) await j.press(phone, stop, 'the stop button');
      const stopped = await j.until(() => !world.enginesRunning().some((e) => e.bot === 'no-childerns-story'), 8000);
      j.expect(stopped, 'The work really stops within a few seconds.', 'He pressed stop and the bot kept working.');
      await phone.waitForTimeout(1500);
      const s = await j.see(phone, 'stopped', { bot: BOOK, phoneChat: true });
      j.expect(s.lines.some((l) => /עצר|נעצר|הופסק|stopped/i.test(l.text)), 'The chat says, in Hebrew, that it stopped.', 'Nothing in the chat says the work was stopped.');
      world.setEngine({ default: ok(BOOK_ANSWER) });
      const t = Date.now();
      await j.send(phone, `בסדר, רק את העמוד הבא (${stamp()})`);
      const again = await j.until(() => j.feedHas(phone, 'סופרים את הגלים'), 40000);
      j.expect(again && world.engineGot('רק את העמוד הבא', t), 'He can ask again right after and gets an answer.', 'After stopping, his next message got no answer.');
      j.decisive('stopped');
    },
  },
  {
    id: 'C10', core: true, size: 'phone', title: 'The AI service fails: he is told in Hebrew and can retry with one tap',
    async run(j, { world, phone }) {
      world.setEngine({ default: { delayMs: 2500, fail: 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}' } });
      await j.open(phone, `/#bot:${INCOME}`);
      const t = await j.send(phone, `מה היתרה בחשבון? (${stamp()})`);
      const failed = await j.until(() => world.chatRows(INCOME).some((r) => r.at > t && ['error', 'needs-you'].includes(r.role)), 120000);
      j.expect(failed, 'Within two minutes the chat says the answer failed.', 'Two minutes after the AI service failed, the chat still showed nothing about it.');
      await phone.waitForTimeout(2500);
      const s = await j.see(phone, 'engine-failed', { bot: INCOME, phoneChat: true });
      const lastFail = [...s.lines].reverse().find((l) => /לא הצליח|נכשל|Error|עמוס|overloaded|שגיאה/i.test(l.text));
      j.expect(!!lastFail, 'He is told the answer failed.', 'The answer failed and nothing told him.');
      j.expect(lastFail && !/Error|overloaded|529|API/.test(lastFail.text), 'The failure is told in plain Hebrew.', `The failure is shown raw: "${lastFail?.text.slice(0, 90)}".`);
      const retry = phone.locator('button', { hasText: /לנסות שוב|נסה שוב|שליחה חוזרת|Retry/ }).last();
      const hasRetry = await retry.count() > 0 && await retry.isVisible();
      j.expect(hasRetry, 'A retry button is right there.', 'There is no retry button next to the failure.');
      if (hasRetry) {
        world.setEngine({ default: ok(ANSWER) });
        await j.press(phone, retry, 'the retry button');
        const answered = await j.until(() => j.feedHas(phone, '15,550'), 40000);
        j.expect(answered, 'Retry brings the answer.', 'He pressed retry and still got no answer.');
      }
      j.decisive('engine-failed');
      return failed;
    },
  },
  {
    id: 'C11', core: true, size: 'phone', title: 'The AI sign-in expired: he is told what to do in his words',
    async run(j, { world, phone }) {
      world.setEngine({ default: { delayMs: 2000, fail: 'Invalid API key · Please run /login' } });
      await j.open(phone, `/#bot:${BOOK}`);
      const t = await j.send(phone, `תמשיך עם העמוד (${stamp()})`);
      await j.until(() => world.chatRows(BOOK).some((r) => r.at > t && ['error', 'needs-you'].includes(r.role)), 120000);
      await phone.waitForTimeout(2500);
      const s = await j.see(phone, 'signed-out', { bot: BOOK, phoneChat: true });
      const line = [...s.lines].reverse().find((l) => /login|התחבר|sign|API key|מפתח/i.test(l.text));
      j.expect(!!line, 'He is told the AI sign-in needs renewing.', 'Nothing told him the AI sign-in expired.');
      j.expect(line && !/\/login|API key|Please run/i.test(line.text), 'The message is plain Hebrew, with no command to type.', `The message tells him to run a command: "${line?.text.slice(0, 90)}".`);
      const act = await phone.locator('button', { hasText: /להתחבר|התחברות|לנסות שוב|להחליף/ }).count();
      j.expect(act > 0, 'A button gives him the next step.', 'There is no button for what to do next.');
      world.setEngine({ default: ok(BOOK_ANSWER) });
      j.decisive('signed-out');
    },
  },
  {
    id: 'C12', core: true, size: 'phone', title: 'Two bots working at the same time',
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(ANSWER), delayMs: 15000 }, 'no-childerns-story': { ...ok(BOOK_ANSWER), delayMs: 15000 } });
      const a = `כמה הוצאות היו השבוע? (${stamp()})`, b = `מה השורה הבאה בספר? (${stamp()})`;
      await j.open(phone, `/#bot:${INCOME}`); const ta = await j.send(phone, a);
      await j.open(phone, `/#bot:${BOOK}`); const tb = await j.send(phone, b);
      await j.until(() => world.enginesRunning().length >= 2, 10000);
      await j.open(phone, '/');
      // The app reopens on the tab he used last (C08 leaves it on the terminals): he taps "בוטים" to see his bots.
      const botsTab = phone.locator('.fleet-tabs [data-tab="bots"]').first();
      if ((await botsTab.getAttribute('aria-selected').catch(() => 'true')) !== 'true') await j.press(phone, botsTab, 'the bots tab');
      await phone.waitForTimeout(1500);
      const home = await j.see(phone, 'home-two-busy', { home: true });
      const busyNames = await phone.locator('button.room-row, button.waiting-row').evaluateAll((els) => els.map((e) => String(e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ')));
      const shownBusy = ['Income-Zen', 'no-childerns-story'].filter((n) => busyNames.some((t) => t.includes(n) && /עובד|חושב|בודק|working|busy/i.test(t)));
      j.expect(shownBusy.length === 2, 'The bot list shows both bots working.', `The bot list shows ${shownBusy.length} of the 2 working bots as working.`);
      const both = await j.until(() => world.engineGot(a.slice(0, 20), ta) && world.engineGot(b.slice(0, 20), tb) && !world.enginesRunning().length, 60000);
      j.expect(both, 'Both bots get their messages and finish.', 'One of the two bots never finished.');
      await phone.waitForTimeout(4000);
      await j.see(phone, 'home-two-done', { home: true });
      j.decisive('home-two-busy');
      return home;
    },
  },
  {
    id: 'C13', core: true, size: 'desk', title: 'Ask a bot and get an answer on the computer',
    async run(j, { world, desk }) {
      world.setEngine({ default: ok(ANSWER) });
      await j.open(desk, `/#bot:${INCOME}`);
      const words = `מה ההוצאה הכי גדולה החודש? (${stamp()})`;
      const box = desk.locator('.composer textarea, textarea[aria-label="הודעה לבוט"]').first();
      const focused = await box.evaluate((el) => document.activeElement === el).catch(() => false);
      j.expect(focused, 'He can type at once when the chat opens.', 'When a chat opens on the computer the message box is not ready; he has to click it first.');
      const t = await j.send(desk, words, { enter: true });
      const answered = await j.until(() => j.feedHas(desk, '15,550'), 60000);
      j.expect(world.engineGot(words.slice(0, 20), t) && answered, 'The answer appears within a minute.', 'No answer appeared within a minute on the computer.');
      await j.see(desk, 'desk-answered', { bot: INCOME });
      j.decisive('desk-answered');
    },
  },
  {
    id: 'C14', core: true, size: 'desk', title: "Answer a bot's question on the computer",
    async run(j, { world, desk }) {
      world.setEngine({ default: { ...ok(QUESTION), delayMs: 3000 } });
      await j.open(desk, `/#bot:${BOOK}`);
      await j.send(desk, `עוד הצעה לכותרת (${stamp()})`, { enter: true });
      const card = desk.locator('.bot-question:not(.answered):not(.ended)').filter({ hasText: 'איזו כותרת' }).last();
      if (!(await j.until(() => card.count().then((n) => n > 0), 30000))) { j.expect(false, 'The question arrives as a card.', 'The question never arrived as a card on the computer.'); return j.decisive(await j.shotNow(desk, 'desk-no-card')); }
      await j.see(desk, 'desk-card', { bot: BOOK });
      world.setEngine({ default: ok('בחרת הרובוט שסופר גלים. השורה הראשונה: הרובוט סופר גלים כדי לא להירדם.') });
      const t = Date.now();
      await j.press(desk, card.locator('button', { hasText: 'הרובוט שסופר גלים' }).first(), 'the answer "הרובוט שסופר גלים"');
      const got = await j.until(() => world.engineGot('הרובוט שסופר גלים', t), 20000);
      j.expect(got, 'The bot receives his click.', 'His click never reached the bot.');
      await j.until(() => j.feedHas(desk, 'כדי לא להירדם'), 30000);
      await j.see(desk, 'desk-card-answered', { bot: BOOK });
      j.decisive('desk-card-answered');
    },
  },
  {
    id: 'C15', core: false, size: 'phone', title: "The phone's back button keeps him in the app",
    async run(j, { phone }) {
      await j.open(phone, `/#bot:${BOOK}`);
      await j.press(phone, phone.locator('button.head-more').first(), 'the ⋯ menu');
      const snap = phone.locator('button.fm-item').filter({ hasText: 'תמונת מצב' }).first();
      if (await snap.count()) await j.press(phone, snap, '"תמונת מצב"');
      await j.see(phone, 'status-panel', { bot: BOOK });
      await phone.goBack();
      await phone.waitForTimeout(1500);
      const still = phone.url().includes(`#bot:${BOOK}`) || (await phone.locator('textarea').count()) > 0;
      j.expect(still, 'Back closes the panel and leaves him in the chat.', 'Back threw him out of the chat to the bot list.');
      await j.see(phone, 'after-back', {});
      j.decisive('after-back');
    },
  },
  {
    id: 'C16', core: true, size: 'phone', title: 'The phone loses its network for a moment',
    async run(j, { world, phone }) {
      world.setEngine({ default: ok(BOOK_ANSWER) });
      await j.open(phone, `/#bot:${BOOK}`);
      await phone.context().setOffline(true);
      const words = `שולח בלי קליטה (${stamp()})`;
      const t = await j.send(phone, words);
      await phone.waitForTimeout(8000);
      const s = await j.see(phone, 'offline', { bot: BOOK });
      j.expect(s.lines.some((l) => /אין חיבור|אין רשת|לא נשלח|לא מחובר|ממתין לרשת|offline/i.test(l.text)), 'He is told the message is not sent yet because there is no network.', 'With no network his message just says "sending" with no word about the network.');
      await phone.context().setOffline(false);
      let delivered = await j.until(() => world.engineGot(words.slice(0, 15), t), 25000);
      if (!delivered) {
        const resend = phone.locator('button', { hasText: /שליחה חוזרת|לשלוח שוב|נסה שוב/ }).last();
        if (await resend.count()) { await j.press(phone, resend, '"שליחה חוזרת"'); delivered = await j.until(() => world.engineGot(words.slice(0, 15), t), 20000); j.expect(false, 'The message goes out by itself when the network is back.', 'When the network came back he had to press resend himself.'); }
      }
      j.expect(delivered, 'His message is delivered once the network is back.', 'His message was lost after the network came back.');
      await j.see(phone, 'back-online', { bot: BOOK });
      j.decisive('offline');
    },
  },
  {
    id: 'C17', core: true, size: 'phone', title: 'The bridge restarts in the middle of an answer (every ship does this)',
    async run(j, { world, phone }) {
      world.setEngine({ default: { ...ok(ANSWER), delayMs: 20000 } });
      await j.open(phone, `/#bot:${INCOME}`);
      const words = `תסכם את החודש (${stamp()})`;
      const t = await j.send(phone, words);
      await j.until(() => world.enginesRunning().length > 0, 8000);
      await world.stopBridge();
      await phone.waitForTimeout(9000);
      const down = await j.see(phone, 'bridge-down', { bot: INCOME });
      const says = down.lines.some((l) => /אין חיבור|החיבור|מתחבר|מנותק|reconnect|offline/i.test(l.text));
      j.expect(says && !down.busy.line, 'While the bridge is down he is told the connection dropped.', `While the bridge is down the chat still says "${down.busy.line || 'nothing'}" and nothing says the connection dropped.`);
      await world.startBridge();
      // Something new after his message (the answer, or a line about the restart) must reach his open screen.
      const reply = () => world.chatRows(INCOME).find((r) => r.at > t && r.role !== 'operator' && r.role !== 'start-request' && String(r.text || '').trim().length > 8 && (r.role === 'bot' || /restart|הופעל מחדש|נקטע|הפעלה מחדש/i.test(r.text)));
      const answered = await j.until(async () => { const r = reply(); return !!r && (await j.feedHas(phone, String(r.text).trim().slice(0, 20))); }, 90000);
      j.expect(answered, 'After the restart the answer (or a plain line about what happened) arrives without reloading.', 'After the restart nothing arrived until he reloads the page.');
      const s = await j.see(phone, 'after-restart', { bot: INCOME, phoneChat: true });
      j.expect(world.engineGot(words.slice(0, 12), t), 'The bot got his message.', 'The bot never got his message.');
      j.decisive(answered ? 'after-restart' : 'bridge-down');
      return s;
    },
  },
  {
    id: 'C18', core: false, size: 'phone', title: 'The terminals tab tells the truth when the terminal service is down',
    async run(j, { world, phone }) {
      world.setDaemonDown(true);
      try {
        await j.open(phone, '/');
        await j.press(phone, phone.locator('button[aria-label="מסופים"]').first(), 'the terminals tab');
        await phone.waitForTimeout(6000);
        const s = await j.see(phone, 'terminals-service-down', {});
        j.expect(s.lines.some((l) => /לא זמין|אין חיבור|לא מצליח|לא ניתן|unavailable|cannot reach/i.test(l.text)), 'He is told the terminals cannot be reached right now.', 'The terminals tab looks normal or empty, with no word that the terminal service is down.');
        j.decisive('terminals-service-down');
      } finally { world.setDaemonDown(false); }
    },
  },
  {
    id: 'C19', core: true, size: 'phone', title: "A helper's finished result reaches him in the chat",
    async run(j) { j.cannot('Not drivable yet: a helper terminal that starts, works and reports back needs the real terminal service and a helper that talks to the bridge. The run has no way to start one privately (product hook needed: a stand-in helper the bridge accepts as its own).'); },
  },
  {
    id: 'C20', core: true, size: 'phone', title: 'Open a picture or link the bot made (design drafts, book pages)',
    async run(j) { j.cannot('Not automated yet: the pictures in his chats live in his real folders, which the private copy may not read, and the stand-in bot does not yet attach a picture of its own.'); },
  },
  {
    id: 'C21', core: true, size: 'phone', title: "A project folder's drive stops answering: the other bots keep working and he is told which bot is affected",
    // Seen for real on 7 Dec: the D drive hung and the whole bridge froze. Here only the book bot's stand-in
    // folder inside the private world is made to hang (scripts/usable/hang-folder.py); no real drive is touched.
    async run(j, { world, phone, desk }) {
      const book = world.bots.find((b) => b.id === BOOK);
      const folder = book?.extraRoots?.[0];
      if (!folder) return j.cannot('The book bot has no extra folder in this copy, so its folder could not be made to hang.');
      // The money bot's stand-in answer carries a token of this run: the chat shows the same reply twice in a row only once
      // (Noam 2026-10), so with the same answer as an earlier journey a real, quick reply was judged "never came" (7 Dec).
      const token = `תקציב ${stamp()}`;
      world.setEngine({ default: ok(`${ANSWER} (${token})`), 'no-childerns-story': ok(BOOK_ANSWER) });
      const release = await world.hangFolder(folder);
      try {
        // He opens the book bot on the computer, as he would on a normal day.
        desk.goto(world.url + `/#bot:${BOOK}`).catch(() => {});
        await desk.waitForTimeout(6000);
        // Meanwhile, on the phone, he asks the money bot something.
        await j.open(phone, `/#bot:${INCOME}`).catch(() => {});
        const words = `כמה נשאר בתקציב? (${stamp()})`;
        let t = Date.now();
        try { t = await j.send(phone, words); } catch {}
        // "Frozen" is measured, not guessed: the bridge is asked every second while the folder hangs.
        const probes = [];
        let probing = true;
        const probeLoop = (async () => { while (probing) { const a = Date.now(); let ok = false; try { ok = (await fetch(world.url + '/login', { signal: AbortSignal.timeout(4000) })).ok; } catch {} probes.push({ ms: Date.now() - a, ok }); await new Promise((r) => setTimeout(r, 1000)); } })();
        const answered = await j.until(() => j.feedHas(phone, token), 60000);
        probing = false; await probeLoop;
        const slowest = Math.max(0, ...probes.map((p) => (p.ok ? p.ms : 4000)));
        j.expect(slowest < 2000, `The bridge kept answering while the folder hung (slowest ${slowest} ms over ${probes.length} checks).`, `The bridge stopped answering while one bot's folder hung (slowest ${slowest} ms over ${probes.length} checks).`);
        j.expect(answered && world.engineGot(words.slice(0, 15), t), 'The other bots keep working: the money bot answers within a minute.', "While one bot's folder does not answer, the other bots freeze too: the money bot did not answer within a minute.");
        await j.see(phone, 'other-bot-while-folder-hangs', { bot: INCOME, phoneChat: true }).catch(() => j.shotNow(phone, 'other-bot-while-folder-hangs'));
        const deskScreen = await j.see(desk, 'book-bot-folder-hangs', { bot: BOOK }).catch(() => null);
        const told = !!deskScreen?.lines.some((l) => /תיקייה|התיקייה|כונן|לא עונה|לא זמינה|לא נגיש/.test(l.text) && /[֐-׿]/.test(l.text));
        j.expect(told, 'He is told in Hebrew which bot is affected: its folder is not answering.', 'Nothing tells him which bot is affected or that its folder stopped answering.');
        j.decisive(answered ? 'book-bot-folder-hangs' : 'other-bot-while-folder-hangs');
      } finally {
        await release();
        await j.until(() => fetch(world.url + '/login', { signal: AbortSignal.timeout(3000) }).then(() => true, () => false), 20000);
      }
    },
  },
  {
    id: 'C22', core: false, size: 'phone', title: 'Clear a long chat from the screen, and bring it back (the bot keeps everything)',
    // S2.161 design D (his button, 7 Dec): "לנקות את המסך" is the first row of the ⋯ menu.
    async run(j, { world, phone, desk }) {
      const recordBefore = world.chatRows(INCOME).length;
      await j.open(phone, `/#bot:${INCOME}`);
      const oldLines = await phone.locator('.bot-feed .msg').count();
      // On the phone the ⋯ in the top bar opens a short list; its "הגדרות הבוט" opens the bot menu (TF-229).
      await j.press(phone, phone.locator('button.head-more').first(), 'the ⋯ menu');
      await j.press(phone, phone.locator('.fm-item[data-more="settings"]').first(), '"הגדרות הבוט"');
      const first = phone.locator('.bot-menu-sheet .menu-item').first();
      j.expect((await first.innerText().catch(() => '')).includes('לנקות את המסך'), 'The first row of the ⋯ menu is "לנקות את המסך".', 'The ⋯ menu has no "לנקות את המסך" row at the top.');
      await j.see(phone, 'clear-menu', { bot: INCOME });
      await j.press(phone, first, '"לנקות את המסך"');
      const line = phone.locator('.screen-cleared');
      const cleared = await j.until(() => line.count().then((n) => n > 0), 8000);
      j.expect(cleared && (await line.innerText()).includes('המסך נוקה · הבוט זוכר הכול'), 'One quiet line says the screen was cleared and the bot remembers everything.', 'After the tap no line says the screen was cleared.');
      j.expect((await phone.locator('.bot-feed .msg').count()) < Math.max(1, oldLines), 'The old messages leave the screen.', 'The old messages are still on the screen after the tap.');
      await j.see(phone, 'cleared-phone', { bot: INCOME, phoneChat: true });
      j.expect(world.chatRows(INCOME).length === recordBefore, 'Nothing is deleted: the conversation record is unchanged.', 'Clearing the screen changed the conversation record.');
      await phone.reload(); await phone.waitForTimeout(3000);
      j.expect(await j.until(() => line.count().then((n) => n > 0), 8000), 'After a reload the screen is still clear.', 'A reload brought all the old messages back.');
      await j.open(desk, `/#bot:${INCOME}`);
      j.expect(await j.until(() => desk.locator('.screen-cleared').count().then((n) => n > 0), 8000), 'The computer shows the same cleared chat.', 'On the computer the old messages are still there.');
      await j.see(desk, 'cleared-computer', { bot: INCOME });
      await j.press(phone, phone.locator('.screen-show-again').first(), '"להציג שוב"');
      const back = await j.until(() => phone.locator('.bot-feed .msg').count().then((n) => n >= oldLines && n > 0), 8000);
      j.expect(back && !(await line.count()), '"להציג שוב" brings every message back.', '"להציג שוב" did not bring the messages back.');
      await j.see(phone, 'shown-again', { bot: INCOME, phoneChat: true });
      j.decisive('cleared-phone');
    },
  },
  {
    id: 'C23', core: false, size: 'phone', title: 'Everything that waits for me is one quiet line above the message box, one thing at a time',
    // S2.161 design C (his button, 7 Dec 10:35; docs/design/system-notices-2026-12-06/after-c.html). The copy of his Income-Zen chat
    // still holds his real held messages of 6 Dec; the two stand-in helpers stuck on "Trust this folder?" are put into that chat
    // as the bridge itself would, with their live prompt ids, so nothing here is closed as stale.
    async run(j, { world, phone, desk }) {
      if (world.paneIds.length < 2) return j.cannot('No two stand-in stuck helpers in this run.');
      await j.open(phone, '/#bot:' + INCOME);
      const asks = await phone.evaluate(async () => { try { return (await (await fetch('/api/inbox')).json()).items.map((i) => ({ pane: i.pane?.id, ask: i.ask })); } catch { return []; } });
      const file = path.join(world.dirs.cfg, 'bots', INCOME, 'chat.jsonl'), now = Date.now();
      const names = ['עותק תצוגה עם יותר ריווח', 'סגנון אחר לתצוגה'];
      const rows = world.paneIds.slice(0, 2).map((pane, n) => {
        const ask = asks.find((a) => a.pane === pane)?.ask || {};
        const options = (ask.options || []).map((o, i) => (typeof o === 'string' ? { key: String(i + 1), label: o } : { key: String(o.key ?? i + 1), label: String(o.label ?? o) }));
        return { id: 'c23-t' + n, role: 'terminal-ask', pane, label: 'נועם: ' + names[n], cardName: names[n], askId: ask.id || 'c23-ask' + n, kind: ask.kind || 'permission', promptState: 'active', at: now - 129 * 60_000 + n,
          text: ask.title || 'Trust this folder?', options: options.length ? options : [{ key: '1', label: 'Trust and continue' }, { key: '2', label: 'Back to Agent Command Center' }] };
      });
      j.expect(asks.filter((a) => world.paneIds.includes(a.pane) && a.ask?.id).length === 2, 'The two stuck helpers report their live start question.', 'The stand-in helpers did not report a live start question.');
      fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
      const held = world.chatRows(INCOME).filter((r) => r.ownerHold && r.question && !world.chatRows(INCOME).some((x) => x.answerTo === r.id)).length;
      await j.open(phone, '/#bot:' + INCOME);
      const rest = phone.locator('.wait-home .wm-rest');
      const matters = 1 + (held ? 1 : 0);
      j.expect(await j.until(() => rest.innerText().then((t) => t.includes(matters + ' מחכים לך'), () => false), 10000), 'At rest one quiet line above the message box says "' + matters + ' מחכים לך" (helpers as one, his ' + held + ' held messages as one).', 'There is no single "' + matters + ' מחכים לך" line above the message box.');
      j.expect(!(await phone.locator('.bot-feed .bot-question:not(.answered), .bot-feed .bot-term-ask:not(.ended), .bot-feed .bot-reminder').count()), 'Nothing that waits for him sits in the conversation.', 'Waiting cards or reminders still sit in the conversation.');
      await j.see(phone, 'calm-rest', { bot: INCOME, phoneChat: true });
      await j.press(phone, rest, '"' + matters + ' מחכים לך"');
      const say = phone.locator('.wait-home .wm-say');
      j.expect(/2 עוזרים מחכים לאישור שלך כדי להתחיל/.test(await say.innerText().catch(() => '')), 'Opened, it shows one matter: "2 עוזרים מחכים לאישור שלך כדי להתחיל".', 'Opened, it does not show the two helpers as one matter.');
      j.expect((await phone.locator('.wait-home .wm-two button').count()) === 2, 'Two buttons.', 'The matter does not show exactly two buttons.');
      await j.see(phone, 'calm-open', { bot: INCOME, phoneChat: true });
      if (held) {
        await j.press(phone, phone.locator('.wait-home [data-wm-nav]').first(), '"הבא"');
        j.expect(/\d+ הודעות ישנות שלך לא נשלחו לבוט|הודעה ישנה שלך לא נשלחה לבוט/.test(await say.innerText().catch(() => '')), 'The next matter is his held messages as one.', 'The next matter is not his held messages as one.');
        await j.see(phone, 'calm-open2', { bot: INCOME, phoneChat: true });
        await j.press(phone, phone.locator('.wait-home [data-wm-details]').first(), '"פרטים"');
        await j.see(phone, 'calm-details', { bot: INCOME, phoneChat: true });
      }
      await j.open(desk, '/#bot:' + INCOME);
      const deskRest = desk.locator('.wait-home .wm-rest');
      j.expect(await j.until(() => deskRest.count().then((n) => n > 0), 8000), 'The computer shows the same line.', 'The computer does not show the line.');
      await j.see(desk, 'calm-rest-computer', { bot: INCOME });
      await j.press(desk, deskRest, 'the line on the computer');
      await j.see(desk, 'calm-open-computer', { bot: INCOME });
      if (held) {
        await j.press(phone, phone.locator('.wait-home [data-wm-held="drop"]').first(), '"לבטל את כולן"');
        j.expect(await j.until(() => j.feedHas(phone, 'ההודעות הישנות בוטלו').then((ok) => ok || j.feedHas(phone, 'בוטלה ולא תישלח')), 10000), 'His answer leaves one line in the chat.', 'After "לבטל את כולן" no line says what became of his messages.');
        j.expect(await j.until(async () => (await rest.innerText().catch(() => '')).includes('1 מחכה לך') || ((await phone.locator('.wait-home .wm-sheet').count()) > 0 && !(await phone.locator('.wait-home .wm-pos').count())), 10000), 'One matter is left (the line says "1 מחכה לך", or the open sheet has no "מתוך").', 'The count did not go down after his answer.');
        await j.see(phone, 'calm-after-drop', { bot: INCOME, phoneChat: true });
      }
      const before = world.daemonRequests().length;
      if (!(await phone.locator('.wait-home [data-wm-go]').count())) await j.press(phone, rest, 'the line');
      await j.press(phone, phone.locator('.wait-home [data-wm-go]').first(), '"לאשר לשניהם"');
      const sent = await j.until(() => world.daemonRequests().slice(before).filter((r) => r && /input/i.test(String(r.type))).length >= 2, 10000);
      j.expect(sent, 'One tap on "לאשר לשניהם" reaches both helpers.', 'He tapped "לאשר לשניהם" and it did not reach both helpers.');
      await phone.waitForTimeout(1500);
      await j.see(phone, 'calm-after-approve', { bot: INCOME, phoneChat: true });
      j.decisive('calm-open');
    },
  },
  {
    id: 'C24', core: false, size: 'phone', title: 'A question the two buttons cannot express opens as its own card inside the one sheet',
    // S2.161 decision A (manager, 7 Dec): a bot question with its own-answer box, a terminal's pick-several question and the TF-220
    // terminal card open unchanged inside the sheet, one at a time; the message box stays in view. The three cards are added to the
    // chat on this screen only (pictures and counts; no bridge action is taken on them).
    async run(j, { world, phone }) {
      const now = Date.now();
      const trust = (n) => ({ id: 'c24-t' + n, role: 'terminal-ask', pane: 'terminal-c24-trust' + n, label: 'נועם: עוזר ' + n, cardName: ['עותק תצוגה עם יותר ריווח', 'סגנון אחר לתצוגה'][n], askId: 'c24-trust' + n, kind: 'permission', promptState: 'active', at: now - 9000 + n,
        text: 'Trust this folder?', options: [{ key: '1', label: 'Trust and continue' }, { key: '2', label: 'Back to Agent Command Center' }, { key: 'stop', label: 'Stop this helper' }] });
      const extra = [trust(0), trust(1),
        { id: 'c24-q', role: 'bot', text: '', at: now - 3000, question: { text: 'איזה כיוון עיצוב להמשיך?', options: ['הכהה המרווח', 'הבהיר', 'אחר'], recommended: 0 } },
        { id: 'c24-multi', role: 'terminal-ask', pane: 'terminal-c24-multi', label: 'נועם: תבדוק את דף ההכנסות', cardName: 'בדיקת דף ההכנסות', askId: 'c24-ask-multi', kind: 'question', promptState: 'active', at: now - 2000,
          text: 'Which checks should run?', multiSelect: true, options: [{ key: '1', label: 'Phone layout' }, { key: '2', label: 'Desktop layout' }, { key: '3', label: 'Hebrew text' }],
          rewrite: { text: 'אילו בדיקות להריץ?', options: [{ key: '1', label: 'תצוגת טלפון' }, { key: '2', label: 'תצוגת מחשב' }, { key: '3', label: 'טקסט בעברית' }] } },
        { id: 'c24-tf220', role: 'terminal-ask', pane: 'terminal-c24-perm', label: 'נועם: תעדכן את הגרף', cardName: 'עדכון הגרף', askId: 'c24-ask-perm', kind: 'permission', promptState: 'active', at: now - 1000,
          text: 'Allow edit of chart.js?', detail: 'Edits the chart file in the project.', options: [{ key: 'yes', label: 'Yes, proceed' }, { key: 'no', label: 'No' }],
          rewrite: { text: 'לאשר לעוזר לערוך את קובץ הגרף?', options: [{ key: 'yes', label: 'כן, להמשיך' }, { key: 'no', label: 'לא' }] } },
      ];
      await phone.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const data = await r.json(); if (data?.bot?.id === INCOME) data.messages = [...(data.messages || []), ...extra]; await route.fulfill({ response: r, json: data }); } catch { await route.continue().catch(() => {}); } });
      try {
        await j.open(phone, '/#bot:' + INCOME);
        const rest = phone.locator('.wait-home .wm-rest');
        j.expect(await j.until(() => rest.count().then((n) => n > 0), 8000), 'One line above the message box.', 'There is no waiting line above the message box.');
        await rest.click();
        const measure = () => phone.evaluate(() => {
          const s = document.querySelector('.wait-home .wm-sheet'); if (!s) return null;
          const words = (s.innerText || '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
          const buttons = [...s.querySelectorAll('button, a[href]')].filter((b) => b.getClientRects().length).length;
          const r = s.getBoundingClientRect(), box = document.querySelector('.bot-composer .stack textarea')?.getBoundingClientRect();
          return { words, buttons, sheetHeight: Math.round(r.height), viewport: innerHeight, boxVisible: !!box && box.bottom <= innerHeight + 1 && box.top >= r.bottom - 1 };
        });
        const counts = {};
        for (const [want, label] of [['.wm-two', 'two-buttons'], ['[data-qid="c24-q"]', 'question-own-answer'], ['[data-term-ask="c24-multi"]', 'pick-several'], ['[data-term-ask="c24-tf220"]', 'tf220']]) {
          for (let i = 0; i < 12 && !(await phone.locator('.wait-home ' + want).count()); i++) {
            const pos = await phone.locator('.wait-home .wm-pos').innerText().catch(() => '');
            const [, at, of] = /(\d+)\D+(\d+)/.exec(pos) || [];
            if (Number(at) < Number(of)) await phone.locator('.wait-home [data-wm-nav]').first().click().catch(() => {});
            else { await phone.locator('.wait-home [data-wm-close]').click().catch(() => {}); await rest.click().catch(() => {}); }
            await phone.waitForTimeout(500);
          }
          const found = (await phone.locator('.wait-home ' + want).count()) > 0;
          j.expect(found, 'The sheet shows ' + label + '.', 'The sheet never showed ' + label + '.');
          counts[label] = await measure();
          j.expect(counts[label]?.boxVisible, label + ': the message box stays in view below the sheet (sheet ' + counts[label]?.sheetHeight + 'px of ' + counts[label]?.viewport + 'px).', label + ': the sheet pushes the message box out of view.');
          await j.shotNow(phone, 'sheet-' + label);
        }
        j.expect(true, 'Counts per sheet: ' + JSON.stringify(counts), '');
      } finally { await phone.unroute('**/api/bot?*').catch(() => {}); }
      j.decisive('sheet-question-own-answer');
    },
  },
];
