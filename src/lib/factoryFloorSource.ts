// Which floor the TermFleet factory view shows (E-29, Noam 8 Dec 2026). The backend reads the address from
// Watchpost's own setting (WATCHPOST_FLOOR_URL, else WATCHPOST_URL) and says whether its floor data answered.
export const PC_FLOOR = "http://127.0.0.1:6010/local/views/factory/floor-v1.html";
const PC_BASES = new Set(["http://127.0.0.1:6010", "http://localhost:6010"]);
export const HUB_DOWN_NOTE = "השרת לא זמין · מוצגת התצוגה מהמחשב";

export type FloorSource = { base: string; configured: boolean; reachable: boolean };
export type FloorShown = { src: string; note: string | null };

export const PC_ONLY: FloorSource = { base: "http://127.0.0.1:6010", configured: false, reachable: false };

/** The configured floor when it answers, else the PC floor with a plain note (never an empty factory). */
export function chooseFloor(source: FloorSource): FloorShown {
  if (PC_BASES.has(source.base)) return { src: PC_FLOOR, note: null };
  if (source.reachable) return { src: `${source.base}/factory/floor`, note: null };
  return { src: PC_FLOOR, note: HUB_DOWN_NOTE };
}
