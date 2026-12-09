// Watchpost plugin panel: design "B in TermFleet style" approved by Noam on 9 Dec 2026
// (night receipt on Today, ticket + "approved" stamp on Decisions). One primary action per screen.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChatCircle, Check, Factory, GearSix, ListChecks, Receipt, Ticket, X, PaperPlaneTilt, ArrowLeft,
} from "@phosphor-icons/react";
import {
  ALL_SCREENS, api, cleanBase, hhmm, startOfToday, useWatchpostSettings,
  type Decision, type Loaded, type LoadState, type Task, type TaskStatus, type TodayData, type WatchpostScreen,
} from "./watchpostClient";
import "./WatchpostPanel.css";

type View = WatchpostScreen | "settings";

const SCREEN_LABEL: Record<WatchpostScreen, string> = { today: "הבוקר", decisions: "החלטות", tasks: "משימות", factory: "מפעל" };
const SCREEN_ICON = { today: Receipt, decisions: Ticket, tasks: ListChecks, factory: Factory } as const;

const FALLBACK_STATUSES: TaskStatus[] = [
  { value: "planned", label: "מתוכנן", open: true },
  { value: "in_progress", label: "בעבודה", open: true },
  { value: "review", label: "לבדיקה", open: true },
  { value: "done", label: "הושלם", open: false },
];

const STATE_TEXT: Record<Exclude<LoadState, "ok" | "loading">, string> = {
  "not-set-up": "Watchpost עוד לא מחובר. הכתובת נלקחת מ-WATCHPOST_URL במחשב, או מההגדרות כאן.",
  offline: "Watchpost לא עונה כרגע. ננסה שוב בעוד דקה.",
  "not-ready": "המסך הזה מחכה לעדכון בצד של Watchpost.",
  error: "משהו השתבש בקריאה מ-Watchpost.",
};

function Quiet({ state, onSettings }: { state: LoadState; onSettings?: () => void }) {
  if (state === "loading") return <p className="wp-quiet" role="status">טוען…</p>;
  if (state === "ok") return null;
  return (
    <div className="wp-quiet" role="status" data-testid={`wp-state-${state}`}>
      <p>{STATE_TEXT[state]}</p>
      {state === "not-set-up" && onSettings && (
        <button type="button" className="wp-link" onClick={onSettings}>להגדרות</button>
      )}
    </div>
  );
}

function useLoad<T>(fn: () => Promise<Loaded<T>>, deps: unknown[], everyMs = 60_000) {
  const [res, setRes] = useState<Loaded<T>>({ state: "loading", data: null, base: "" });
  const run = useCallback(async () => setRes(await fn()), deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void run();
    const t = window.setInterval(run, everyMs);
    return () => window.clearInterval(t);
  }, [run, everyMs]);
  return [res, run, setRes] as const;
}

// ---------- Today ----------

