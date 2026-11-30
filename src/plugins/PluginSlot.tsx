import { lazy, Suspense, useMemo } from "react";
import { getEnabledSlotLoaders } from "./registry";
import { usePluginStore } from "./pluginStore";
import type { BuiltInPluginId, PluginSlotName } from "./types";

const lazyCache = new Map<string, React.LazyExoticComponent<React.ComponentType>>();

function getLazyComponent(
  id: BuiltInPluginId,
  slot: PluginSlotName,
  loader: () => Promise<{ default: React.ComponentType }>,
) {
  const key = `${id}:${slot}`;
  let cached = lazyCache.get(key);
  if (!cached) {
    cached = lazy(loader);
    lazyCache.set(key, cached);
  }
  return cached;
}

export function PluginSlot({ slot }: { slot: PluginSlotName }) {
  const enabledMap = usePluginStore((state) => state.settings.enabled);
  const entries = useMemo(
    () => getEnabledSlotLoaders(slot, enabledMap),
    [slot, enabledMap],
  );
  if (entries.length === 0) return null;

  return (
    <>
      {entries.map(({ id, loader }) => {
        const Comp = getLazyComponent(id, slot, loader);
        return (
          <Suspense key={`${id}:${slot}`} fallback={null}>
            <Comp />
          </Suspense>
        );
      })}
    </>
  );
}
