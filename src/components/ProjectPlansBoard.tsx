import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useMasterPlanTasks } from "../hooks/useMasterPlanTasks";
import {
  AREA_META,
  boardColumnForTask,
  KIND_META,
  matchesOwnerFilter,
  OWNER_FILTER_LABELS,
  OWNER_FILTER_ORDER,
  PROJECT_BOARD_PINS_KEY,
  PROJECT_BOARD_SELECTED_KEY,
  projectNameFromRoot,
  SORT_LABELS,
  sortTasksForBoard,
  stableOrderedProjects,
  taskAreaForTask,
  taskKindForTask,
  togglePinnedProject,
  type BoardColumnId,
  type BoardSortMode,
  type OwnerFilterValue,
  type TaskAreaId,
  type TaskKindId,
} from "../lib/projectPlansBoardModel";
import { useWorkspaceStore } from "../stores/workspace";
import {
  AreaIcon,
  ColumnGlyph,
  KindIcon,
  ProjectThumb,
  TaskCard,
  type ProjectTask,
} from "./ProjectPlansBoardCard";
import "./ProjectPlansBoard.css";

const ALL_PROJECTS = "__all__";
const INITIAL_VISIBLE_PER_COLUMN = 18;
const SORT_MODES: BoardSortMode[] = ["priority", "newest", "id"];

const COLUMN_DEFS: Array<{
  id: BoardColumnId;
  label: string;
  color: string;
}> = [
  { id: "waiting", label: "מחכה לך", color: "var(--tb-wait)" },
  { id: "todo", label: "לעשות", color: "var(--tb-idle)" },
  { id: "working", label: "בעבודה", color: "var(--tb-run)" },
  { id: "review", label: "בבדיקה", color: "var(--tb-done)" },
];

