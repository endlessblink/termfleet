import { create } from "zustand";
import type { BuiltInPluginId, PluginSettingsState } from "./types";

export const TERMFLEET_PLUGINS_STORAGE_KEY = "termfleet.plugins.v1";

export const ALL_PLUGIN_IDS: readonly BuiltInPluginId[] = [
  "map",
  "master-plan",
  "agent-providers",
  "git-monitor",
  "termcontrol",
  "quests",
  "watchpost",
] as const;

export function normalizeProjectKey(projectRoot: string): string {
  return String(projectRoot || "").trim().replace(/\/+$/, "");
}

export function defaultPluginSettings(isExistingUser: boolean): PluginSettingsState {
  if (isExistingUser) {
    return {
      version: 1,
      enabled: {
        map: true,
        "master-plan": true,
        "agent-providers": true,
        "git-monitor": true,
        termcontrol: true,
        quests: true,
        watchpost: false,
      },
      masterPlanProjects: {},
    };
  }
  return {
    version: 1,
    enabled: {
      map: true,
      "master-plan": true,
      "agent-providers": true,
      "git-monitor": true,
      termcontrol: false,
      quests: false,
      watchpost: false,
    },
    masterPlanProjects: {},
  };
}

export function parsePluginSettings(
  raw: string | null | undefined,
  isExistingUser: boolean,
): PluginSettingsState {
  const fallback = defaultPluginSettings(isExistingUser);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const enabled = { ...fallback.enabled };
    if (parsed.enabled && typeof parsed.enabled === "object") {
      for (const id of ALL_PLUGIN_IDS) {
        if (typeof parsed.enabled[id] === "boolean") {
          enabled[id] = parsed.enabled[id];
        }
      }
    }
    const masterPlanProjects: Record<string, boolean> = {};
    if (parsed.masterPlanProjects && typeof parsed.masterPlanProjects === "object") {
      for (const [k, v] of Object.entries(parsed.masterPlanProjects)) {
        const key = normalizeProjectKey(k);
        if (key && typeof v === "boolean") {
          masterPlanProjects[key] = v;
        }
      }
    }
    return { version: 1, enabled, masterPlanProjects };
  } catch {
    return fallback;
  }
}

function detectExistingUser(): boolean {
  try {
    return Boolean(
      localStorage.getItem("termfleet.projectBoard.selected.v1") ||
        localStorage.getItem("terminal-workspace-state") ||
        localStorage.getItem("termfleet.workspace.v1"),
    );
  } catch {
    return true;
  }
}

function readInitialSettings(): PluginSettingsState {
  try {
    return parsePluginSettings(
      localStorage.getItem(TERMFLEET_PLUGINS_STORAGE_KEY),
      detectExistingUser(),
    );
  } catch {
    return defaultPluginSettings(true);
  }
}

function persistSettings(state: PluginSettingsState): void {
  try {
    localStorage.setItem(TERMFLEET_PLUGINS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage quota / private mode errors */
  }
}

interface PluginStoreValue {
  settings: PluginSettingsState;
  setPluginEnabled: (id: BuiltInPluginId, enabled: boolean) => void;
  togglePlugin: (id: BuiltInPluginId) => void;
  setMasterPlanProjectEnabled: (projectRoot: string, enabled: boolean) => void;
  isMasterPlanProjectEnabled: (projectRoot: string) => boolean;
}

export const usePluginStore = create<PluginStoreValue>((set, get) => ({
  settings: readInitialSettings(),
  setPluginEnabled: (id, enabled) => {
    const next: PluginSettingsState = {
      ...get().settings,
      enabled: { ...get().settings.enabled, [id]: Boolean(enabled) },
    };
    persistSettings(next);
    set({ settings: next });
  },
  togglePlugin: (id) => {
    const current = get().settings.enabled[id];
    get().setPluginEnabled(id, !current);
  },
  setMasterPlanProjectEnabled: (projectRoot, enabled) => {
    const key = normalizeProjectKey(projectRoot);
    if (!key) return;
    const next: PluginSettingsState = {
      ...get().settings,
      masterPlanProjects: {
        ...get().settings.masterPlanProjects,
        [key]: Boolean(enabled),
      },
    };
    persistSettings(next);
    set({ settings: next });
  },
  isMasterPlanProjectEnabled: (projectRoot) => {
    const key = normalizeProjectKey(projectRoot);
    if (!key) return false;
    return Boolean(get().settings.masterPlanProjects[key]);
  },
}));

export function usePluginEnabled(id: BuiltInPluginId): boolean {
  return usePluginStore((state) => Boolean(state.settings.enabled[id]));
}
