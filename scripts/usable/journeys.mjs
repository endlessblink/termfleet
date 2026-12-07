// The chat journeys of `npm run usable`: what a normal day with the bot chat is for him, pressed through the
// real app in a headless browser. Each journey says in plain words what he would experience when it fails.
// The list and the pass rules are explained in docs/usable/daily-journeys.md; the ids match.
//
// A journey gets `j` (see run.mjs): j.see(page, label, opts) reads and judges the screen and keeps a picture,
// j.expect(ok, sentence) records one pass rule, j.decisive(label) marks the picture that shows the verdict,
// j.cannot(reason) ends it as could-not-run.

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
];
