// Watchpost on the phone (Noam, 10 Dec 2026): the same approved panel as the desktop plugin, as a page of the phone app.
// Built into termcontrol/app/watchpost by `npm run build:phone-watchpost`; the bridge ships that folder as it is.
import { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { api, setWatchpostTransport, type Decision, type Loaded, type WatchpostReply } from "../plugins/watchpost/watchpostClient";
import { WatchpostPanel } from "../plugins/watchpost/WatchpostPanel";
import "@fontsource/rubik/latin-400.css";
import "@fontsource/rubik/latin-500.css";
import "@fontsource/rubik/hebrew-400.css";
import "@fontsource/rubik/hebrew-500.css";
import "../styles/theme.css";
import "./page.css";

let leaving = false;
// Every call goes to the phone app's own server, which holds the write key and calls Watchpost.
setWatchpostTransport(async (method, path, body): Promise<WatchpostReply> => {
  const res = await fetch("/api/watchpost/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, path, body }),
  });
  if (res.status === 401) {
    // Signed out: go to sign-in once, and leave the screen as it is meanwhile.
    if (!leaving) { leaving = true; window.location.assign("/login"); }
    return new Promise(() => {});
  }
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
});

const back = () => window.location.assign("/");

function Page() {
  const [res, setRes] = useState<Loaded<{ decisions: Decision[]; pending: number }>>({ state: "loading", data: null, base: "" });
  const reload = useCallback(async () => setRes(await api.decisions()), []);
  useEffect(() => {
    void reload();
    const t = window.setInterval(reload, 30_000);
    return () => window.clearInterval(t);
  }, [reload]);
  return <WatchpostPanel onClose={back} decisionsRes={res} reloadDecisions={() => void reload()} serverAddress logoSrc="/app/boat.svg" />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Page />);

// The phone app's own tab bar (Noam, 11 Dec 2026: Watchpost is a tab beside bots and terminals). Not part of this build.
const tabs = "/app/phone-tabs.mjs";
void import(/* @vite-ignore */ tabs).then((m) => { m.mountPhoneTabs(document.body, "watchpost"); document.body.classList.add("has-tabs"); }, () => { /* the panel's own close button stays */ });
