import { useEffect, useState } from "react";
import {
  Bot,
  Cpu,
  GitBranch,
  Globe,
  Keyboard,
  Layers,
  ListFilter,
  ListTodo,
  Map,
  Monitor,
  Puzzle,
  Settings,
  SlidersHorizontal,
  Smartphone,
  TerminalSquare,
  Timer,
  Receipt,
  X,
} from "lucide-react";
import type { TerminalRendererMode } from "../lib/types";
import { getProviderCommand, loadProvidersConfig, saveProvidersConfig, type ProvidersConfig } from "../lib/providerConfig";
import type { BuiltInPluginId } from "../plugins/types";
import { BUILT_IN_PLUGINS } from "../plugins/registry";
import { normalizeProjectKey, usePluginStore } from "../plugins/pluginStore";
import { useWorkspaceStore } from "../stores/workspace";

export type SettingsTabId = "addons" | "general" | "terminal" | "shortcuts";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: SettingsTabId;
  activeProjectRoot?: string | null;
  activeProjectName?: string | null;
}

const TABS: Array<{ id: SettingsTabId; label: string; icon: typeof Puzzle }> = [
  { id: "addons", label: "תוספים (Add-ons)", icon: Puzzle },
  { id: "general", label: "כללי", icon: SlidersHorizontal },
  { id: "terminal", label: "טרמינל", icon: TerminalSquare },
  { id: "shortcuts", label: "קיצורי דרך", icon: Keyboard },
];

const PLUGIN_ICONS: Record<BuiltInPluginId, typeof Puzzle> = {
  map: Map,
  "master-plan": ListTodo,
  "git-monitor": GitBranch,
  termcontrol: Smartphone,
  "agent-providers": Bot,
  quests: Timer,
  watchpost: Receipt,
};

const VIEW_PLUGIN_IDS: readonly BuiltInPluginId[] = [
  "map",
  "master-plan",
  "git-monitor",
  "termcontrol",
];

const RENDERER_OPTIONS: Array<{
  value: TerminalRendererMode;
  label: string;
  desc: string;
  icon: typeof Cpu;
}> = [
  { value: "auto", label: "אוטומטי (מומלץ)", desc: "בוחר אוטומטית את מנוע הרינדור המהיר ביותר לסביבה.", icon: Cpu },
  { value: "native-gpu", label: "Native GPU", desc: "האצת חומרה מקומית לחדות וביצועים מקסימליים.", icon: Monitor },
  { value: "canvas2d", label: "Canvas 2D", desc: "יציב וקל, מתאים במיוחד לכמות גדולה של טרמינלים.", icon: Layers },
  { value: "web-xterm", label: "Web xterm", desc: "רינדור Web סטנדרטי לתאימות מלאה.", icon: Globe },
];

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: "Ctrl + K", desc: "חיפוש והרצת פקודות (Command Palette)" },
  { keys: "Ctrl + ,", desc: "פתיחת חלון ההגדרות והתוספים" },
  { keys: "Ctrl + Alt + N", desc: "פתיחת סוכן AI חדש" },
  { keys: "Escape", desc: "יציאה ממצב טרמינל מלא / סגירת חלונות" },
];

const iconBadgeStyle = {
  width: 32,
  height: 32,
  borderRadius: 8,
  background: "var(--surface-sunken, #121214)",
  border: "1px solid var(--border-subtle, #2a2a30)",
  display: "grid",
  placeItems: "center",
  color: "var(--text-secondary, #b0b0ba)",
  flexShrink: 0,
} as const;

