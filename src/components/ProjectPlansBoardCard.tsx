import {
  Bug,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  HelpCircle,
  Package,
  Paintbrush,
  Smartphone,
  Sparkles,
  Terminal,
  Users,
  Wand2,
} from "lucide-react";
import { useState } from "react";
import type { MasterPlanTask } from "../lib/masterPlanTasks";
import {
  AREA_META,
  cleanTaskTitle,
  KIND_META,
  OWNER_META,
  projectInitialFromRoot,
  projectNameFromRoot,
  projectTileTint,
  taskAreaForTask,
  taskKindForTask,
  taskOwnersForTask,
  watchpostCoverUrl,
  type BoardColumnId,
  type TaskAreaId,
  type TaskKindId,
} from "../lib/projectPlansBoardModel";

export type ProjectTask = MasterPlanTask & { projectRoot: string };

export function AreaIcon({ area, size = 12 }: { area: TaskAreaId; size?: number }) {
  if (area === "bots") return <Smartphone size={size} strokeWidth={2} />;
  if (area === "term") return <Terminal size={size} strokeWidth={2} />;
  if (area === "agents") return <Users size={size} strokeWidth={2} />;
  if (area === "design") return <Paintbrush size={size} strokeWidth={2} />;
  return <Package size={size} strokeWidth={2} />;
}

export function KindIcon({ kind, size = 14 }: { kind: TaskKindId; size?: number }) {
  if (kind === "bug") return <Bug size={size} strokeWidth={1.7} />;
  if (kind === "feature") return <Sparkles size={size} strokeWidth={1.7} />;
  if (kind === "screen") return <Paintbrush size={size} strokeWidth={1.7} />;
  if (kind === "research") return <FlaskConical size={size} strokeWidth={1.7} />;
  if (kind === "cleanup") return <Wand2 size={size} strokeWidth={1.7} />;
  return <HelpCircle size={size} strokeWidth={1.7} />;
}

export function ColumnGlyph({ id, color }: { id: BoardColumnId; color: string }) {
  if (id === "waiting") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" style={{ color, flex: "none" }} aria-hidden="true">
        <path d="M12 4l8 8-8 8-8-8z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "todo") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" style={{ color, flex: "none" }} aria-hidden="true">
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.6 3" />
      </svg>
    );
  }
  if (id === "working") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" style={{ color, flex: "none" }} aria-hidden="true">
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "review") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" style={{ color, flex: "none" }} aria-hidden="true">
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 4a8 8 0 1 1-8 8h8z" fill="currentColor" />
      </svg>
    );
  }
  return <CheckCircle2 size={14} style={{ color, flex: "none" }} aria-hidden="true" />;
}

export function ProjectThumb({
  root,
  active,
  waitingCount,
}: {
  root: string;
  active: boolean;
  waitingCount: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <span
      className={`tb-pt${active ? " tb-pt--on" : ""}`}
      style={imgFailed ? { background: projectTileTint(root) } : undefined}
    >
      {!imgFailed ? (
        <img
          src={watchpostCoverUrl(root)}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <b>{projectInitialFromRoot(root)}</b>
      )}
      {waitingCount > 0 && <span className="tb-pt-dot" aria-hidden="true" />}
    </span>
  );
}

function taskCopyText(task: ProjectTask) {
  return [
    `${task.id}: ${cleanTaskTitle(task.title)}`,
    ...(task.detail ? ["", task.detail] : []),
    `Project: ${projectNameFromRoot(task.projectRoot)}`,
    `Source: ${task.projectRoot}/MASTER_PLAN.md`,
    `Plan status: ${task.rawStatus}`,
  ].join("\n");
}

export function TaskCard({ task, column }: { task: ProjectTask; column: BoardColumnId }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const area = taskAreaForTask(task);
  const kind = taskKindForTask(task);
  const owners = taskOwnersForTask(task);
  const areaMeta = AREA_META[area];
  const kindMeta = KIND_META[kind];
  const checklist = task.checklist ?? [];
  const doneChecks = checklist.filter((item) => item.status === "done").length;

  return (
    <li
      className={`watchpost-task-card tb-card tb-card--${column}`}
      data-status={task.status}
      data-column={column}
      data-expanded={expanded}
    >
      <button
        type="button"
        className="tb-card-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        title={`${task.id} · ${task.rawStatus}\n${task.title}`}
      >
        <div className="tb-card-top">
          <span
            className="tb-am"
            style={{
              background: `color-mix(in srgb, ${areaMeta.colorVar} 20%, transparent)`,
              color: areaMeta.colorVar,
            }}
            aria-hidden="true"
          >
            <AreaIcon area={area} />
          </span>
          <span>{areaMeta.label}</span>
          {column === "waiting" && <span className="tb-card-need">· ◆ ממתין לך</span>}
          <span className="tb-spacer" />
          <span className="tb-shs">
            {owners.length > 0 ? (
              owners.map((owner) => (
                <span
                  key={owner}
                  className={`tb-sh tb-sh--${owner}`}
                  title={OWNER_META[owner].label}
                >
                  {OWNER_META[owner].badge}
                </span>
              ))
            ) : (
              <span className="tb-sh tb-sh--none" title="אין אחראי רשום" />
            )}
          </span>
        </div>

        <div className="tb-card-title-row">
          <span className="tb-ki" title={kindMeta.label}>
            <KindIcon kind={kind} />
          </span>
          <h3 className="tb-card-title">{cleanTaskTitle(task.title)}</h3>
        </div>

        <div className="tb-chips">
          <span className="tb-chip tb-ltr">{task.id}</span>
          {task.priority && <span className="tb-chip tb-ltr">{task.priority}</span>}
          {checklist.length > 0 && (
            <span className="tb-chip tb-ltr">
              {doneChecks}/{checklist.length}
            </span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="tb-detail">
          <p className="tb-detail-text">{task.detail || task.title}</p>
          {checklist.length > 0 && (
            <ul className="tb-checklist">
              {checklist.map((item) => (
                <li key={item.id} data-done={item.status === "done"}>
                  <Check size={12} style={{ flex: "none", marginTop: 3 }} />
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="tb-detail-foot">
            <span className="tb-ltr" style={{ marginInlineEnd: "auto", color: "var(--tb-t3)", fontSize: 11 }}>
              {task.rawStatus}
            </span>
            <button
              type="button"
              className="tb-copy-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(taskCopyText(task));
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
              }}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "הועתק" : "העתק לסוכן"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