function TodayScreen({ pending, onDecisions, onSettings }: { pending: number; onDecisions: () => void; onSettings: () => void }) {
  const url = useWatchpostSettings((s) => s.settings.url);
  const [res] = useLoad(() => api.today(startOfToday()), [url]);
  const data: TodayData | null = res.data;
  const audit = data?.audit ?? null;
  const date = new Date();
  return (
    <>
      <div className="wp-scroll">
        <div className="wp-titlerow"><h1>הבוקר</h1><span className="wp-mono">{`${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}`}</span></div>
        <Quiet state={res.state} onSettings={onSettings} />
        {res.state === "ok" && (
          <>
            <section className="wp-receipt" aria-label="קבלת הלילה" data-testid="wp-receipt">
              <header><b>קבלת הלילה</b><small className="wp-mono">{audit ? `AUDIT ${hhmm(audit.at)}` : "NO AUDIT YET"}</small></header>
              {audit ? (
                <>
                  {audit.summary && <p className="wp-receipt-sum">{audit.summary}</p>}
                  {audit.closed != null && <div className="wp-ln"><span>משימות שנסגרו</span><span className="wp-mono">{audit.closed}</span></div>}
                  {audit.stuck != null && <div className="wp-ln"><span>נתקעו</span><span className="wp-mono">{audit.stuck}</span></div>}
                  {audit.created != null && <div className="wp-ln"><span>משימות חדשות</span><span className="wp-mono">{audit.created}</span></div>}
                  {!!audit.problems && <div className="wp-ln wp-red"><span>תקלות</span><span className="wp-mono">{audit.problems}</span></div>}
                </>
              ) : <p className="wp-receipt-sum">האודיט הלילי עוד לא רץ.</p>}
              <div className="wp-tot"><span>מחכה לך</span><span className="wp-mono" data-testid="wp-pending-total">{pending}</span></div>
            </section>
            <ul className="wp-feed">
              {(data?.items ?? []).slice(0, 20).map((it) => (
                <li key={it.id} className="wp-fr">
                  <span className={`wp-tag wp-tag-${it.kind}`}>{TAG[it.kind]}</span>
                  <span className="wp-fr-t">{it.title}<small>{it.project}</small></span>
                  <span className="wp-mono wp-time">{hhmm(it.at)}</span>
                </li>
              ))}
              {data && data.items.length === 0 && <li className="wp-quiet">שקט מאז הבוקר.</li>}
            </ul>
          </>
        )}
      </div>
      {pending > 0 && (
        <button type="button" className="wp-primary" onClick={onDecisions} data-testid="wp-go-decisions">
          <span>לתלוש ההחלטות</span><span className="wp-mono">{pending} <ArrowLeft size={16} weight="bold" aria-hidden="true" /></span>
        </button>
      )}
    </>
  );
}

const TAG: Record<string, string> = { task_done: "נגמר", task_new: "חדש", failure: "תקלה", waiting: "מחכה", note: "הערה" };

// ---------- Decisions ----------

