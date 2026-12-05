import "./FactoryFloorView.css";

const factoryFloor = "http://127.0.0.1:6010/local/views/factory/floor-v1.html";

export function FactoryFloorView() {
  return (
    <section className="factory-floor-view" aria-labelledby="factory-floor-title" dir="rtl">
      <header className="factory-floor-header">
        <h1 id="factory-floor-title">מפעל</h1>
        <span>תצוגה מ־Watchpost</span>
      </header>
      <iframe
        title="רצפת המפעל ב־Watchpost"
        src={factoryFloor}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
      />
    </section>
  );
}
