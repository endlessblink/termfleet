// S2.89 / TC-018 — visual order of one terminal row for right-to-left scripts.
//
// The PTY hands the grid text in LOGICAL order (Hebrew letters first-to-last as
// typed). Drawing one glyph per cell left to right therefore shows every Hebrew
// word backwards. A terminal keeps its monospace columns, so the fix is a pure
// column permutation: each run of right-to-left text (plus the spaces and
// punctuation between its words) is mirrored inside the columns it occupies,
// everything else stays put.

const RTL_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0590, 0x05ff], // Hebrew
  [0x0600, 0x06ff], // Arabic
  [0x0700, 0x074f], // Syriac
  [0x0750, 0x077f], // Arabic supplement
  [0xfb1d, 0xfb4f], // Hebrew presentation forms
  [0xfb50, 0xfdff], // Arabic presentation forms A
  [0xfe70, 0xfeff], // Arabic presentation forms B
];

function isRtlCp(cp: number): boolean {
  for (const [lo, hi] of RTL_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

function isRtlChar(char: string): boolean {
  return isRtlCp(char.codePointAt(0) ?? 0);
}

/** Spaces, punctuation and digits that sit between two RTL words stay inside the run. */
function isNeutral(char: string): boolean {
  if (char === "" || char === "\u0000" || char === " ") return true;
  return /^[\s\p{P}\p{S}\p{N}]$/u.test(char);
}

function isDigit(char: string): boolean {
  return /^\p{N}$/u.test(char);
}

function isNumericJoiner(char: string): boolean {
  return char === "." || char === "," || char === ":" || char === "/";
}

const BIDI_MIRROR_MAP: Record<string, string> = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
};

/** Mirror directional bracket glyphs when drawn inside a right-to-left run. */
export function mirrorBidiChar(char: string): string {
  return BIDI_MIRROR_MAP[char] ?? char;
}

/** True for Hebrew combining marks (nikud/cantillation, U+0591..U+05C7). */
export function isHebrewCombiningMark(char: string): boolean {
  const cp = char.codePointAt(0) ?? 0;
  return cp >= 0x0591 && cp <= 0x05c7;
}

export function rowHasRtl(chars: ReadonlyArray<string>): boolean {
  return chars.some(isRtlChar);
}

/**
 * Map each logical column to the column its glyph is drawn in. Identity for a
 * row with no right-to-left text.
 *
 * Inside an RTL run, contiguous numeric sequences (digits plus internal
 * separators like `2026`, `14:30`, `3.14`) are kept left-to-right per Unicode
 * BiDi rules so numbers between Hebrew words are never drawn backwards.
 */
export function visualColumns(chars: ReadonlyArray<string>): number[] {
  const map = chars.map((_, i) => i);
  const n = chars.length;
  let i = 0;
  while (i < n) {
    if (!isRtlChar(chars[i])) {
      i += 1;
      continue;
    }
    // Extend over RTL letters and the neutrals between them, not trailing neutrals.
    let end = i;
    let j = i + 1;
    while (j < n) {
      if (isRtlChar(chars[j])) {
        end = j;
        j += 1;
      } else if (isNeutral(chars[j])) {
        j += 1;
      } else {
        break;
      }
    }
    for (let k = i; k <= end; k += 1) map[k] = i + end - k;

    // Re-reverse contiguous numeric runs inside [i..end] so digits read LTR.
    let numStart = i;
    while (numStart <= end) {
      if (!isDigit(chars[numStart])) {
        numStart += 1;
        continue;
      }
      let numEnd = numStart;
      let cursor = numStart + 1;
      while (cursor <= end) {
        if (isDigit(chars[cursor])) {
          numEnd = cursor;
          cursor += 1;
        } else if (
          isNumericJoiner(chars[cursor]) &&
          cursor + 1 <= end &&
          isDigit(chars[cursor + 1])
        ) {
          cursor += 1;
        } else {
          break;
        }
      }
      if (numEnd > numStart) {
        const span = numEnd - numStart;
        for (let offset = 0; offset < Math.floor((span + 1) / 2); offset += 1) {
          const left = numStart + offset;
          const right = numEnd - offset;
          const tmp = map[left];
          map[left] = map[right];
          map[right] = tmp;
        }
      }
      numStart = numEnd + 1;
    }

    i = end + 1;
  }
  return map;
}


/**
 * Returns a boolean mask marking each logical column that belongs to an RTL
 * run (so directional brackets inside those runs can be mirrored when drawn).
 */
export function rtlRunColumns(chars: ReadonlyArray<string>): boolean[] {
  const mask = new Array<boolean>(chars.length).fill(false);
  const n = chars.length;
  let i = 0;
  while (i < n) {
    if (!isRtlChar(chars[i])) {
      i += 1;
      continue;
    }
    let end = i;
    let j = i + 1;
    while (j < n) {
      if (isRtlChar(chars[j])) {
        end = j;
        j += 1;
      } else if (isNeutral(chars[j])) {
        j += 1;
      } else {
        break;
      }
    }
    for (let k = i; k <= end; k += 1) mask[k] = true;
    i = end + 1;
  }
  return mask;
}