function readJsonArray(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function readString(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function ProjectPlansBoard() {
  const groups = useWorkspaceStore((state) => state.groups);
  const tabs = useWorkspaceStore((state) => state.tabs);
  const projectRoot = useWorkspaceStore((state) => state.projectRoot);

  const [pinnedRoots, setPinnedRoots] = useState<string[]>(() => readJsonArray(PROJECT_BOARD_PINS_KEY));
  const [selectedProject, setSelectedProject] = useState<string>(
    () => readString(PROJECT_BOARD_SELECTED_KEY) || projectRoot?.replace(/\/+$/, "") || "",
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState<TaskAreaId | null>(null);
  const [kindFilter, setKindFilter] = useState<TaskKindId | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilterValue>("all");
  const [sortMode, setSortMode] = useState<BoardSortMode>("priority");
  const [showDone, setShowDone] = useState(false);
  const [expandedColumns, setExpandedColumns] = useState<Record<string, boolean>>({});
  const [discoveredRoots, setDiscoveredRoots] = useState<string[]>([]);
  const [discoveryReady, setDiscoveryReady] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void invoke<string[]>("fs_find_master_plan_roots")
      .then((found) => {
        if (!cancelled) setDiscoveredRoots(found);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDiscoveryReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const roots = useMemo(
    () =>
      [
        ...new Set(
          [
            projectRoot,
            ...discoveredRoots,
            ...groups.map((g) => g.projectRoot),
            ...tabs.map((t) => t.initialCwd),
          ]
            .filter((r): r is string => Boolean(r?.trim()))
            .map((r) => r.replace(/\/+$/, "")),
        ),
      ],
    [discoveredRoots, groups, projectRoot, tabs],
  );

  const plans = useMasterPlanTasks(roots, refresh);
  const currentProject = projectRoot?.replace(/\/+$/, "") ?? "";
  const activeProject =
    selectedProject === ALL_PROJECTS || roots.includes(selectedProject)
      ? selectedProject
      : discoveryReady
        ? roots.includes(currentProject)
          ? currentProject
          : roots[0] ?? ""
        : "";

  const chooseProject = (root: string) => {
    // S2.48 rule: selecting a project ONLY marks it; the list NEVER reorders.
    setSelectedProject(root);
    try {
      localStorage.setItem(PROJECT_BOARD_SELECTED_KEY, root);
    } catch {
      /* ignore */
    }
  };

  const onTogglePin = (root: string) => {
    setPinnedRoots((current) => {
      const next = togglePinnedProject(current, root);
      try {
        localStorage.setItem(PROJECT_BOARD_PINS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const { pinned, rest } = useMemo(() => {
    const needle = projectQuery.trim().toLowerCase();
    const filtered = needle
      ? roots.filter((r) => projectNameFromRoot(r).toLowerCase().includes(needle))
      : roots;
    return stableOrderedProjects(filtered, pinnedRoots);
  }, [roots, pinnedRoots, projectQuery]);

  const totalOpenAcrossProjects = useMemo(
    () =>
      roots.reduce(
        (sum, root) =>
          sum + (plans[root] ?? []).filter((t) => boardColumnForTask(t) !== "done").length,
        0,
      ),
    [plans, roots],
  );

  const tasks = useMemo<ProjectTask[]>(() => {
    if (activeProject === ALL_PROJECTS) {
      return roots.flatMap((root) => (plans[root] ?? []).map((task) => ({ ...task, projectRoot: root })));
    }
    return (plans[activeProject] ?? []).map((task) => ({ ...task, projectRoot: activeProject }));
  }, [plans, activeProject, roots]);

  const filteredTasks = useMemo(() => {
    const needle = taskQuery.trim().toLowerCase();
    const matched = tasks.filter((task) => {
      if (areaFilter && taskAreaForTask(task) !== areaFilter) return false;
      if (kindFilter && taskKindForTask(task) !== kindFilter) return false;
      if (!matchesOwnerFilter(task, ownerFilter)) return false;
      if (needle && !`${task.id} ${task.title} ${task.detail ?? ""}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
    return sortTasksForBoard(matched, sortMode);
  }, [tasks, taskQuery, areaFilter, kindFilter, ownerFilter, sortMode]);

  const grouped = useMemo(() => {
    const buckets: Record<BoardColumnId, ProjectTask[]> = {
      waiting: [],
      todo: [],
      working: [],
      review: [],
      done: [],
    };
    for (const task of filteredTasks) {
      buckets[boardColumnForTask(task)].push(task);
    }
    return buckets;
  }, [filteredTasks]);

  const openCount = tasks.filter((t) => boardColumnForTask(t) !== "done").length;
  const doneCount = tasks.filter((t) => boardColumnForTask(t) === "done").length;
  const loading = !discoveryReady || Boolean(activeProject && activeProject !== ALL_PROJECTS && !(activeProject in plans));

  const cycleSortMode = () => {
    setSortMode((current) => SORT_MODES[(SORT_MODES.indexOf(current) + 1) % SORT_MODES.length]);
  };

  const cycleOwnerFilter = () => {
    setOwnerFilter((current) => OWNER_FILTER_ORDER[(OWNER_FILTER_ORDER.indexOf(current) + 1) % OWNER_FILTER_ORDER.length]);
  };

  const hasActiveFilter = Boolean(areaFilter || kindFilter || ownerFilter !== "all" || taskQuery.trim());
  const clearAllFilters = () => {
    setAreaFilter(null);
    setKindFilter(null);
    setOwnerFilter("all");
    setTaskQuery("");
  };

  const renderProjectRow = (root: string) => {
    const list = plans[root] ?? [];
    const open = list.filter((t) => boardColumnForTask(t) !== "done").length;
    const waiting = list.filter((t) => boardColumnForTask(t) === "waiting").length;
    const active = root === activeProject;
    const isPinned = pinnedRoots.includes(root);

    if (sidebarCollapsed) {
      return (
        <button
          key={root}
          type="button"
          title={`${projectNameFromRoot(root)} (${open})`}
          aria-label={`פתח ${projectNameFromRoot(root)}`}
          aria-current={active ? "page" : undefined}
          onClick={() => chooseProject(root)}
        >
          <ProjectThumb root={root} active={active} waitingCount={waiting} />
        </button>
      );
    }

    return (
      <div key={root} className="tb-prow-wrap">
        <button
          type="button"
          className={`tb-prow${active ? " tb-prow--on" : ""}`}
          aria-current={active ? "page" : undefined}
          title={root}
          onClick={() => chooseProject(root)}
        >
          <ProjectThumb root={root} active={active} waitingCount={waiting} />
          <span className="tb-prow-name tb-ltr">{projectNameFromRoot(root)}</span>
          <span className="tb-prow-count">
            {waiting > 0 && <span className="tb-prow-wait">◆{waiting}</span>}
            <span>{list.length === 0 ? "אין תוכנית" : open}</span>
          </span>
        </button>
        <button
          type="button"
          className="tb-prow-pin"
          aria-pressed={isPinned}
          aria-label={isPinned ? `בטל הצמדה של ${projectNameFromRoot(root)}` : `הצמד את ${projectNameFromRoot(root)}`}
          title={isPinned ? "בטל הצמדה" : "הצמד לראש הרשימה"}
          onClick={(event) => {
            event.stopPropagation();
            onTogglePin(root);
          }}
        >
          <Pin size={12} />
        </button>
      </div>
    );
  };

  const visibleColumns = showDone
    ? [...COLUMN_DEFS, { id: "done" as const, label: "הושלמו", color: "var(--tb-done)" }]
    : COLUMN_DEFS;

  return (
    <section data-testid="project-plans-board" aria-label="לוח משימות" className="project-board" dir="rtl">
      <aside className={`tb-pick${sidebarCollapsed ? " tb-pick--collapsed" : ""}`} aria-label="בחירת פרויקט">
        {!sidebarCollapsed && (
          <label className="tb-pick-search">
            <Search size={14} aria-hidden="true" />
            <input
              aria-label="חיפוש פרויקט"
              placeholder="חיפוש פרויקט"
              value={projectQuery}
              onChange={(event) => setProjectQuery(event.target.value)}
            />
          </label>
        )}

        <button
          type="button"
          className={`tb-prow${activeProject === ALL_PROJECTS ? " tb-prow--on" : ""}`}
          aria-current={activeProject === ALL_PROJECTS ? "page" : undefined}
          title="כל הפרויקטים"
          onClick={() => chooseProject(ALL_PROJECTS)}
        >
          <span className={`tb-pt tb-pt--all${activeProject === ALL_PROJECTS && sidebarCollapsed ? " tb-pt--on" : ""}`}>
            <LayoutGrid size={16} />
          </span>
          {!sidebarCollapsed && (
            <>
              <span className="tb-prow-name">כל הפרויקטים</span>
              <span className="tb-prow-count">{totalOpenAcrossProjects}</span>
            </>
          )}
        </button>

        {pinned.length > 0 && (
          <>
            {!sidebarCollapsed && (
              <h5>
                <Pin size={11} /> מוצמדים
              </h5>
            )}
            {pinned.map(renderProjectRow)}
          </>
        )}

        {rest.length > 0 && (
          <>
            {!sidebarCollapsed && <h5>לפי הסדר שלך</h5>}
            {rest.map(renderProjectRow)}
          </>
        )}

        <button
          type="button"
          className="tb-pick-foot"
          onClick={() => setSidebarCollapsed((value) => !value)}
          title={sidebarCollapsed ? "הרחב רשימת פרויקטים" : "כווץ רשימת פרויקטים"}
        >
          {sidebarCollapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
          {!sidebarCollapsed && <span>כווץ צד</span>}
        </button>
      </aside>

      <main className="tb-main">
        <header className="tb-header">
          <div className="tb-title-group">
            <h1 className={activeProject && activeProject !== ALL_PROJECTS ? "tb-ltr" : undefined}>
              {activeProject === ALL_PROJECTS
                ? "כל הפרויקטים"
                : activeProject
                  ? projectNameFromRoot(activeProject)
                  : loading
                    ? "טוען פרויקטים…"
                    : "בחר פרויקט"}
            </h1>
            <span className="tb-sub">משימות · {openCount} פתוחות</span>
          </div>

          <span className="tb-spacer" />

          <label className="tb-search">
            <Search size={13} aria-hidden="true" />
            <input
              aria-label="חיפוש משימה"
              placeholder="חיפוש משימה…"
              value={taskQuery}
              onChange={(event) => setTaskQuery(event.target.value)}
            />
          </label>

          <button
            type="button"
            className="tb-qf"
            aria-pressed={ownerFilter !== "all"}
            onClick={cycleOwnerFilter}
            title="סנן לפי אחראי"
          >
            <Users size={14} />
            <span>{OWNER_FILTER_LABELS[ownerFilter]}</span>
          </button>

          <button
            type="button"
            className="tb-qf"
            onClick={cycleSortMode}
            title="שנה סדר מיון כרטיסים"
          >
            <ArrowUpDown size={14} />
            <span>מיון: {SORT_LABELS[sortMode]}</span>
          </button>

          <button
            type="button"
            className="tb-qf"
            aria-pressed={showDone}
            onClick={() => setShowDone((value) => !value)}
            title="הצג או הסתר משימות שהושלמו"
          >
            <CheckCircle2 size={14} style={{ color: "var(--tb-done)" }} />
            <span>הושלמו {doneCount}</span>
          </button>

          <button
            type="button"
            className="tb-qf"
            aria-label="רענן תוכנית"
            title="טען מחדש את MASTER_PLAN.md"
            onClick={() => setRefresh((value) => value + 1)}
          >
            <RefreshCw size={14} />
          </button>
        </header>

        <div className="tb-legend-wrap">
          <div className="tb-legend" role="group" aria-label="סינון לפי נושא וסוג">
            <span className="tb-lh">נושא</span>
            {(Object.keys(AREA_META) as TaskAreaId[]).map((area) => {
              const meta = AREA_META[area];
              return (
                <button
                  key={area}
                  type="button"
                  className="tb-lg"
                  aria-pressed={areaFilter === area}
                  onClick={() => setAreaFilter((current) => (current === area ? null : area))}
                >
                  <span
                    className="tb-am"
                    style={{
                      background: `color-mix(in srgb, ${meta.colorVar} 20%, transparent)`,
                      color: meta.colorVar,
                    }}
                  >
                    <AreaIcon area={area} />
                  </span>
                  <span>{meta.label}</span>
                </button>
              );
            })}

            <span className="tb-sep" aria-hidden="true" />

            <span className="tb-lh">סוג</span>
            {(Object.keys(KIND_META) as TaskKindId[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className="tb-lg"
                aria-pressed={kindFilter === kind}
                onClick={() => setKindFilter((current) => (current === kind ? null : kind))}
              >
                <span className="tb-ki">
                  <KindIcon kind={kind} />
                </span>
                <span>{KIND_META[kind].label}</span>
              </button>
            ))}

            {hasActiveFilter && (
              <>
                <span className="tb-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="tb-lg"
                  onClick={clearAllFilters}
                  title="אפס את כל המסננים"
                >
                  <X size={13} />
                  <span>נקה סינון</span>
                </button>
              </>
            )}
          </div>
        </div>

        {loading ? (
          <div className="tb-empty-state" role="status">
            קורא את תוכנית הפרויקט…
          </div>
        ) : tasks.length === 0 ? (
          <div className="tb-empty-state">
            <AlertCircle size={20} />
            <h2>אין משימות בתוכנית של הפרויקט הזה</h2>
          </div>
        ) : (
          <div className={`tb-board${showDone ? " tb-board--with-done" : ""}`}>
            {visibleColumns.map((col) => {
              const items = grouped[col.id];
              const isExpanded = Boolean(expandedColumns[col.id]);
              const shown = isExpanded ? items : items.slice(0, INITIAL_VISIBLE_PER_COLUMN);
              const hiddenCount = items.length - shown.length;
              return (
                <section key={col.id} className="tb-col" aria-label={col.label}>
                  <div className="tb-col-head">
                    <ColumnGlyph id={col.id} color={col.color} />
                    <span className="tb-col-name">{col.label}</span>
                    <span className="tb-col-count">{items.length}</span>
                  </div>
                  <div className="tb-col-body">
                    {shown.length > 0 ? (
                      <ul className="tb-cards">
                        {shown.map((task) => (
                          <TaskCard key={`${task.projectRoot}:${task.id}`} task={task} column={col.id} />
                        ))}
                      </ul>
                    ) : (
                      <p className="tb-empty">אין משימות בעמודה הזו.</p>
                    )}
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        className="tb-more-btn"
                        onClick={() => setExpandedColumns((prev) => ({ ...prev, [col.id]: true }))}
                      >
                        ועוד {hiddenCount}
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </section>
  );
}
