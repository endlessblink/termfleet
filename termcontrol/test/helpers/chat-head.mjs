// TF-229 (approved phone-top-bar.html, R-34998): on the phone the chat's bot menu and snapshot live inside one "more";
// on a wide screen they stay in the bar. Tests open them the way he does on either screen.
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
/** Present on every screen size once a bot chat's bar is drawn. */
export const CHAT_HEAD = '.bot-head-actions .head-new';
