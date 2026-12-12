// Watchpost panel, redesigned 12 Dec 2026. Noam had called the old screens "really bad and unusable"; he approved the
// mockups in /mnt/project-files/watchpost-phone/. The same panel serves the desktop plugin and the phone tab.
// App-wide rules: the small ship as the logo, Hebrew RTL, one line per row, a thin underline for selection,
// outlined actions only (nothing filled), and no English labels.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CaretDown, CaretLeft, CaretRight, ChatCircle, Check, CheckCircle, CloudSlash, GearSix, MagnifyingGlass, PaperPlaneTilt, X,
} from "@phosphor-icons/react";
import {
  ALL_SCREENS, api, cleanBase, getRequestCheck, hhmm, localDay, startOfToday, useWatchpostSettings, type RequestCheck,
  type Decision, type Loaded, type LoadState, type Project, type Task, type TaskStatus, type TodayData, type WatchpostScreen,
} from "./watchpostClient";
import { plainTitle, projectHasTasks, readRecent, rememberRecent, statusTone, timeAgo } from "./watchpostText";
import "./WatchpostPanel.css";



const FALLBACK_STATUSES: TaskStatus[] = [
  { value: "planned", label: "מתוכנן", open: true },
  { value: "in_progress", label: "בעבודה", open: true },
  { value: "review", label: "לבדיקה", open: true },
  { value: "done", label: "הושלם", open: false },
];

const QUIET: Record<Exclude<LoadState, "ok" | "loading">, { title: string; text: string }> = {
  "not-set-up": { title: "Watchpost עוד לא מחובר", text: "אפשר לחבר אותו בהגדרות." },
  offline: { title: "אין חיבור ל-Watchpost", text: "המחשב כבוי או מחוץ לרשת. ננסה שוב לבד." },
  "not-ready": { title: "המסך הזה עוד לא מוכן", text: "הוא מחכה לעדכון בצד של Watchpost." },
  error: { title: "משהו השתבש", text: "ננסה שוב בעוד דקה." },
};

