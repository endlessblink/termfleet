/**
 * The phone's tab bar on the pages that are not the list itself: the new bots and Watchpost (Noam, 11 Dec 2026).
 * Same tabs, same order, same place as on the list (phone-look.css).
 */
import { FACTORY_PAGE, WATCHPOST_PAGE, newBotsNow, tabIcons } from './phone-nav.mjs';

const CSS = `.phone-tabs{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;flex:none;direction:rtl;border-top:1px solid #2c2c28;background:#141413;padding-bottom:env(safe-area-inset-bottom)}
.phone-tabs a{position:relative;height:72px;display:grid;justify-items:center;align-content:center;gap:4px;color:#a3a29b;font:400 14px/20px Rubik,system-ui,sans-serif;text-decoration:none;-webkit-tap-highlight-color:transparent}
.phone-tabs a:focus-visible{outline:2px solid #d97757;outline-offset:-2px}
.phone-tabs svg{width:24px;height:24px}
.phone-tabs [aria-current]{color:#f0eee6;font-weight:500}.phone-tabs [aria-current] span{box-shadow:0 2px 0 #d97757}
.phone-tabs b{position:absolute;top:8px;inset-inline-start:calc(50% + 14px);color:#f0a98e;font:500 14px/20px Rubik,system-ui,sans-serif}`;

/** current: 'bots' | 'factory' | 'watchpost'. Puts the bar at the end of `into`; counts fill in when they arrive. */
export function mountPhoneTabs(into, current) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const nav = document.createElement('nav'); nav.className = 'phone-tabs'; nav.setAttribute('aria-label', 'ניווט'); into.append(nav);
  let watchpost = current === 'watchpost' ? { setUp: true } : null, factory = null;
  const open = (tab) => () => { try { localStorage.setItem('termcontrol-fleet-tab', tab); } catch { /* private window */ } };
  const draw = () => {
    const bots = newBotsNow(draw);
    const tabs = [['bots', 'בוטים', '/', bots?.waiting], ['terminals', 'טרמינלים', '/', 0], ['factory', 'מפעל', FACTORY_PAGE, factory?.pending], ...(watchpost?.setUp ? [['watchpost', 'Watchpost', WATCHPOST_PAGE, watchpost.pending]] : [])];
    nav.replaceChildren(...tabs.map(([id, name, href, n]) => {
      const a = document.createElement('a'); a.href = href; a.innerHTML = `${tabIcons[id]}<span>${name}</span>`;
      if (n) { const b = document.createElement('b'); b.textContent = n > 99 ? '99+' : n; a.append(b); a.setAttribute('aria-label', `${name}, ${n} מחכים לך`); }
      if (id === current) { a.setAttribute('aria-current', 'page'); a.onclick = (e) => { e.preventDefault(); nav.dispatchEvent(new CustomEvent('again', { bubbles: true })); }; }
      else if (id === 'bots' || id === 'terminals') a.onclick = open(id);
      return a;
    }));
  };
  const counts = async () => {
    try { const r = await fetch('/api/watchpost/summary'); if (r.ok) watchpost = await r.json(); } catch { /* keep the last answer */ }
    try { const r = await fetch('/api/factory/cards'); if (r.ok) factory = { pending: (await r.json()).pending || 0 }; } catch { /* keep the last answer */ }
    draw();
  };
  draw(); counts(); setInterval(() => { if (document.visibilityState === 'visible') counts(); }, 30000);
  return Object.assign(nav, { refresh: counts });
}
