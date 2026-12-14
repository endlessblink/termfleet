import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Receipt } from "@phosphor-icons/react";
import { useWorkspaceStore } from "../../stores/workspace";
import { api, useWatchpostSettings, type Decision, type Loaded } from "./watchpostClient";

const WatchpostPanel = lazy(() => import("./WatchpostPanel").then((m) => ({ default: m.WatchpostPanel })));

/** Header button for the optional Watchpost plugin: a receipt icon with the count of decisions waiting. */
export default function WatchpostHeaderSlot() {
  const [open, setOpen] = useState(false);
  const setWorkspaceMode = useWorkspaceStore((s) => s.setWorkspaceMode);
  const url = useWatchpostSettings((s) => s.settings.url);
  const showDecisions = useWatchpostSettings((s) => s.settings.show.decisions);
  const [res, setRes] = useState<Loaded<{ decisions: Decision[]; pending: number }>>({ state: "loading", data: null, base: "" });
  const reload = useCallback(async () => setRes(await api.decisions()), [url]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void reload();
    const t = window.setInterval(reload, open ? 30_000 : 60_000);
    return () => window.clearInterval(t);
  }, [reload, open]);

  const pending = showDecisions ? (res.data?.pending ?? res.data?.decisions.length ?? 0) : 0;

  return (
    <>
      <button
        type="button"
        className="workbench-icon-button"
        title={pending ? `Watchpost · ${pending} החלטות מחכות` : "Watchpost"}
        aria-label={pending ? `Watchpost, ${pending} החלטות מחכות` : "Watchpost"}
        onClick={() => setOpen(true)}
        data-testid="wp-header-button"
        style={{ position: "relative" }}
      >
        <Receipt size={16} aria-hidden="true" />
        {pending > 0 && (
          <span data-testid="wp-header-badge" style={{
            position: "absolute", top: 1, insetInlineEnd: 1, minWidth: 14, height: 14, padding: "0 3px", borderRadius: 7,
            background: "var(--accent-fill)", color: "#140c08", fontSize: 11, lineHeight: "14px", fontWeight: 500, textAlign: "center",
          }}>{pending}</span>
        )}
      </button>
      {open && (
        <Suspense fallback={null}>
          <WatchpostPanel onClose={() => setOpen(false)} onFactory={() => setWorkspaceMode("factory")} decisionsRes={res} reloadDecisions={() => void reload()} />
        </Suspense>
      )}
    </>
  );
}
