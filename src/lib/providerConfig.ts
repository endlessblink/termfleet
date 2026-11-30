import { invoke } from "@tauri-apps/api/core";

export interface ProviderCommandEntry {
  command?: string;
}

export type ProvidersConfig = Record<string, ProviderCommandEntry>;

export const DEFAULT_PROVIDER_COMMANDS: Record<string, string> = {
  codex: "codex",
  claude: "claude",
  opencode: "opencode",
  agy: "agy",
};

const STORAGE_KEY = "termfleet.providers.config.v1";

let cachedConfig: ProvidersConfig = {};

function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function parseProvidersConfig(raw: string | null | undefined): ProvidersConfig {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: ProvidersConfig = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const cmd = typeof (val as ProviderCommandEntry).command === "string"
          ? (val as ProviderCommandEntry).command!.trim()
          : "";
        if (cmd) out[key] = { command: cmd };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getProviderCommand(provider: string, config: ProvidersConfig = cachedConfig): string {
  const custom = config?.[provider]?.command?.trim();
  if (custom) return custom;
  return DEFAULT_PROVIDER_COMMANDS[provider] ?? provider;
}

export function setCachedProvidersConfig(config: ProvidersConfig): void {
  cachedConfig = { ...config };
}

export async function loadProvidersConfig(): Promise<ProvidersConfig> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string>("provider_config_read");
      const parsed = parseProvidersConfig(raw);
      cachedConfig = parsed;
      return parsed;
    } catch {
      return cachedConfig;
    }
  }
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = parseProvidersConfig(raw);
    cachedConfig = parsed;
    return parsed;
  } catch {
    return cachedConfig;
  }
}

export async function saveProvidersConfig(config: ProvidersConfig): Promise<ProvidersConfig> {
  const clean: ProvidersConfig = {};
  for (const [key, val] of Object.entries(config || {})) {
    const cmd = val?.command?.trim();
    if (cmd) clean[key] = { command: cmd };
  }
  cachedConfig = clean;
  const serialized = `${JSON.stringify(clean, null, 2)}\n`;
  if (isTauriRuntime()) {
    await invoke("provider_config_write", { json: serialized });
    return clean;
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore storage quota / private mode errors in browser preview.
  }
  return clean;
}