export function SettingsModal({
  open,
  onClose,
  initialTab = "addons",
  activeProjectRoot,
  activeProjectName,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const settings = usePluginStore((state) => state.settings);
  const togglePlugin = usePluginStore((state) => state.togglePlugin);
  const setMasterPlanProjectEnabled = usePluginStore(
    (state) => state.setMasterPlanProjectEnabled,
  );

  const ui = useWorkspaceStore((state) => state.workspaceUiState);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const projectKey = normalizeProjectKey(activeProjectRoot || "");
  const projectMasterPlanOn = projectKey
    ? Boolean(settings.masterPlanProjects[projectKey])
    : false;

  const viewPlugins = BUILT_IN_PLUGINS.filter((p) => VIEW_PLUGIN_IDS.includes(p.id));
  const capabilityPlugins = BUILT_IN_PLUGINS.filter((p) => !VIEW_PLUGIN_IDS.includes(p.id));

  const renderPluginCard = (plugin: (typeof BUILT_IN_PLUGINS)[number]) => {
    const on = Boolean(settings.enabled[plugin.id]);
    const PluginIcon = PLUGIN_ICONS[plugin.id] ?? Puzzle;
    return (
      <div
        key={plugin.id}
        data-testid={`plugin-row-${plugin.id}`}
        style={{
          border: "1px solid var(--border-subtle, #2a2a2e)",
          borderRadius: 10,
          padding: "11px 13px",
          background: "var(--surface-elevated, #1c1c20)",
          display: "grid",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
          <div
            style={{
              ...iconBadgeStyle,
              color: on ? "var(--accent-fill, #d97757)" : "var(--text-secondary, #7e7e88)",
            }}
          >
            <PluginIcon size={16} aria-hidden="true" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>{plugin.hebrewName}</div>
            <div
              style={{
                fontSize: 12,
                color: "var(--text-secondary, #9a9aa2)",
                marginTop: 2,
              }}
            >
              {plugin.hebrewDescription}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`הפעל או כבה ${plugin.hebrewName}`}
            onClick={() => togglePlugin(plugin.id)}
            style={{
              minWidth: 58,
              height: 28,
              borderRadius: 999,
              border: on
                ? "1px solid var(--btn-primary-border, rgba(232, 162, 131, 0.52))"
                : "1px solid var(--border-subtle, #343430)",
              background: on ? "var(--btn-primary-bg, #1a1917)" : "#232320",
              color: on ? "var(--btn-primary-fg, #f0b49a)" : "#8f8e88",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
              padding: "0 11px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              flexShrink: 0,
            }}
          >
            {on && (
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: "var(--accent, #e8a283)",
                }}
              />
            )}
            {on ? "פעיל" : "כבוי"}
          </button>
        </div>

        {plugin.supportsPerProjectToggle && on && projectKey && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 8,
              borderTop: "1px dashed var(--border-subtle, #2c2c32)",
              fontSize: 12,
              color: "var(--text-secondary, #b0b0b8)",
            }}
          >
            <span>
              תיאום סוכנים ו-git floor לפרויקט הנוכחי ({activeProjectName || projectKey})
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={projectMasterPlanOn}
              onClick={() => setMasterPlanProjectEnabled(projectKey, !projectMasterPlanOn)}
              style={{
                minWidth: 52,
                height: 24,
                borderRadius: 999,
                border: "1px solid var(--border-subtle, #3a3a40)",
                background: projectMasterPlanOn ? "#4e8a6b" : "#26262a",
                color: projectMasterPlanOn ? "#f5f5f5" : "#9a9aa2",
                fontSize: 11.5,
                cursor: "pointer",
                padding: "0 9px",
              }}
            >
              {projectMasterPlanOn ? "מופעל" : "כבוי"}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="הגדרות TermFleet"
      data-testid="settings-modal"
      dir="rtl"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(0, 0, 0, 0.62)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(780px, 96vw)",
          height: "min(580px, 86vh)",
          background: "var(--surface-panel, #161618)",
          border: "1px solid var(--border-subtle, #2c2c30)",
          borderRadius: 14,
          color: "var(--text-primary, #ececee)",
          boxShadow: "0 24px 70px rgba(0, 0, 0, 0.6)",
          display: "grid",
          gridTemplateColumns: "204px 1fr",
          overflow: "hidden",
        }}
      >
        {/* Navigation column */}
        <aside
          style={{
            background: "var(--surface-sunken, #121214)",
            borderLeft: "1px solid var(--border-subtle, #26262a)",
            padding: "16px 10px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "4px 10px 14px",
              borderBottom: "1px solid var(--border-subtle, #222226)",
              marginBottom: 6,
            }}
          >
            <Settings size={16} aria-hidden="true" />
            <span style={{ fontSize: 14.5, fontWeight: 500 }}>הגדרות</span>
          </div>

          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`settings-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  width: "100%",
                  textAlign: "right",
                  padding: "9px 11px",
                  borderRadius: 8,
                  border: "1px solid",
                  background: selected ? "var(--surface-elevated, #1d1c1a)" : "transparent",
                  borderColor: selected ? "#35322e" : "transparent",
                  boxShadow: selected ? "inset -2px 0 0 var(--accent, #e8a283)" : "none",
                  color: selected ? "var(--text-primary, #f2f2f5)" : "var(--text-secondary, #9a9aa2)",
                  outline: "none",
                  fontSize: 13,
                  fontWeight: selected ? 500 : 400,
                  cursor: "pointer",
                }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Content column */}
        <section
          style={{
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <header
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "16px 20px 12px",
              borderBottom: "1px solid var(--border-subtle, #26262a)",
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 500 }}>
                {TABS.find((t) => t.id === activeTab)?.label}
              </h2>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-secondary, #9a9aa2)",
                  marginTop: 2,
                }}
              >
                {activeTab === "addons" && "הפעל או כבה תצוגות ויכולות מעל ליבת הטרמינלים"}
                {activeTab === "general" && "העדפות תצוגה, מיון וכתובת תצוגה מקדימה"}
                {activeTab === "terminal" && "ביצועים ומנוע רינדור של חלונות הטרמינל"}
                {activeTab === "shortcuts" && "קיצורי מקלדת מהירים לעבודה ב-TermFleet"}
              </div>
            </div>
            <button
              type="button"
              aria-label="סגור הגדרות"
              onClick={onClose}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--text-secondary, #9a9aa2)",
                cursor: "pointer",
                padding: 6,
                borderRadius: 8,
                display: "grid",
                placeItems: "center",
              }}
            >
              <X size={16} />
            </button>
          </header>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "16px 20px 20px",
              display: "grid",
              alignContent: "start",
              gap: 14,
            }}
          >
            {activeTab === "addons" && (
              <>
                <div style={{ display: "grid", gap: 8 }}>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: "var(--text-secondary, #8e8e98)",
                      letterSpacing: "0.02em",
                    }}
                  >
                    תצוגות בסרגל הצד
                  </div>
                  {viewPlugins.map(renderPluginCard)}
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: "var(--text-secondary, #8e8e98)",
                      letterSpacing: "0.02em",
                    }}
                  >
                    יכולות סוכנים ופוקוס
                  </div>
                  {capabilityPlugins.map(renderPluginCard)}
                </div>
              </>
            )}

            {activeTab === "general" && (
              <>
                <div
                  style={{
                    border: "1px solid var(--border-subtle, #2a2a2e)",
                    borderRadius: 10,
                    padding: "12px 14px",
                    background: "var(--surface-elevated, #1c1c20)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                    <div style={iconBadgeStyle}>
                      <ListFilter size={16} aria-hidden="true" />
                    </div>
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>
                        סידור רשימת הטרמינלים בסרגל
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary, #9a9aa2)", marginTop: 2 }}>
                        קיבוץ לפי פרויקטים או רשימה ידנית אחת
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    {(
                      [
                        { id: "project", label: "לפי פרויקט" },
                        { id: "manual", label: "ידני" },
                      ] as const
                    ).map((opt) => {
                      const active = ui.canvasSidebarSortMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateUi({ canvasSidebarSortMode: opt.id })}
                          style={{
                            padding: "6px 12px",
                            borderRadius: 8,
                            border: active
                              ? "1px solid var(--btn-primary-border, rgba(232, 162, 131, 0.52))"
                              : "1px solid var(--border-subtle, #3a3a40)",
                            background: active ? "var(--btn-primary-bg, #1a1917)" : "#242428",
                            color: active ? "var(--btn-primary-fg, #f0b49a)" : "#c8c8d0",
                            fontSize: 12,
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    border: "1px solid var(--border-subtle, #2a2a2e)",
                    borderRadius: 10,
                    padding: "12px 14px",
                    background: "var(--surface-elevated, #1c1c20)",
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                    <div style={iconBadgeStyle}>
                      <Globe size={16} aria-hidden="true" />
                    </div>
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>
                        כתובת תצוגה מקדימה (Preview URL)
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary, #9a9aa2)", marginTop: 2 }}>
                        הכתובת שתיפתח בלחיצה על כפתור התצוגה המקדימה
                      </div>
                    </div>
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    value={ui.previewUrl}
                    onChange={(e) => updateUi({ previewUrl: e.target.value })}
                    placeholder="http://localhost:5173"
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "1px solid var(--border-subtle, #34343a)",
                      background: "var(--surface-sunken, #121214)",
                      color: "var(--text-primary, #ececee)",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </>
            )}

            {activeTab === "terminal" && (
              <>
                {RENDERER_OPTIONS.map((opt) => {
                  const selected = ui.terminalRendererMode === opt.value;
                  const OptIcon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateUi({ terminalRendererMode: opt.value })}
                      style={{
                        textAlign: "right",
                        border: "1px solid",
                        borderColor: selected
                          ? "var(--accent-fill, #d97757)"
                          : "var(--border-subtle, #2a2a2e)",
                        borderRadius: 10,
                        padding: "12px 14px",
                        background: selected
                          ? "rgba(217, 119, 87, 0.1)"
                          : "var(--surface-elevated, #1c1c20)",
                        color: "var(--text-primary, #ececee)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                        <div
                          style={{
                            ...iconBadgeStyle,
                            color: selected
                              ? "var(--accent-fill, #d97757)"
                              : "var(--text-secondary, #9a9aa2)",
                          }}
                        >
                          <OptIcon size={16} aria-hidden="true" />
                        </div>
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 500 }}>{opt.label}</div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--text-secondary, #9a9aa2)",
                              marginTop: 2,
                            }}
                          >
                            {opt.desc}
                          </div>
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 11.5,
                          color: selected
                            ? "var(--accent-fill, #d97757)"
                            : "var(--text-secondary, #7a7a82)",
                          fontWeight: 500,
                        }}
                      >
                        {selected ? "נבחר" : ""}
                      </span>
                    </button>
                  );
                })}
                <AgyCommandSettingRow />
              </>
            )}

            {activeTab === "shortcuts" && (
              <div
                style={{
                  border: "1px solid var(--border-subtle, #2a2a2e)",
                  borderRadius: 10,
                  background: "var(--surface-elevated, #1c1c20)",
                  overflow: "hidden",
                }}
              >
                {SHORTCUTS.map((item, idx) => (
                  <div
                    key={item.keys}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "11px 14px",
                      borderTop: idx === 0 ? "none" : "1px solid var(--border-subtle, #26262a)",
                      gap: 12,
                    }}
                  >
                    <span style={{ fontSize: 13 }}>{item.desc}</span>
                    <kbd
                      dir="ltr"
                      style={{
                        fontSize: 11.5,
                        fontFamily: "var(--font-mono, monospace)",
                        padding: "3px 8px",
                        borderRadius: 6,
                        background: "var(--surface-sunken, #121214)",
                        border: "1px solid var(--border-subtle, #34343a)",
                        color: "var(--text-primary, #ececee)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function AgyCommandSettingRow() {
  const [config, setConfig] = useState<ProvidersConfig>({});
  const [value, setValue] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    void loadProvidersConfig().then((loaded) => {
      if (!active) return;
      setConfig(loaded);
      setValue(loaded.agy?.command ?? "");
    });
    return () => { active = false; };
  }, []);

  const save = async (nextCommand: string) => {
    const trimmed = nextCommand.trim();
    const nextConfig: ProvidersConfig = { ...config };
    if (trimmed) nextConfig.agy = { command: trimmed };
    else delete nextConfig.agy;
    try {
      const saved = await saveProvidersConfig(nextConfig);
      setConfig(saved);
      setStatus(trimmed ? "נשמר" : "אופס לברירת מחדל (agy)");
    } catch {
      setStatus("שגיאה בשמירה");
    }
  };

  return (
    <div
      style={{
        border: "1px solid var(--border-subtle, #2a2a2e)",
        borderRadius: 10,
        padding: "12px 14px",
        background: "var(--surface-elevated, #1c1c20)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        marginTop: 6,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <label htmlFor="agy-launch-command" style={{ fontSize: 13.5, fontWeight: 500 }}>
          פקודת הפעלה ל-AGY CLI
        </label>
        {status && (
          <span style={{ fontSize: 11.5, color: "var(--accent-fill, #d97757)" }}>{status}</span>
        )}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id="agy-launch-command"
          type="text"
          dir="ltr"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="agy (או ~/.local/bin/agy-api 1)"
          style={{
            flex: 1,
            padding: "8px 10px",
            borderRadius: 8,
            border: "1px solid var(--border-subtle, #34343a)",
            background: "var(--surface-sunken, #121214)",
            color: "var(--text-primary, #ececee)",
            fontFamily: "var(--font-mono, monospace)",
            fontSize: 12.5,
          }}
        />
        <button
          type="button"
          onClick={() => void save(value)}
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            border: "1px solid var(--accent-fill, #d97757)",
            background: "rgba(217, 119, 87, 0.14)",
            color: "var(--text-primary, #ececee)",
            fontSize: 12.5,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          שמור
        </button>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-secondary, #9a9aa2)" }}>
        ברירת מחדל: <code dir="ltr">{getProviderCommand("agy", {})}</code> · נשמר ב-
        <code dir="ltr">~/.config/termfleet/providers.json</code>
      </div>
    </div>
  );
}
