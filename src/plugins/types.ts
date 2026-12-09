import type { ComponentType } from "react";

export type BuiltInPluginId =
  | "map"
  | "master-plan"
  | "agent-providers"
  | "git-monitor"
  | "termcontrol"
  | "quests"
  | "watchpost";

export type PluginSlotName =
  | "headerActions"
  | "sidebarSection"
  | "fullView"
  | "mapCardFooter"
  | "settingsPanel";

export interface TermFleetPluginManifest {
  id: BuiltInPluginId;
  name: string;
  hebrewName: string;
  description: string;
  hebrewDescription: string;
  defaultEnabledForNewUsers: boolean;
  supportsPerProjectToggle?: boolean;
}

export interface TermFleetPlugin extends TermFleetPluginManifest {
  slots?: Partial<Record<PluginSlotName, () => Promise<{ default: ComponentType }>>>;
}

export interface PluginSettingsState {
  version: 1;
  enabled: Record<BuiltInPluginId, boolean>;
  /** Per-project opt-in map for master-plan-board git floor & agent hooks. */
  masterPlanProjects: Record<string, boolean>;
}
