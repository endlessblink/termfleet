import {
  Check,
  Copy,
  MessageSquare,
  Paintbrush,
  Rocket,
  Smartphone,
  TerminalSquare,
  Users,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { MasterPlanTask } from "../lib/masterPlanTasks";
import {
  AREA_META,
  formatCardTitle,
  isWaitingOnNoam,
  OWNER_META,
  projectInitialFromRoot,
  projectNameFromRoot,
  taskAreaForTask,
  taskNoteCount,
  taskOwnersForTask,
  watchpostCoverUrl,
  type TaskAreaId,
  type TaskOwnerId,
} from "../lib/projectPlansBoardModel";

const isTauriRuntime = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const localCoverCache = new Map<string, string | null>();

export type ProjectTask = MasterPlanTask & { projectRoot: string };

export function AreaIcon({ area }: { area: TaskAreaId }) {
  switch (area) {
    case "bots":
      return <Smartphone size={14} />;
    case "term":
      return <TerminalSquare size={14} />;
    case "agents":
      return <Users size={14} />;
    case "design":
      return <Paintbrush size={14} />;
    case "rel":
      return <Rocket size={14} />;
  }
}

export function ProjectThumb({
  root,
  className = "tb-proj-thumb",
}: {
  root: string;
  className?: string;
}) {
  const projectName = projectNameFromRoot(root);
  const tauri = isTauriRuntime();
  const [src, setSrc] = useState<string | null>(() => {
    if (!tauri) return watchpostCoverUrl(root);
    return localCoverCache.has(projectName) ? localCoverCache.get(projectName) ?? null : null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (!tauri) {
      setSrc(watchpostCoverUrl(root));
      return;
    }
    if (localCoverCache.has(projectName)) {
      setSrc(localCoverCache.get(projectName) ?? null);
      return;
    }
    let cancelled = false;
    setSrc(null);
    invoke<string | null>("fs_read_project_cover", { projectName })
      .then((dataUrl) => {
        localCoverCache.set(projectName, dataUrl || null);
        if (!cancelled) setSrc(dataUrl || null);
      })
      .catch(() => {
        localCoverCache.set(projectName, null);
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectName, root, tauri]);

  return (
    <span className={className}>
      {src && !imgFailed ? (
        <img key={root} src={src} alt="" onError={() => setImgFailed(true)} />
      ) : (
        <span className="tb-proj-letter">{projectInitialFromRoot(root)}</span>
      )}
    </span>
  );
}

function ownerShortLetter(owner: TaskOwnerId): string {
  switch (owner) {
    case "Cl":
      return "C";
    case "Cx":
      return "X";
    case "Ag":
      return "A";
    case "N":
      return "נ";
  }
}

export function TaskCard({ task }: { task: ProjectTask }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const area = taskAreaForTask(task, task.projectRoot);
  const areaMeta = area ? AREA_META[area] : null;
  const owners = taskOwnersForTask(task);
  const waiting = isWaitingOnNoam(task);
  const notes = taskNoteCount(task);
  const { headline, overflow } = formatCardTitle(task.title);
  const showFooter = owners.length > 0 || notes > 0;

  const copyId = () => {
    void navigator.clipboard?.writeText(task.id).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <li className="tb-card" data-expanded={expanded}>
      <button
        type="button"
        className="tb-card-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {(areaMeta || waiting) && (
          <div className="tb-chips">
            {areaMeta && area && (
              <span
                className="tb-area"
                style={{ "--a": areaMeta.colorVar } as React.CSSProperties}
              >
                <AreaIcon area={area} />
                <span>{areaMeta.label}</span>
              </span>
            )}
            {waiting && <span className="tb-need">◆ מחכה לך</span>}
          </div>
        )}

        <h3 className="tb-card-title" dir="auto">{headline}</h3>

        <p className="tb-upd">
          <span className="tb-ltr">{task.id}</span>
          {task.priority && (
            <>
              <span>·</span>
              <span className="tb-ltr">{task.priority}</span>
            </>
          )}
          {notes > 0 && (
            <>
              <span>·</span>
              <span>עודכן</span>
            </>
          )}
        </p>

        {showFooter && (
          <footer className="tb-card-foot">
            <span className="tb-owners">
              {owners.map((owner) => (
                <span
                  key={owner}
                  className={`tb-own tb-own--${owner}`}
                  title={OWNER_META[owner].label}
                >
                  {ownerShortLetter(owner)}
                </span>
              ))}
            </span>
            {notes > 0 && (
              <span className="tb-tk" title={`${notes} עדכונים`}>
                <MessageSquare size={15} aria-hidden="true" />
                <span>{notes}</span>
              </span>
            )}
          </footer>
        )}
      </button>

      {expanded && (
        <div className="tb-detail">
          {overflow && (
            <p className="tb-detail-text" dir="auto">{overflow}</p>
          )}
          {task.detail ? (
            <p className="tb-detail-text" dir="auto">{task.detail}</p>
          ) : !overflow ? (
            <p className="tb-detail-text">אין הערות נוספות למשימה זו.</p>
          ) : null}
          {task.checklist && task.checklist.length > 0 && (
            <ul className="tb-checklist">
              {task.checklist.map((item) => (
                <li key={item.id} data-done={item.status === "done"}>
                  <span>{item.status === "done" ? "✓" : "○"}</span>
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="tb-detail-foot">
            <span className="tb-detail-id tb-ltr">{task.id}</span>
            <button type="button" className="tb-copy-btn" onClick={copyId}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? "הועתק" : `העתק ${task.id}`}</span>
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
