// TF-229 (approved phone-top-bar.html, R-34998): on the phone the chat's bot menu and snapshot live inside one "more";
// on a wide screen they stay in the bar. Tests open them the way he does on either screen.
import { openWaiting as openWaitingSheet } from '../fixtures/waiting-home.mjs';
export async function openBotMenu(page) {
  const direct = page.locator('.bot-head-actions .bot-menu-button');
  if (await direct.isVisible()) return direct.click();
  await page.click('.bot-head-actions .head-more');
  await page.click('.head-more-menu [data-more=settings]');
}
export async function openSnapshot(page) {
  const direct = page.locator('.bot-head-actions .work-toggle');
  if (await direct.isVisible()) return direct.click();
  await page.click('.bot-head-actions .head-more');
  await page.click('.head-more-menu [data-more=snapshot]');
}
/** v3 header A (R-34998): the bell (waiting for you) lives inside the list's "more"; opening it opens the waiting panel. */
export async function openWaiting(page) {
  await page.click('.fleet-more');
  await page.locator('.fleet-menu [role=menuitem]', { hasText: /Waiting for you|ממתין לך/ }).click();
  await page.waitForFunction(() => document.querySelector('.waiting-panel')?.open === true, null, { timeout: 5000 });
}
/** R-35009: before the bot's rewrite, a terminal question shows who is asking and "show as written"; press it on every such card. */
export async function showAsWritten(page, scope = '[data-term-ask]') {
  await openWaitingSheet(page, `${scope} .ask-asis`);   // S2.161 C: a waiting terminal card lives in the one sheet above the message box
  await page.locator(`${scope} .ask-asis`).first().waitFor({ timeout: 15000 }).catch(() => {});
  for (const b of await page.locator(`${scope}:not([data-asis]) .ask-asis`).all()) if (await b.isVisible()) await b.click();
}
/** Present on every screen size once a bot chat's bar is drawn. */
export const CHAT_HEAD = '.bot-head-actions .head-new';
