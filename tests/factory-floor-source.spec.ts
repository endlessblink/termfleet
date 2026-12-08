import { expect, test } from "@playwright/test";
import { chooseFloor, HUB_DOWN_NOTE, PC_FLOOR } from "../src/lib/factoryFloorSource";

test("the hub floor is shown when its data answers", () => {
  expect(chooseFloor({ base: "https://hub.example.ts.net", configured: true, reachable: true }))
    .toEqual({ src: "https://hub.example.ts.net/factory/floor", note: null });
});

test("an unreachable hub falls back to the PC floor and says the server is not available", () => {
  expect(chooseFloor({ base: "https://hub.example.ts.net", configured: true, reachable: false }))
    .toEqual({ src: PC_FLOOR, note: HUB_DOWN_NOTE });
  expect(HUB_DOWN_NOTE).toContain("השרת לא זמין");
});

test("the PC Watchpost keeps its own floor page with no warning", () => {
  for (const base of ["http://127.0.0.1:6010", "http://localhost:6010"]) {
    expect(chooseFloor({ base, configured: true, reachable: false })).toEqual({ src: PC_FLOOR, note: null });
  }
});
