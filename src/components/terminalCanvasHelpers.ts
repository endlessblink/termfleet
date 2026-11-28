export const FONT_FAMILY =
  '"Hack", "JetBrains Mono", "Geist Mono", "Cascadia Code", "Consolas", monospace';
export const FONT_SIZE_PX = 14;
export const BACKGROUND_SNAPSHOT_INTERVAL_MS = 10_000;
export const LINE_HEIGHT = 1.2;
export const FONT_WEIGHT_BOOST_PX = 0;

export const TERMINAL_FONT_FACES = [
  `${FONT_SIZE_PX}px "Hack"`,
  `700 ${FONT_SIZE_PX}px "Hack"`,
  `italic ${FONT_SIZE_PX}px "Hack"`,
  `italic 700 ${FONT_SIZE_PX}px "Hack"`,
];

export const TRANSIENT_ATTACH_RETRY_DELAYS_MS = [150, 400, 900];
export const FONT_LOAD_TIMEOUT_MS = 1500;
export const MAP_PROJECTION_MAX_DPR = 1.25;
export const GTK_TERMINAL_CLIPBOARD_SHORTCUT_EVENT =
  "terminal-workspace-gtk-clipboard-shortcut";

export const DEFAULT_TERMINAL_MODES = {
  appCursor: false,
  bracketedPaste: false,
  altScreen: false,
  mouseReport: false,
  alternateScroll: false,
  alternateScrollSet: false,
  sgrMouse: false,
  hasHistory: false,
  mouseMotion: false,
  mouseDrag: false,
};

export function isTransientAttachError(error: unknown): boolean {
  const message = String(error);
  return /\b(?:EAGAIN|Resource temporarily unavailable|os error 11)\b/i.test(message);
}

export function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function sanitizePasteLogLine(line: string, corrId?: string): string {
  const safeLine = line
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "?")
    .slice(0, 900);
  return corrId ? `corr=${corrId} ${safeLine}` : safeLine;
}

export function newCorrId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return `c${Date.now().toString(36).slice(-6)}`;
  }
}