/** One calm sentence instead of a screen: loading, empty, offline. */
function Quiet({ state, onSettings }: { state: LoadState; onSettings?: () => void }) {
  if (state === "ok") return null;
  if (state === "loading") return <p className="wp-loading" role="status" aria-label="טוען" />;
  const q = QUIET[state];
  return (
    <div className="wp-empty" role="status" data-testid={`wp-state-${state}`}>
      <CloudSlash size={40} aria-hidden="true" />
      <b>{q.title}</b>
      <p>{q.text}</p>
      {state === "not-set-up" && onSettings && <button type="button" className="wp-btn" onClick={onSettings}>להגדרות</button>}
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
  return [res, run] as const;
}

function Row({ title, sub, time, tone, onClick, testId }: { title: string; sub: string; time?: string; tone?: string; onClick?: () => void; testId?: string }) {
  const body = (
    <>
      <span className="wp-row-m">
        <b dir="auto">{title}</b>
        <i>{tone && <span className={`wp-dot wp-dot-${tone}`} aria-hidden="true" />}<bdi>{sub}</bdi></i>
      </span>
      {time && <span className="wp-row-t">{time}</span>}
    </>
  );
  return onClick
    ? <button type="button" className="wp-row" onClick={onClick} data-testid={testId}>{body}</button>
    : <div className="wp-row" data-testid={testId}>{body}</div>;
}

// ---------- Decision card (Today + Decisions) ----------

function DecisionCard({ d, reload }: { d: Decision; reload: () => void }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const opts = d.options ?? [];
  const approve = opts.find((o) => o.value === "approve")?.value ?? opts[0]?.value ?? "approve";
  const reject = opts.find((o) => o.value === "reject")?.value ?? (opts.length ? null : "reject");
  const picks = opts.filter((o) => o.value !== approve && o.value !== reject && o.value !== "later");

  const send = async (value: string, withText?: string) => {
    if (busy) return;
    setBusy(true); setFailed(false);
    const ok = await api.answer(d.id, value, withText);
    setBusy(false);
    if (!ok) { setFailed(true); return; }
    setReplying(false); setText("");
    reload();
  };

  return (
    <article className="wp-card" data-testid="wp-ticket" aria-label={plainTitle(d.title)}>
      {d.project && <div className="wp-card-pr"><bdi>{d.project}</bdi></div>}
      <h3>{plainTitle(d.title)}</h3>
      {d.body && <p>{d.body}</p>}
      {picks.length > 0 && (
        <div className="wp-picks">
          {picks.map((o) => <button key={o.value} type="button" className="wp-opt" disabled={busy} onClick={() => void send(o.value)}>{o.label}</button>)}
        </div>
      )}
      {replying ? (
        <form className="wp-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send("comment", text.trim()); }}>
          <textarea autoFocus dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder="לכתוב תגובה" aria-label="תגובה להחלטה" rows={2} />
          <div className="wp-btns">
            <button type="submit" className="wp-btn wp-btn-main" disabled={!text.trim() || busy} data-testid="wp-send-reply"><PaperPlaneTilt size={18} aria-hidden="true" />לשלוח</button>
            {reject && <button type="button" className="wp-btn" disabled={busy} onClick={() => void send(reject)} data-testid="wp-reject">לדחות</button>}
            <button type="button" className="wp-icon wp-push" aria-label="ביטול" onClick={() => setReplying(false)}><X size={20} /></button>
          </div>
        </form>
      ) : (
        <div className="wp-btns">
          <button type="button" className="wp-btn wp-btn-main" disabled={busy} onClick={() => void send(approve)} data-testid="wp-approve">לאשר</button>
          <button type="button" className="wp-btn" disabled={busy} onClick={() => void send("later")} data-testid="wp-later">לא עכשיו</button>
          <button type="button" className="wp-icon wp-push" aria-label="תגובה" title="תגובה" onClick={() => setReplying(true)} data-testid="wp-reply"><ChatCircle size={22} /></button>
        </div>
      )}
      {failed && <p className="wp-err" role="alert">התשובה לא נשמרה. אפשר לנסות שוב.</p>}
    </article>
  );
}

// ---------- Today ----------

function TodayScreen({ onSettings }: { onSettings: () => void }) {
  const url = useWatchpostSettings((s) => s.settings.url);
  const [res] = useLoad(() => api.today(startOfToday()), [url]);
  const data: TodayData | null = res.data;
  const audit = data?.audit ?? null;
  const items = data?.items ?? [];
  return (
    <div className="wp-scroll" data-testid="wp-today">
      <Quiet state={res.state} onSettings={onSettings} />
      {res.state === "ok" && (
        <>
          {audit?.summary && (
            <section data-testid="wp-receipt">
              <h2 className="wp-sec">הלילה<span>{hhmm(audit.at)}</span></h2>
              <p className="wp-note">{audit.summary}</p>
            </section>
          )}
          <section>
            <h2 className="wp-sec">חדש היום</h2>
            {items.length === 0
              ? <p className="wp-note wp-soft">שקט מאז הבוקר.</p>
              : items.slice(0, 30).map((it) => (
                <Row key={it.id} title={plainTitle(it.title)} sub={it.project} time={hhmm(it.at)}
                  tone={it.kind === "failure" ? "bad" : it.kind === "task_new" ? "new" : it.kind === "waiting" ? "wait" : undefined} />
              ))}
          </section>
        </>
      )}
    </div>
  );
}

// ---------- Requests check: did every request of Noam's become a task? (12 Dec 2026, mockup request-check/) ----------

function RequestCheckSection() {
  const [check, setCheck] = useState<RequestCheck | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void getRequestCheck().then((c) => { if (live) setCheck(c); });
    load();
    const t = window.setInterval(load, 10 * 60_000);
    return () => { live = false; window.clearInterval(t); };
  }, []);
  if (!check || check.date !== localDay()) return null;
  const added = check.added ?? [];
  const stuck = check.stuck ?? [];
  const n = Number(check.requests) || 0;
  const fine = added.length === 0 && stuck.length === 0;
  return (
    <section data-testid="wp-request-check">
      <h2 className="wp-sec">הבקשות שלך היום<span>{check.checked_at ? hhmm(check.checked_at) : ""}</span></h2>
      {fine ? (
        <p className="wp-note wp-rc-ok"><CheckCircle size={22} aria-hidden="true" />{`${n} בקשות, כולן במעקב. שום דבר לא תקוע.`}</p>
      ) : (
        <p className="wp-note">
          {added.length > 0
            ? <>{`${n} בקשות. `}<b className="wp-accent">{added.length === 1 ? "אחת לא נרשמה" : `${added.length} לא נרשמו`}</b>{added.length === 1 ? ", הוספתי אותה עכשיו:" : ", הוספתי אותן עכשיו:"}</>
            : `${n} בקשות, כולן במעקב.`}
        </p>
      )}
      {added.map((a, i) => <Row key={`a${i}`} title={plainTitle(a.title)} sub="נוספה עכשיו" tone="new" />)}
      {stuck.length > 0 && <h2 className="wp-sec">לא זזו יותר מיום</h2>}
      {stuck.map((s, i) => <Row key={`s${i}`} title={plainTitle(s.title)} sub={s.note || "בלי התקדמות מאתמול"} tone="wait" />)}
    </section>
  );
}

