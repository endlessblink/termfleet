// S2.161 design C, decision A (manager, 7 Dec): everything that waits for him lives in ONE place above the message box. An open
// question card or terminal card is no longer drawn in the conversation; it opens, unchanged, inside that sheet. Tests that
// check a card first open the sheet and step to the matter holding it; what they assert about the card stays the same.

/** Opens the waiting sheet and steps "הבא" until `selector` is on screen. Returns true when found. */
export async function openWaiting(page, selector, { timeout = 15000 } = {}) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const found = await page.evaluate((sel) => {
      const visible = (el) => el && el.getClientRects().length > 0;
      if (visible(document.querySelector(`.wait-home ${sel}`))) return 'found';
      const rest = document.querySelector('.wait-home:not([hidden]) .wm-rest');
      if (visible(rest)) { rest.click(); return 'opened'; }
      const next = document.querySelector('.wait-home .wm-foot [data-wm-nav]');
      const pos = document.querySelector('.wait-home .wm-pos')?.textContent || '';
      const [, at, of] = /(\d+)\D+(\d+)/.exec(pos) || [];
      if (next && Number(at) < Number(of)) { next.click(); return 'next'; }
      // At the last matter (or the only one) without it: close, and the next look opens the sheet at the first matter again.
      const close = document.querySelector('.wait-home [data-wm-close]');
      if (close && window.__waitingLooked !== pos + sel) { window.__waitingLooked = pos + sel; close.click(); return 'closed'; }
      return 'waiting';
    }, selector).catch(() => 'waiting');
    if (found === 'found') return true;
    await page.waitForTimeout(found === 'waiting' ? 250 : 120);
  }
  return false;
}
