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
  if (char === "" || char === "\u0000" || char === " ") return true;
  return /^[\s\p{P}\p{S}\p{N}]$/u.test(char);
}

export function rowHasRtl(chars: ReadonlyArray<string>): boolean {
  return chars.some(isRtlChar);
}

/**
 * Map each logical column to the column its glyph is drawn in. Identity for a
 * row with no right-to-left text.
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
    i = end + 1;
  }
  return map;
}
