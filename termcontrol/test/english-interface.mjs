// Tests written before the one-language switch, whose English browsers expect the English interface, say so by importing this module.
// Since 28 Nov the app's language is one stored switch, Hebrew unless he picks English (R-35637, his button yes on
// rows.html "סרגל ותפריט"); the browser's language no longer decides. A test that checks English labels picks English
// the same way he does: the stored switch, set before the page's own scripts run. A test that sets the switch itself wins.
import { chromium } from 'playwright';

// A browser opened in Hebrew (locale he-IL) keeps the Hebrew default; any other browser picks English.
const pickEnglish = () => { try { if (!localStorage.getItem('termcontrol-language') && !navigator.language.startsWith('he')) localStorage.setItem('termcontrol-language', 'en'); } catch {} };
const withEnglish = async (context) => { await context.addInitScript(pickEnglish); return context; };

if (!chromium.__englishInterface) {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser);
    browser.newContext = async (...a) => withEnglish(await newContext(...a));
    browser.newPage = async (...a) => { const page = await newPage(...a); await withEnglish(page.context()); return page; };
    return browser;
  };
  chromium.__englishInterface = true;
}
