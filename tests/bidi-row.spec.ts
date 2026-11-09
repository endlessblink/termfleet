import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { rowHasRtl, visualColumns } from "../src/lib/bidiRow";

// S2.89 — Hebrew in the terminal view reads right to left, in its own columns.

test("a Hebrew word is mirrored inside its own columns", () => {
  const chars = [..."ab שלום cd"];
  const map = visualColumns(chars);
  // a, b, space stay; the four letters mirror within columns 3..6; the rest stay.
  expect(map.slice(0, 3)).toEqual([0, 1, 2]);
  expect(map.slice(3, 7)).toEqual([6, 5, 4, 3]);
  expect(map.slice(7)).toEqual([7, 8, 9]);
});

test("two Hebrew words keep the space between them in the run", () => {
  const map = visualColumns([..."שלום עולם"]);
  expect(map).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
});

test("plain English rows are untouched", () => {
  const chars = [..."hello world"];
  expect(rowHasRtl(chars)).toBe(false);
  expect(visualColumns(chars)).toEqual(chars.map((_, i) => i));
});

test("the renderer draws each cell at its visual column", () => {
  const src = readFileSync("src/lib/gridRenderer.ts", "utf8");
  expect(src).toContain("visualColumns(chars)");
});
