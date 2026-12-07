// S2.161 decision A (manager, 7 Dec): a card the two buttons cannot express opens in the one waiting sheet "unchanged in content
// and behaviour". The cards' styles were written for the conversation (`#main .bot-feed …`, `main …`); the sheet lives in the
// message box panel, outside it. Instead of a second copy of every card rule, the conversation's rules are mirrored once onto
// the sheet's card holder (`.wait-home .wm-card`), so a card looks exactly the same in both places and stays in step with them.
const SCOPE = /^(?:body(?:[.#][\w-]+)*\s+)?(?:#main|main)(?:\s+\.bot-feed)?(?=[\s>]|$)/;

/** One selector list, with every part that starts in the conversation also written for the sheet's card holder. */
export function mirrorSelector(selectorText, to = '.wait-home .wm-card') {
  const parts = splitSelectors(selectorText).map((s) => s.trim()).filter(Boolean);
  const mirrored = parts.filter((s) => SCOPE.test(s)).map((s) => s.replace(SCOPE, to));
  return mirrored.length ? mirrored.join(', ') : null;
}

/** Splits a selector list on top-level commas only (not inside :is(…) or :not(…)). */
function splitSelectors(text) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(text)) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** The mirrored CSS text for the given rules (CSSRuleList-like), media blocks kept around their rules. */
export function mirrorRules(rules, to) {
  let css = '';
  for (const rule of rules) {
    if (rule.selectorText !== undefined) {
      const sel = mirrorSelector(rule.selectorText, to);
      if (sel) css += `${sel}{${rule.style.cssText}}\n`;
    } else if (rule.media && rule.cssRules) {
      const inner = mirrorRules(rule.cssRules, to);
      if (inner) css += `@media ${rule.media.mediaText}{${inner}}\n`;
    }
  }
  return css;
}

/** Adds the mirrored rules to the page once (again when called after more style sheets arrive). */
export function mirrorCardStyles(doc = document, to = '.wait-home .wm-card') {
  let css = '';
  for (const sheet of doc.styleSheets) {
    if (sheet.ownerNode?.id === 'sheet-card-mirror') continue;
    let rules; try { rules = sheet.cssRules; } catch { continue; } // a sheet from another origin cannot be read
    css += mirrorRules(rules, to);
  }
  let el = doc.getElementById('sheet-card-mirror');
  if (!el) { el = doc.createElement('style'); el.id = 'sheet-card-mirror'; doc.head.append(el); }
  if (el.textContent !== css) el.textContent = css;
  return css.length;
}
