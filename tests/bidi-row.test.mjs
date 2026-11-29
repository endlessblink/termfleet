import test from "node:test";
import assert from "node:assert/strict";
import {
  rowHasRtl,
  visualColumns,
  mirrorBidiChar,
  isHebrewCombiningMark,
  rtlRunColumns,
} from "../src/lib/bidiRow.ts";

function renderVisual(text) {
  const chars = [...text];
  const map = visualColumns(chars);
  const out = new Array(chars.length);
  for (let i = 0; i < chars.length; i += 1) {
    out[map[i]] = chars[i];
  }
  return out.join("");
}

test("pure LTR rows stay untouched", () => {
  assert.equal(rowHasRtl([..."hello 2026"]), false);
  assert.equal(renderVisual("hello 2026"), "hello 2026");
});

test("pure Hebrew words reverse into visual RTL order", () => {
  assert.equal(rowHasRtl([..."שלום עולם"]), true);
  assert.equal(renderVisual("שלום עולם"), "םלוע םולש");
});

test("numbers and times inside Hebrew runs stay left-to-right", () => {
  assert.equal(renderVisual("שלום 2026 עולם"), "םלוע 2026 םולש");
  assert.equal(renderVisual("שעה 14:30 היום"), "םויה 14:30 העש");
  assert.equal(renderVisual("גרסה 3.14 מוכנה"), "הנכומ 3.14 הסרג");
});

test("mixed Hebrew and ASCII keeps ASCII runs intact", () => {
  assert.equal(renderVisual("שלום abc עולם"), "םולש abc םלוע");
});

test("mirrorBidiChar mirrors brackets and leaves other chars unchanged", () => {
  assert.equal(mirrorBidiChar("("), ")");
  assert.equal(mirrorBidiChar(")"), "(");
  assert.equal(mirrorBidiChar("["), "]");
  assert.equal(mirrorBidiChar("{"), "}");
  assert.equal(mirrorBidiChar("א"), "א");
});

test("isHebrewCombiningMark recognizes nikud and rejects base letters", () => {
  assert.equal(isHebrewCombiningMark("\u05b8"), true); // qamats
  assert.equal(isHebrewCombiningMark("\u05bc"), true); // dagesh
  assert.equal(isHebrewCombiningMark("א"), false);
  assert.equal(isHebrewCombiningMark("a"), false);
});


test("rtlRunColumns marks Hebrew runs so brackets mirror visually inside Hebrew", () => {
  const chars = [..."שלום (א) עולם"];
  const map = visualColumns(chars);
  const mask = rtlRunColumns(chars);
  const out = new Array(chars.length);
  for (let i = 0; i < chars.length; i += 1) {
    out[map[i]] = mask[i] ? mirrorBidiChar(chars[i]) : chars[i];
  }
  assert.equal(out.join(""), "םלוע (א) םולש");
  // ASCII parentheses outside Hebrew runs are NOT marked in rtlRunColumns
  assert.deepEqual(rtlRunColumns([..."(ok)"]), [false, false, false, false]);
});