function DecisionsScreen({ res, reload, onSettings }: { res: Loaded<{ decisions: Decision[]; pending: number }>; reload: () => void; onSettings: () => void }) {
  const list = res.data?.decisions ?? [];
  const [index, setIndex] = useState(0);
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [stamped, setStamped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const d = list[Math.min(index, Math.max(0, list.length - 1))];

  useEffect(() => { if (index >= list.length && list.length) setIndex(list.length - 1); }, [list.length, index]);

  const approveValue = d?.options?.find((o) => o.value === "approve")?.value ?? d?.options?.[0]?.value ?? "approve";
  const rejectValue = d?.options?.find((o) => o.value === "reject")?.value ?? (d?.options?.length ? null : "reject");

  const send = async (value: string, withText?: string) => {
    if (!d || busy) return;
    setBusy(true); setFailed(false);
    const ok = await api.answer(d.id, value, withText);
    setBusy(false);
    if (!ok) { setFailed(true); return; }
    if (value === approveValue) {
      setStamped(true);
      await new Promise((r) => window.setTimeout(r, 450));
      setStamped(false);
    }
    setReplying(false); setText("");
    reload();
  };

  return (
    <div className="wp-scroll wp-decisions">
      <div className="wp-titlerow"><h1>החלטות</h1>{list.length > 0 && <span data-testid="wp-count">{`${Math.min(index, list.length - 1) + 1} מתוך ${list.length}`}</span>}</div>
      <Quiet state={res.state} onSettings={onSettings} />
      {res.state === "ok" && list.length === 0 && <p className="wp-quiet" data-testid="wp-no-decisions">אין החלטות שמחכות לך.</p>}
      {d && (
        <div className="wp-ticket-wrap">
          <div className="wp-ticket-stack">
          {list.length > 1 && <><div className="wp-under2" /><div className="wp-under" /></>}
          <article className={`wp-ticket${stamped ? " is-stamped" : ""}`} data-testid="wp-ticket" aria-label={d.title}>
            <div className="wp-tk">
              <div className="wp-no"><span className="wp-mono">{[d.project, d.task_id].filter(Boolean).join(" · ")}</span><span>{SOURCE[d.source] ?? d.source}</span></div>
              <h2>{d.title}</h2>
              {d.body && <p>{d.body}</p>}
            </div>
            <div className="wp-perf" aria-hidden="true" />
            {replying ? (
              <form className="wp-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send("comment", text.trim()); }}>
                <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="תגובה…" aria-label="תגובה להחלטה" rows={2} />
                <div className="wp-reply-row">
                  <button type="button" className="wp-round" aria-label="ביטול" onClick={() => setReplying(false)}><X size={20} /></button>
                  <button type="submit" className="wp-round wp-send" aria-label="שליחה" disabled={!text.trim() || busy}><PaperPlaneTilt size={20} /></button>
                </div>
              </form>
            ) : (
              <div className="wp-stub">
                <button type="button" className="wp-round" aria-label="תגובה" title="תגובה" onClick={() => setReplying(true)}><ChatCircle size={22} /></button>
                <button type="button" className="wp-stamp" aria-label="אישור" title="אישור" disabled={busy} onClick={() => void send(approveValue)} data-testid="wp-approve">
                  <Check size={30} weight="bold" aria-hidden="true" /><b>מאושר</b>
                </button>
                {rejectValue
                  ? <button type="button" className="wp-round" aria-label="דחייה" title="דחייה" disabled={busy} onClick={() => void send(rejectValue)} data-testid="wp-reject"><X size={22} /></button>
                  : <span className="wp-round wp-ghost" aria-hidden="true" />}
              </div>
            )}
            {d.options && d.options.length > 2 && !replying && (
              <div className="wp-options">
                {d.options.slice(2).map((o) => <button key={o.value} type="button" className="wp-chip" onClick={() => void send(o.value)}>{o.label}</button>)}
              </div>
            )}
          </article>
          </div>
          {failed && <p className="wp-quiet wp-red" role="alert">התשובה לא נשמרה. אפשר לנסות שוב.</p>}
          {list.length > 1 && (
            <div className="wp-pager">
              <button type="button" className="wp-link" onClick={() => setIndex((i) => (i + 1) % list.length)}>הבאה</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const SOURCE: Record<string, string> = { factory_question: "מפעל", approval: "אישור", inbox: "תיבה" };

// ---------- Tasks ----------

function TasksScreen({ onSettings }: { onSettings: () => void }) {
  const url = useWatchpostSettings((s) => s.settings.url);
  const [projects] = useLoad(() => api.projects(), [url], 300_000);
  const [statuses] = useLoad(() => api.statuses(), [url], 600_000);
  const names = useMemo(() => (projects.data?.projects ?? []).map((p) => p.name), [projects.data]);
  const [project, setProject] = useState<string>("");
  useEffect(() => { if (!project && names.length) setProject(names.includes("TermFleet") ? "TermFleet" : names[0]); }, [names, project]);
  const [tasks, reloadTasks] = useLoad(() => (project ? api.tasks(project) : Promise.resolve({ state: "loading" as const, data: null, base: "" })), [project, url]);
  const [open, setOpen] = useState<Task | null>(null);
  const [comment, setComment] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const statusList = (statuses.data?.statuses?.length ? statuses.data.statuses : FALLBACK_STATUSES);
  const label = (v: string) => statusList.find((s) => s.value === v)?.label ?? v;

  const setStatus = async (value: string) => {
    if (!open) return;
    const ok = await api.setStatus(project, open.id, value);
    setNote(ok ? "הסטטוס עודכן" : "הסטטוס לא נשמר");
    if (ok) { setOpen({ ...open, status: value }); reloadTasks(); }
  };
  const sendComment = async () => {
    if (!open || !comment.trim()) return;
    const ok = await api.comment(project, open.id, comment.trim());
    setNote(ok ? "התגובה נשמרה" : "התגובה לא נשמרה");
    if (ok) setComment("");
  };

  return (
    <div className="wp-scroll">
      <div className="wp-titlerow"><h1>משימות</h1></div>
      <Quiet state={projects.state} onSettings={onSettings} />
      {names.length > 0 && (
        <div className="wp-choice wp-choice-scroll" role="radiogroup" aria-label="פרויקט">
          {names.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={n === project} onClick={() => setProject(n)}>{n}</button>
          ))}
        </div>
      )}
      {project && <Quiet state={tasks.state} />}
      <ul className="wp-tasks">
        {(tasks.data?.tasks ?? []).map((t) => (
          <li key={t.id}>
            <button type="button" className="wp-task" onClick={() => { setOpen(t); setNote(null); }} data-testid={`wp-task-${t.id}`}>
              <span className={`wp-dot wp-st-${t.status}`} aria-hidden="true" />
              <span className="wp-fr-t">{t.title}<small><span className="wp-mono">{t.id}</span> · {label(t.status)}</small></span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <div className="wp-sheet-dim" onClick={() => setOpen(null)}>
          <div className="wp-sheet" role="dialog" aria-label={open.title} onClick={(e) => e.stopPropagation()} data-testid="wp-task-sheet">
            <div className="wp-grab" />
            <h3>{open.title}</h3>
            <div className="wp-sub"><span className="wp-mono">{open.id}</span> · {project}</div>
            <div className="wp-choice" role="radiogroup" aria-label="סטטוס">
              {statusList.map((s) => (
                <button key={s.value} type="button" role="radio" aria-checked={open.status === s.value} onClick={() => void setStatus(s.value)}>{s.label}</button>
              ))}
            </div>
            <form className="wp-field" onSubmit={(e) => { e.preventDefault(); void sendComment(); }}>
              <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="תגובה למשימה…" aria-label="תגובה למשימה" />
              <button type="submit" className="wp-send-ic" aria-label="שליחה" disabled={!comment.trim()}><PaperPlaneTilt size={20} /></button>
            </form>
            {note && <p className="wp-quiet" role="status">{note}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Settings ----------

function SettingsScreen({ base, source, keyState, screens, serverAddress, onBack }: { base: string; source: string; keyState?: string; screens: readonly WatchpostScreen[]; serverAddress: boolean; onBack: () => void }) {
  const { settings, update } = useWatchpostSettings();
  const [draft, setDraft] = useState(settings.url);
  const valid = draft.trim() === "" || cleanBase(draft) !== null;
  const where = settings.url ? "מההגדרה כאן" : source === "env" || source === "agent.env" ? "מ-WATCHPOST_URL במחשב" : "";
  return (
    <div className="wp-scroll">
      <div className="wp-titlerow"><h1>הגדרות</h1></div>
      {!serverAddress && <>
        <label className="wp-lbl" htmlFor="wp-url">כתובת Watchpost</label>
        <div className="wp-field">
          <input id="wp-url" dir="ltr" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="WATCHPOST_URL" aria-invalid={!valid} data-testid="wp-url" />
        </div>
      </>}
      <p className="wp-hint">{serverAddress ? (base ? "מחובר דרך המחשב שלך" : "Watchpost לא מחובר במחשב שלך") : base ? `מחובר ל-${base} ${where}` : "ריק = הכתובת מ-WATCHPOST_URL במחשב"}</p>
      {keyState && (
        <p className={`wp-hint${keyState === "ok" ? "" : " wp-red"}`} data-testid="wp-key-state">
          {keyState === "ok" ? "מפתח כתיבה: נמצא" : keyState === "unsafe" ? "מפתח הכתיבה פתוח לאחרים במחשב ולכן לא בשימוש (צריך chmod 600)" : "אין מפתח כתיבה, אז אפשר רק לצפות"}
        </p>
      )}
      <div className="wp-lbl">מה להציג</div>
      <div className="wp-toggles">
        {screens.map((s) => {
          const Icon = SCREEN_ICON[s];
          const on = settings.show[s];
          return (
            <label key={s} className="wp-toggle">
              <Icon size={18} aria-hidden="true" />
              <span>{s === "today" ? "מה חדש היום + אודיט לילה" : s === "decisions" ? "החלטות שמחכות לי" : s === "tasks" ? "משימות לפי פרויקט" : "מסך המפעל"}</span>
              <input className="wp-sw-input" type="checkbox" role="switch" checked={on} onChange={() => update({ show: { ...settings.show, [s]: !on } })} data-testid={`wp-show-${s}`} />
              <i className="wp-sw" aria-hidden="true" />
            </label>
          );
        })}
      </div>
      <button type="button" className="wp-primary wp-primary-inline" disabled={!valid} onClick={() => { update({ url: cleanBase(draft) ?? "" }); onBack(); }} data-testid="wp-save">שמירה</button>
    </div>
  );
}

// ---------- Shell ----------

export function WatchpostPanel({ onClose, onFactory, serverAddress = false, decisionsRes, reloadDecisions }: {
  onClose: () => void;
  /** Opens the app's Factory view; without it the panel has no Factory screen (the phone page). */
  onFactory?: () => void;
  /** The server decides where Watchpost is, so Settings has no address field (the phone page). */
  serverAddress?: boolean;
  decisionsRes: Loaded<{ decisions: Decision[]; pending: number }>;
  reloadDecisions: () => void;
}) {
  const show = useWatchpostSettings((s) => s.settings.show);
  const available = onFactory ? ALL_SCREENS : ALL_SCREENS.filter((s) => s !== "factory");
  const screens = available.filter((s) => show[s]);
  const [view, setView] = useState<View>(screens[0] ?? "settings");
  const pending = decisionsRes.data?.pending ?? decisionsRes.data?.decisions.length ?? 0;
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    root.current?.focus();
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const go = (s: WatchpostScreen) => {
    if (s === "factory") { onFactory?.(); onClose(); return; }
    setView(s);
  };
  const toSettings = () => setView("settings");

  return (
    <div className="wp-backdrop" onClick={onClose}>
      <div ref={root} tabIndex={-1} className="wp-panel" dir="rtl" role="dialog" aria-label="Watchpost" data-testid="wp-panel" onClick={(e) => e.stopPropagation()}>
        <div className="wp-bar">
          <span className="wp-name">Watchpost</span>
          <button type="button" className="wp-ic" aria-label="הגדרות" title="הגדרות" onClick={toSettings} data-testid="wp-open-settings"><GearSix size={18} /></button>
          <button type="button" className="wp-ic" aria-label="סגירה" title="סגירה" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="wp-body">
          {view === "today" && <TodayScreen pending={pending} onDecisions={() => go(show.decisions ? "decisions" : "today")} onSettings={toSettings} />}
          {view === "decisions" && <DecisionsScreen res={decisionsRes} reload={reloadDecisions} onSettings={toSettings} />}
          {view === "tasks" && <TasksScreen onSettings={toSettings} />}
          {view === "settings" && <SettingsScreen base={decisionsRes.base} source={decisionsRes.base ? "env" : ""} keyState={decisionsRes.key} screens={available} serverAddress={serverAddress} onBack={() => setView(screens[0] ?? "settings")} />}
        </div>
        {screens.length > 0 && (
          <nav className="wp-tabs" aria-label="מסכי Watchpost">
            {screens.map((s) => {
              const Icon = SCREEN_ICON[s];
              return (
                <button key={s} type="button" className={`wp-tab${view === s ? " is-on" : ""}`} aria-label={SCREEN_LABEL[s]} title={SCREEN_LABEL[s]} aria-current={view === s ? "page" : undefined} onClick={() => go(s)} data-testid={`wp-tab-${s}`}>
                  {s === "decisions" && pending > 0 && <span className="wp-bdg">{pending}</span>}
                  <Icon size={21} aria-hidden="true" />
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