// ---------- Home: only what needs Noam now (option A, 12 Dec 2026: "still super cluttered") ----------

function HomeScreen({ res, reload, onSettings, links }: {
  res: Loaded<{ decisions: Decision[]; pending: number }>; reload: () => void; onSettings: () => void;
  links: { id: string; label: string; hint?: string; go: () => void }[];
}) {
  const list = res.data?.decisions ?? [];
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 3);
  return (
    <div className="wp-scroll" data-testid="wp-home">
      {res.state !== "ok" ? <Quiet state={res.state} onSettings={onSettings} /> : (
        <>
          <h2 className="wp-big" data-testid="wp-status">
            {list.length === 0 ? "אין החלטות שמחכות לך" : list.length === 1 ? "החלטה אחת מחכה לך" : `${list.length} החלטות מחכות לך`}
          </h2>
          <RequestCheckSection />
          {shown.length > 0 && <div className="wp-cards wp-gap">{shown.map((d) => <DecisionCard key={d.id} d={d} reload={reload} />)}</div>}
          {list.length > shown.length && (
            <button type="button" className="wp-more" onClick={() => setAll(true)} data-testid="wp-go-decisions">
              {list.length - shown.length === 1 ? "ועוד החלטה אחת" : `ועוד ${list.length - shown.length} החלטות`}
            </button>
          )}
        </>
      )}
      {links.length > 0 && (
        <nav className="wp-links" aria-label="עוד ב-Watchpost">
          {links.map((l) => (
            <button key={l.id} type="button" className="wp-link-row" onClick={l.go} data-testid={`wp-tab-${l.id}`}>
              <span>{l.label}</span>
              <span className="wp-link-hint">{l.hint}<CaretLeft size={18} aria-hidden="true" /></span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

// ---------- Tasks ----------

function Sheet({ label, onClose, children, testId, tall }: { label: string; onClose: () => void; children: React.ReactNode; testId?: string; tall?: boolean }) {
  return (
    <div className="wp-dim" onClick={onClose}>
      <div className={`wp-sheet${tall ? " is-tall" : ""}`} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <div className="wp-grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

function ProjectPicker({ projects, current, onPick, onClose }: { projects: Project[]; current: string; onPick: (n: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const names = projects.map((p) => p.name);
  const recent = readRecent().filter((n) => names.includes(n)).slice(0, 3);
  const hit = (n: string) => n.toLowerCase().includes(q.trim().toLowerCase());
  const row = (n: string) => (
    <button key={n} type="button" className={`wp-opt-row${n === current ? " is-on" : ""}`} role="option" aria-selected={n === current} onClick={() => onPick(n)}>
      <bdi>{n}</bdi>{n === current && <Check size={20} aria-hidden="true" />}
    </button>
  );
  return (
    <Sheet label="בחירת פרויקט" onClose={onClose} testId="wp-project-sheet" tall>
      <label className="wp-field">
        <MagnifyingGlass size={20} aria-hidden="true" />
        <input dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder="לחפש פרויקט" aria-label="לחפש פרויקט" data-testid="wp-project-search" />
      </label>
      <div className="wp-sheet-scroll" role="listbox" aria-label="פרויקטים">
        {!q && recent.length > 0 && <><div className="wp-lbl">אחרונים</div>{recent.map(row)}</>}
        {!q && recent.length > 0 && <div className="wp-lbl">כולם</div>}
        {names.filter((n) => hit(n) && (q || !recent.includes(n))).map(row)}
        {q && !names.some(hit) && <p className="wp-note wp-soft">אין פרויקט בשם הזה.</p>}
      </div>
    </Sheet>
  );
}

function TaskSheet({ task, project, statuses, onStatus, onClose }: {
  task: Task; project: string; statuses: TaskStatus[]; onStatus: (v: string) => Promise<boolean>; onClose: () => void;
}) {
  const [status, setStatus] = useState(task.status);
  const [comment, setComment] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = status !== task.status;
  const save = async () => {
    if (busy || (!changed && !comment.trim())) return;
    setBusy(true); setNote(null);
    let ok = true;
    if (changed) ok = await onStatus(status);
    if (ok && comment.trim()) ok = await api.comment(project, task.id, comment.trim());
    setBusy(false);
    if (ok) onClose(); else setNote("לא נשמר. אפשר לנסות שוב.");
  };
  const when = timeAgo(task.updated_at);
  return (
    <Sheet label={plainTitle(task.title)} onClose={onClose} testId="wp-task-sheet">
      <h3 className="wp-sheet-title">{plainTitle(task.title)}</h3>
      <p className="wp-sheet-sub"><bdi>{project}</bdi>{when && ` · עודכן ${when}`}</p>
      <div className="wp-lbl">מצב</div>
      <div role="radiogroup" aria-label="מצב">
        {statuses.map((s) => (
          <button key={s.value} type="button" role="radio" aria-checked={status === s.value} className={`wp-opt-row${status === s.value ? " is-on" : ""}`} onClick={() => setStatus(s.value)}>
            {s.label}{status === s.value && <Check size={20} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="wp-lbl">תגובה</div>
      <label className="wp-field">
        <input dir="auto" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="לכתוב תגובה" aria-label="תגובה למשימה" data-testid="wp-task-comment" />
      </label>
      {note && <p className="wp-err" role="alert">{note}</p>}
      <button type="button" className="wp-btn wp-btn-main wp-btn-wide" disabled={busy || (!changed && !comment.trim())} onClick={() => void save()} data-testid="wp-task-save">לשמור</button>
    </Sheet>
  );
}

function TasksScreen({ onSettings }: { onSettings: () => void }) {
  const url = useWatchpostSettings((s) => s.settings.url);
  const [projectsRes] = useLoad(() => api.projects(), [url], 300_000);
  const [statusesRes] = useLoad(() => api.statuses(), [url], 600_000);
  const projects = useMemo(() => (projectsRes.data?.projects ?? []).filter(projectHasTasks), [projectsRes.data]);
  const [project, setProject] = useState("");
  useEffect(() => {
    if (project || !projects.length) return;
    const names = projects.map((p) => p.name);
    setProject(readRecent().find((n) => names.includes(n)) ?? (names.includes("TermFleet") ? "TermFleet" : names[0]));
  }, [projects, project]);
  const [tasks, reloadTasks] = useLoad(() => (project ? api.tasks(project) : Promise.resolve({ state: "loading" as const, data: null, base: "" })), [project, url]);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<Task | null>(null);
  const statuses = statusesRes.data?.statuses?.length ? statusesRes.data.statuses : FALLBACK_STATUSES;
  const openValues = new Set(statuses.filter((s) => s.open).map((s) => s.value));
  const isOpen = (t: Task) => (openValues.size ? openValues.has(t.status) : true);
  const all = tasks.data?.tasks ?? [];
  const openTasks = all.filter(isOpen);
  const groups = statuses.filter((s) => s.open).map((s) => ({ s, list: openTasks.filter((t) => t.status === s.value) })).filter((g) => g.list.length);
  const unknown = openTasks.filter((t) => !statuses.some((s) => s.value === t.status));

  return (
    <div className="wp-scroll" data-testid="wp-tasks">
      <Quiet state={projectsRes.state} onSettings={onSettings} />
      {project && (
        <button type="button" className="wp-pick" onClick={() => setPicking(true)} data-testid="wp-project-pick">
          <bdi>{project}</bdi><CaretDown size={18} aria-hidden="true" />
          {tasks.state === "ok" && <span>{openTasks.length === 1 ? "פתוחה אחת" : `${openTasks.length} פתוחות`}</span>}
        </button>
      )}
      {project && <Quiet state={tasks.state} />}
      {tasks.state === "ok" && openTasks.length === 0 && <p className="wp-note wp-soft wp-gap">אין משימות פתוחות בפרויקט הזה.</p>}
      {[...groups, ...(unknown.length ? [{ s: { value: "", label: "אחר", open: true }, list: unknown }] : [])].map(({ s, list }) => (
        <section key={s.value || "other"}>
          <h2 className="wp-sec">{s.label}<span>{list.length}</span></h2>
          {list.map((t) => (
            <Row key={t.id} title={plainTitle(t.title)} sub={timeAgo(t.updated_at) ? `עודכן ${timeAgo(t.updated_at)}` : s.label}
              tone={statusTone(t.status)} onClick={() => setOpen(t)} testId={`wp-task-${t.id}`} />
          ))}
        </section>
      ))}
      {picking && <ProjectPicker projects={projects} current={project} onClose={() => setPicking(false)} onPick={(n) => { rememberRecent(n); setProject(n); setPicking(false); }} />}
      {open && (
        <TaskSheet task={open} project={project} statuses={statuses} onClose={() => { setOpen(null); reloadTasks(); }}
          onStatus={(v) => api.setStatus(project, open.id, v)} />
      )}
    </div>
  );
}

// ---------- Settings ----------

function SettingsScreen({ base, keyState, screens, serverAddress, onBack }: { base: string; keyState?: string; screens: readonly WatchpostScreen[]; serverAddress: boolean; onBack: () => void }) {
  const { settings, update } = useWatchpostSettings();
  const [draft, setDraft] = useState(settings.url);
  const valid = draft.trim() === "" || cleanBase(draft) !== null;
  return (
    <div className="wp-scroll wp-pad-top" data-testid="wp-settings">
      {!serverAddress && <>
        <div className="wp-lbl">כתובת Watchpost</div>
        <label className="wp-field">
          <input dir="ltr" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="WATCHPOST_URL" aria-label="כתובת Watchpost" aria-invalid={!valid} data-testid="wp-url" />
        </label>
      </>}
      <p className="wp-note wp-soft wp-gap-s">{base ? "מחובר." : serverAddress ? "Watchpost לא מחובר במחשב שלך." : "ריק: הכתובת נלקחת מהמחשב."}</p>
      {keyState && (
        <p className={`wp-note wp-gap-s${keyState === "ok" ? " wp-soft" : " wp-err"}`} data-testid="wp-key-state">
          {keyState === "ok" ? "אפשר לאשר ולשנות מכאן." : keyState === "unsafe" ? "מפתח הכתיבה פתוח לאחרים במחשב, ולכן אפשר רק לצפות." : "אין מפתח כתיבה, ולכן אפשר רק לצפות."}
        </p>
      )}
      <div className="wp-lbl">מה להציג</div>
      {screens.map((s) => {
        const on = settings.show[s];
        return (
          <button key={s} type="button" role="switch" aria-checked={on} className={`wp-opt-row${on ? " is-on" : ""}`} onClick={() => update({ show: { ...settings.show, [s]: !on } })} data-testid={`wp-show-${s}`}>
            {s === "today" ? "מה חדש היום" : s === "decisions" ? "החלטות שמחכות לי" : s === "tasks" ? "משימות לפי פרויקט" : "מסך המפעל"}
            {on && <Check size={20} aria-hidden="true" />}
          </button>
        );
      })}
      <button type="button" className="wp-btn wp-btn-main wp-btn-wide" disabled={!valid} onClick={() => { update({ url: cleanBase(draft) ?? "" }); onBack(); }} data-testid="wp-save">לשמור</button>
    </div>
  );
}

// ---------- Shell ----------

type Sub = "home" | "today" | "tasks" | "settings";
const SUB_TITLE: Record<Exclude<Sub, "home">, string> = { today: "מה קרה היום", tasks: "משימות", settings: "הגדרות" };

export function WatchpostPanel({ onClose, onFactory, serverAddress = false, decisionsRes, reloadDecisions, logoSrc = "/brand/boat-glyph.svg" }: {
  onClose: () => void;
  /** Opens the app's Factory view; without it the panel has no Factory link (the phone page). */
  onFactory?: () => void;
  /** The server decides where Watchpost is, so Settings has no address field (the phone page). */
  serverAddress?: boolean;
  decisionsRes: Loaded<{ decisions: Decision[]; pending: number }>;
  reloadDecisions: () => void;
  /** The small ship, the same file every TermFleet screen uses. */
  logoSrc?: string;
}) {
  const show = useWatchpostSettings((s) => s.settings.show);
  const available = onFactory ? ALL_SCREENS : ALL_SCREENS.filter((s) => s !== "factory");
  const [view, setView] = useState<Sub>("home");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (document.querySelector(".wp-sheet")) return; // a sheet closes first, by its own backdrop
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    root.current?.focus();
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const links = [
    ...(show.tasks ? [{ id: "tasks", label: "משימות", go: () => setView("tasks") }] : []),
    ...(show.today ? [{ id: "today", label: "מה קרה היום", go: () => setView("today") }] : []),
    ...(onFactory && show.factory ? [{ id: "factory", label: "מסך המפעל", go: () => { onFactory(); onClose(); } }] : []),
  ];
  const home = () => setView("home");

  return (
    <div className="wp-backdrop" onClick={onClose}>
      <div ref={root} tabIndex={-1} className="wp-panel" dir="rtl" role="dialog" aria-label="Watchpost" data-testid="wp-panel" onClick={(e) => e.stopPropagation()}>
        <header className="wp-head">
          <img className="wp-logo" src={logoSrc} alt="" width={40} height={40} />
          <h1 className="wp-sr">Watchpost</h1>
          <span className="wp-grow" />
          <button type="button" className={`wp-icon${view === "settings" ? " is-on" : ""}`} aria-label="הגדרות" title="הגדרות" onClick={() => setView(view === "settings" ? "home" : "settings")} data-testid="wp-open-settings"><GearSix size={22} /></button>
          <button type="button" className="wp-icon wp-close" aria-label="סגירה" title="סגירה" onClick={onClose}><X size={22} /></button>
        </header>
        {view !== "home" && (
          <button type="button" className="wp-back" onClick={home} data-testid="wp-back">
            <CaretRight size={20} aria-hidden="true" /><span>{SUB_TITLE[view]}</span>
          </button>
        )}
        <div className="wp-body">
          {view === "home" && <HomeScreen res={decisionsRes} reload={reloadDecisions} onSettings={() => setView("settings")} links={links} />}
          {view === "today" && <TodayScreen onSettings={() => setView("settings")} />}
          {view === "tasks" && <TasksScreen onSettings={() => setView("settings")} />}
          {view === "settings" && <SettingsScreen base={decisionsRes.base} keyState={decisionsRes.key} screens={available} serverAddress={serverAddress} onBack={home} />}
        </div>
      </div>
    </div>
  );
}
