// Watchpost plugin data layer (Noam, 9 Dec 2026). Off by default; the public TermFleet never calls this.
// Address rule: never hard-coded. The plugin's own setting, else WATCHPOST_URL (read by the desktop
// backend from the environment or ~/.config/watchpost/agent.env). The endpoint contract Watchpost
// serves is in docs/watchpost-plugin-endpoints.md.
import { create } from "zustand";

export const WATCHPOST_SETTINGS_KEY = "termfleet.watchpost.v1";

export type WatchpostScreen = "today" | "decisions" | "tasks" | "factory";
export const ALL_SCREENS: readonly WatchpostScreen[] = ["today", "decisions", "tasks", "factory"];

export interface WatchpostSettings {
  version: 1;
  /** Empty = use WATCHPOST_URL from this computer. */
  url: string;
  show: Record<WatchpostScreen, boolean>;
}

export function defaultWatchpostSettings(): WatchpostSettings {
  return { version: 1, url: "", show: { today: true, decisions: true, tasks: true, factory: true } };
}

export function cleanBase(value: string): string | null {
  const v = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s]+$/.test(v) || v.length > 200) return null;
  return v;
}

export function parseWatchpostSettings(raw: string | null | undefined): WatchpostSettings {
  const fallback = defaultWatchpostSettings();
  if (!raw) return fallback;
  try {
    const p = JSON.parse(raw);
    const url = typeof p?.url === "string" ? (cleanBase(p.url) ?? "") : "";
    const show = { ...fallback.show };
    for (const s of ALL_SCREENS) if (typeof p?.show?.[s] === "boolean") show[s] = p.show[s];
    return { version: 1, url, show };
  } catch {
    return fallback;
  }
}

function readSettings(): WatchpostSettings {
  try { return parseWatchpostSettings(localStorage.getItem(WATCHPOST_SETTINGS_KEY)); } catch { return defaultWatchpostSettings(); }
}

interface SettingsStore {
  settings: WatchpostSettings;
  update: (patch: Partial<Omit<WatchpostSettings, "version">>) => void;
}

