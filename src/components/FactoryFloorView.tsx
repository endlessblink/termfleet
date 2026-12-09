import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./FactoryFloorView.css";

import { chooseFloor, PC_ONLY, type FloorShown, type FloorSource } from "../lib/factoryFloorSource";

export function FactoryFloorView() {
  const [shown, setShown] = useState<FloorShown | null>(null);

  useEffect(() => {
    let alive = true;
    const pick = async () => {
      let source = PC_ONLY;
      try {
        source = await invoke<FloorSource>("factory_floor_source");
      } catch { /* browser preview or an older backend: the PC floor */ }
      const next = chooseFloor(source);
      if (alive) setShown((before) => (before?.src === next.src && before?.note === next.note ? before : next));
    };
    void pick();
    const timer = window.setInterval(pick, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  return (
    <section className="factory-floor-view" aria-labelledby="factory-floor-title" dir="rtl">
      <header className="factory-floor-header">
        <h1 id="factory-floor-title">מפעל</h1>
        <span>תצוגה מ־Watchpost</span>
        {shown?.note && <span className="factory-floor-note" role="status">{shown.note}</span>}
      </header>
      {shown ? (
        <iframe
          title="רצפת המפעל ב־Watchpost"
          src={shown.src}
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
        />
      ) : (
        <p className="factory-floor-loading" role="status">מתחברת לרצפת המפעל</p>
      )}
    </section>
  );
}
