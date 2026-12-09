import type { BuiltInPluginId, PluginSlotName, TermFleetPlugin } from "./types";

export const BUILT_IN_PLUGINS: readonly TermFleetPlugin[] = [
  {
    id: "map",
    name: "Operations Map & Drawing Board",
    hebrewName: "מפת טרמינלים ולוח ציור",
    description: "Spatial terminal map canvas, cards, lanes, and embedded drawing board.",
    hebrewDescription: "מפת הטרמינלים האינטראקטיבית, כרטיסים ולוח הציור שבתוכה. כשכבוי — עבודה בטרמינלים רגילים.",
    defaultEnabledForNewUsers: true,
  },
  {
    id: "master-plan",
    name: "Master Plan & Agent Board",
    hebrewName: "קאנבן, משימות ותיאום סוכנים",
    description: "Project task board, task binding on map cards, Who Works on What, and per-project multi-agent git coordination.",
    hebrewDescription: "לוח המשימות (קאנבן), קישור משימה לטרמינל, ותיאום סוכנים לכל פרויקט.",
    defaultEnabledForNewUsers: true,
    supportsPerProjectToggle: true,
  },
  {
    id: "agent-providers",
    name: "AI Agent Providers",
    hebrewName: "סוכני AI (Claude / Codex / OpenCode)",
    description: "Managed agent launch (model & effort), status cockpit, token budget, and agent sleep.",
    hebrewDescription: "הפעלת סוכנים עם בחירת מודל ו-effort, קוקפיט בכרטיס, מעקב טוקנים ושינה אוטומטית.",
    defaultEnabledForNewUsers: true,
  },
  {
    id: "git-monitor",
    name: "Git Monitor",
    hebrewName: "תצוגת Git ומעקב שינויים",
    description: "Git status, branch graph, and repository monitoring view in the sidebar rail.",
    hebrewDescription: "תצוגת סטטוס Git, ענפים ומעקב שינויים בסרגל הצד.",
    defaultEnabledForNewUsers: true,
  },
  {
    id: "termcontrol",
    name: "TermControl Remote & Bots",
    hebrewName: "שלט סלולרי ובוטים (TermControl)",
    description: "Mobile remote control, bot sidebar, startup question cards, and push notifications.",
    hebrewDescription: "שליטה מהסלולרי, מסך סוכנים ובוטים, כרטיסי שאלות הפעלה והתראות.",
    defaultEnabledForNewUsers: false,
  },
  {
    id: "quests",
    name: "Quests & Focus Timer",
    hebrewName: "קווסטים וטיימר פוקוס",
    description: "Focus timer, workstream quests, and progress beam in the header.",
    hebrewDescription: "טיימר פוקוס, משימות קווסט וגיימיפיקציה בסרגל העליון.",
    defaultEnabledForNewUsers: false,
    slots: {
      headerActions: () => import("./quests/QuestsHeaderSlot"),
    },
  },
  {
    // Optional and off for everyone, existing users too: the public TermFleet never depends on Watchpost.
    id: "watchpost",
    name: "Watchpost",
    hebrewName: "Watchpost",
    description: "Today's news with the nightly audit, decisions waiting for you, tasks by project and the factory, from your Watchpost (WATCHPOST_URL).",
    hebrewDescription: "מה חדש היום ואודיט הלילה, החלטות שמחכות לך, משימות לפי פרויקט ומסך המפעל, מה-Watchpost שלך (WATCHPOST_URL).",
    defaultEnabledForNewUsers: false,
    slots: {
      headerActions: () => import("./watchpost/WatchpostHeaderSlot"),
    },
  },
] as const;

export function getBuiltInPlugin(id: BuiltInPluginId): TermFleetPlugin | undefined {
  return BUILT_IN_PLUGINS.find((plugin) => plugin.id === id);
}

export function getEnabledSlotLoaders(
  slot: PluginSlotName,
  enabledMap: Record<BuiltInPluginId, boolean>,
): Array<{ id: BuiltInPluginId; loader: () => Promise<{ default: React.ComponentType }> }> {
  const out: Array<{ id: BuiltInPluginId; loader: () => Promise<{ default: React.ComponentType }> }> = [];
  for (const plugin of BUILT_IN_PLUGINS) {
    if (!enabledMap[plugin.id]) continue;
    const loader = plugin.slots?.[slot];
    if (loader) out.push({ id: plugin.id, loader });
  }
  return out;
}