export const useWatchpostSettings = create<SettingsStore>((set, get) => ({
  settings: readSettings(),
  update: (patch) => {
    const next: WatchpostSettings = { ...get().settings, ...patch, version: 1 };
    try { localStorage.setItem(WATCHPOST_SETTINGS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    set({ settings: next });
  },
}));

// ---------- transport ----------

export interface WatchpostReply { status: number; body: string; base: string; source: string; key?: string }

type Invoke = (cmd: string, args: Record<string, unknown>) => Promise<WatchpostReply>;

function hasTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let invokeImpl: Invoke | null = null;
async function tauriInvoke(cmd: string, args: Record<string, unknown>): Promise<WatchpostReply> {
  if (!invokeImpl) {
    const mod = await import("@tauri-apps/api/core");
    invokeImpl = mod.invoke as Invoke;
  }
  return invokeImpl(cmd, args);
}

type Transport = (method: "GET" | "POST", path: string, body?: unknown) => Promise<WatchpostReply>;
let transport: Transport | null = null;
/** The phone page sends every call through its own server, which holds the write key (src/phone-watchpost). */
export function setWatchpostTransport(fn: Transport): void { transport = fn; }

/** One call to Watchpost. Desktop: through the backend (curl, CSP stays closed). Browser: direct fetch to the plugin's own address. */
export async function watchpostRequest(method: "GET" | "POST", path: string, body?: unknown): Promise<WatchpostReply> {
  if (transport) return transport(method, path, body);
  const pluginUrl = useWatchpostSettings.getState().settings.url;
  const json = body === undefined ? undefined : JSON.stringify(body);
  if (hasTauri()) {
    return tauriInvoke("watchpost_request", { method, path, body: json ?? null, pluginUrl: pluginUrl || null });
  }
  const base = cleanBase(pluginUrl);
  if (!base) return { status: 0, body: "", base: "", source: "" };
  try {
    const res = await fetch(base + path, {
      method,
      headers: json ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
      body: json,
    });
    return { status: res.status, body: await res.text(), base, source: "plugin" };
  } catch {
    return { status: 0, body: "", base, source: "plugin" };
  }
}

/** What a screen shows when its data is not there. */
export type LoadState = "loading" | "ok" | "not-set-up" | "offline" | "not-ready" | "error";

/** key: the write key file ~/.config/termfleet/watchpost-key is "ok", "missing" or "unsafe" (readable by others). */
export interface Loaded<T> { state: LoadState; data: T | null; base: string; key?: string }

export async function getJson<T>(path: string): Promise<Loaded<T>> {
  try {
    const r = await watchpostRequest("GET", path);
    if (!r.base) return { state: "not-set-up", data: null, base: "" };
    const key = r.key;
    if (r.status === 0) return { state: "offline", data: null, base: r.base, key };
    if (r.status === 404) return { state: "not-ready", data: null, base: r.base, key };
    if (r.status < 200 || r.status >= 300) return { state: "error", data: null, base: r.base, key };
    return { state: "ok", data: JSON.parse(r.body) as T, base: r.base, key };
  } catch {
    return { state: "error", data: null, base: "" };
  }
}

export async function postJson(path: string, body: unknown): Promise<boolean> {
  try {
    const r = await watchpostRequest("POST", path, body);
    return r.status >= 200 && r.status < 300;
  } catch {
    return false;
  }
}

// ---------- contract types (docs/watchpost-plugin-endpoints.md) ----------

export interface TodayItem { id: string; project: string; kind: "task_done" | "task_new" | "failure" | "waiting" | "note"; title: string; at: string; task_id?: string }
export interface TodayData {
  audit: { at: string; summary: string; closed?: number; stuck?: number; created?: number; problems?: number } | null;
  items: TodayItem[];
}
export interface DecisionOption { value: string; label: string }
export interface Decision { id: string; source: string; project: string; task_id?: string; title: string; body?: string; options?: DecisionOption[]; created_at: string }
export interface DecisionsData { decisions: Decision[]; pending: number }
export interface Project { name: string }
export interface Task { id: string; title: string; status: string; priority?: string; updated_at?: string }
export interface TaskStatus { value: string; label: string; open: boolean }

/** The nightly "no request is missed" check (Noam, 12 Dec 2026): TermFleet's own file, served by TermFleet. */
export interface RequestCheck {
  date: string; checked_at?: string; requests: number; tracked: number;
  added?: { title: string }[]; stuck?: { title: string; note?: string }[];
}

/** 404 = no check yet, 204 = empty: both mean "nothing to show". */
export async function getRequestCheck(): Promise<RequestCheck | null> {
  try {
    const r = await watchpostRequest("GET", "/api/request-check");
    if (r.status !== 200 || !r.body) return null;
    const v = JSON.parse(r.body) as RequestCheck;
    return v && typeof v.date === "string" && Number.isFinite(Number(v.requests)) ? v : null;
  } catch { return null; }
}

/** Local calendar day, "YYYY-MM-DD", to hide a check that is not from today. */
export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const q = encodeURIComponent;

export const api = {
  today: (since: string) => getJson<TodayData>(`/api/today?since=${q(since)}`),
  decisions: () => getJson<DecisionsData>("/api/decisions?state=pending"),
  answer: (id: string, value: string, text?: string) => postJson(`/api/decisions/${q(id)}/answer`, text ? { value, text } : { value }),
  projects: () => getJson<{ projects: Project[] }>("/api/projects"),
  tasks: (project: string) => getJson<{ tasks: Task[] }>(`/api/project-tasks?project=${q(project)}`),
  statuses: () => getJson<{ statuses: TaskStatus[] }>("/api/task-statuses"),
  setStatus: (project: string, id: string, status: string) => postJson(`/api/task/${q(id)}/status?project=${q(project)}`, { status, why: "from TermFleet" }),
  comment: (project: string, id: string, text: string) => postJson(`/api/task/${q(id)}/comment?project=${q(project)}`, { text, by: "noam" }),
};

/** Start of the day in local time, the "what's new since" point. */
export function startOfToday(now = new Date()): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export function hhmm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
