// The interface's layout direction, one rule for the whole app (his words R-36163: "שתהיה גם אפשרות בהגדרות - להשאיר ראק את הממשך
// משמאל לימין גם כשכל היתר יהיה מימין לשמאל"). A stored choice in general settings: "לפי השפה" (default: Hebrew labels mirror the
// layout) or "משמאל לימין" (the layout stays left-to-right while the labels stay Hebrew). Text keeps its own language's direction
// everywhere (dir="auto"); this decides only where things sit: the page, the menus, the chat's blocks and the swipe direction.
export const LAYOUT_KEY = 'termcontrol-layout';

export function layoutChoice() {
  try { return globalThis.localStorage?.getItem(LAYOUT_KEY) === 'ltr' ? 'ltr' : 'auto'; } catch { return 'auto'; }
}

/** The direction the interface is laid out in, for labels in `lang`. */
export function layoutDir(lang) {
  return layoutChoice() === 'ltr' ? 'ltr' : (lang === 'he' ? 'rtl' : 'ltr');
}
