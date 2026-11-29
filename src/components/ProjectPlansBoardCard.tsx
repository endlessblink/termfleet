import {
  Calendar,
  Check,
  Copy,
  MessageSquare,
  Paintbrush,
  Rocket,
  Smartphone,
  TerminalSquare,
  Users,
} from "lucide-react";
import { useState } from "react";
import type { MasterPlanTask } from "../lib/masterPlanTasks";
import {
  AREA_META,
  cleanTaskTitle,
  isWaitingOnNoam,
  OWNER_META,
  projectInitialFromRoot,
  taskAreaForTask,
  taskNoteCount,
  taskOwnersForTask,
  watchpostCoverUrl,
  type TaskAreaId,
  type TaskOwnerId,
} from "../lib/projectPlansBoardModel";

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
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <span className={className}>
      {!imgFailed ? (
        <img src={watchpostCoverUrl(root)} alt="" onError={() => setImgFailed(true)} />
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
  const area = taskAreaForTask(task);
  const areaMeta = AREA_META[area];
  const owners = taskOwnersForTask(task);
  const waiting = isWaitingOnNoam(task);
  const notes = taskNoteCount(task);
  const title = cleanTaskTitle(task.title);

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
        <div className="tb-chips">
          <span
            className="tb-area"
            style={{ "--a": areaMeta.colorVar } as React.CSSProperties}
          >
            <AreaIcon area={area} />
            <span>{areaMeta.label}</span>
          </span>
          {waiting && <span className="tb-need">◆ מחכה לך</span>}
        </div>

        <h3 className="tb-card-title">{title}</h3>

        <p className="tb-upd">
          <Calendar size={14} aria-hidden="true" />
          <span>
            {notes > 0 ? `עודכן · ${task.id}` : `בלי עדכון · ${task.id}`}
          </span>
        </p>

        <footer className="tb-card-foot">
          <span className="tb-owners">
            {owners.length > 0 ? (
              owners.map((owner) => (
                <span
                  key={owner}
                  className={`tb-own tb-own--${owner}`}
                  title={OWNER_META[owner].label}
                >
                  {ownerShortLetter(owner)}
                </span>
              ))
            ) : (
              <span className="tb-own tb-own--none" title="אין אחראי" />
            )}
          </span>
          {notes > 0 && (
            <span className="tb-tk" title={`${notes} עדכונים`}>
              <MessageSquare size={15} aria-hidden="true" />
              <span>{notes}</span>
            </span>
          )}
        </footer>
      </button>

      {expanded && (
        <div className="tb-detail">
          {task.detail ? (
            <p className="tb-detail-text">{task.detail}</p>
          ) : (
            <p className="tb-detail-text">אין הערות נוספות למשימה זו.</p>
          )}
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
