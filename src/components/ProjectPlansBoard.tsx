import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Folder,
  Pin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useMasterPlanTasks } from "../hooks/useMasterPlanTasks";
import {
  AREA_META,
  boardColumnForTask,
  calmColumnForTask,
  groupProjectsByCategory,
  isWaitingOnNoam,
  isWorktreeProjectPath,
  matchesOwnerFilter,
  OWNER_FILTER_LABELS,
  OWNER_FILTER_ORDER,
  PROJECT_BOARD_PINS_KEY,
  PROJECT_BOARD_SELECTED_KEY,
  projectNameFromRoot,
  SORT_LABELS,
  sortTasksForBoard,
  splitProjectsByOpenWork,
  taskAreaForTask,
  togglePinnedProject,
  type BoardSortMode,
  type CalmBoardColumnId,
  type OwnerFilterValue,
  type TaskAreaId,
} from "../lib/projectPlansBoardModel";
import { useWorkspaceStore } from "../stores/workspace";
import {
  AreaIcon,
  ProjectThumb,
  TaskCard,
  type ProjectTask,
} from "./ProjectPlansBoardCard";
import { WhoWorksOnWhatPanel } from "./WhoWorksOnWhatPanel";
import { normalizeProjectKey, usePluginStore } from "../plugins/pluginStore";
import "./ProjectPlansBoard.css";

const COLLAPSED_CATEGORIES_KEY = "termfleet.projectBoard.collapsedCategories.v1";

function loadCollapsedCategories(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_CATEGORIES_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const INITIAL_VISIBLE_PER_COLUMN = 8;
const SORT_MODES: BoardSortMode[] = ["priority", "newest", "id"];
const HIDDEN_COLS_KEY = "termfleet.projectBoard.hiddenCols.v1";
const COLLAPSED_COLS_KEY = "termfleet.projectBoard.collapsedCols.v1";

function readColMap(key: string, fallback: Record<CalmBoardColumnId, boolean>): Record<CalmBoardColumnId, boolean> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
    if (parsed && typeof parsed === "object") {
      return {
        todo: Boolean(parsed.todo),
        working: Boolean(parsed.working),
        review: Boolean(parsed.review),
        done: typeof parsed.done === "boolean" ? parsed.done : fallback.done,
      };
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

const COLUMN_DEFS: Array<{
  id: CalmBoardColumnId;
  label: string;
  emptyText: string;
}> = [
  { id: "todo", label: "לעשות", emptyText: "אין משימות פתוחות כרגע" },
  { id: "working", label: "בעבודה", emptyText: "אין משימות בעבודה כרגע" },
  { id: "review", label: "בבדיקה", emptyText: "אין משימות בבדיקה כרגע" },
  { id: "done", label: "הושלם", emptyText: "עוד לא הושלמה כאן משימה" },
];

function readString(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function readStringArray(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function ProjectPlansBoard() {
  const groups = useWorkspaceStore((state) => state.groups);
  const tabs = useWorkspaceStore((state) => state.tabs);
  const projectRoot = useWorkspaceStore((state) => state.projectRoot);

  const [pinnedRoots, setPinnedRoots] = useState<string[]>(() =>
    readStringArray(PROJECT_BOARD_PINS_KEY).filter((r) => !isWorktreeProjectPath(r)),
  );
  // S2.48 rule: always show ONE project and open on the last one used (never a worktree or "All projects").
  const [selectedProject, setSelectedProject] = useState<string>(() => {
    const saved = readString(PROJECT_BOARD_SELECTED_KEY);
    if (saved && saved !== "__all__" && !isWorktreeProjectPath(saved)) return saved;
    const current = projectRoot?.replace(/\/+$/, "") || "";
    return current && !isWorktreeProjectPath(current) ? current : "";
  });
  const [userSwitchedProject, setUserSwitchedProject] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const [pickerTab, setPickerTab] = useState<"pinned" | "all">("pinned");
  const [showPlanlessProjects, setShowPlanlessProjects] = useState(false);
  const [copiedProjectRoot, setCopiedProjectRoot] = useState<string | null>(null);
  const [taskQuery, setTaskQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [whoWorksView, setWhoWorksView] = useState(false);
  const masterPlanProjects = usePluginStore((state) => state.settings.masterPlanProjects);
  const setMasterPlanProjectEnabled = usePluginStore((state) => state.setMasterPlanProjectEnabled);
  const selectedProjectBoardKey = normalizeProjectKey(selectedProject);
  const projectBoardCoordinationOn = selectedProjectBoardKey
    ? Boolean(masterPlanProjects[selectedProjectBoardKey])
    : false;
  const [areaFilter, setAreaFilter] = useState<TaskAreaId | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilterValue>("all");
  const [sortMode, setSortMode] = useState<BoardSortMode>("priority");
  const [hiddenCols, setHiddenCols] = useState<Record<CalmBoardColumnId, boolean>>(() =>
    readColMap(HIDDEN_COLS_KEY, { todo: false, working: false, review: false, done: false }),
  );
  // Done column starts collapsed by default so active work gets full breathing room.
  const [collapsedCols, setCollapsedCols] = useState<Record<CalmBoardColumnId, boolean>>(() =>
    readColMap(COLLAPSED_COLS_KEY, { todo: false, working: false, review: false, done: true }),
  );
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
            .map((r) => r.replace(/\/+$/, ""))
            .filter((r) => !isWorktreeProjectPath(r)),
        ),
      ],
    [discoveredRoots, groups, projectRoot, tabs],
  );

  const plans = useMasterPlanTasks(roots, refresh);

  const openCountByRoot = useMemo(() => {
    const map: Record<string, number> = {};
    for (const root of roots) {
      map[root] = (plans[root] ?? []).filter((t) => boardColumnForTask(t) !== "done").length;
    }
    return map;
  }, [plans, roots]);

  const { active: activePlanProjects, other: otherProjects } = useMemo(
    () => splitProjectsByOpenWork(roots, openCountByRoot),
    [roots, openCountByRoot],
  );

  const projectsWithPlan = useMemo(
    () => [...activePlanProjects, ...otherProjects].filter((r) => (plans[r]?.length ?? 0) > 0),
    [activePlanProjects, otherProjects, plans],
  );
  const planlessCount = useMemo(
    () => [...activePlanProjects, ...otherProjects].filter((r) => r in plans && (plans[r]?.length ?? 0) === 0).length,
    [activePlanProjects, otherProjects, plans],
  );

  const currentProject = projectRoot?.replace(/\/+$/, "") ?? "";
  const activeProject =
    selectedProject && roots.includes(selectedProject) && (showPlanlessProjects || !(selectedProject in plans) || (plans[selectedProject]?.length ?? 0) > 0)
      ? selectedProject
      : discoveryReady
        ? roots.includes(currentProject) && (plans[currentProject]?.length ?? 0) > 0
          ? currentProject
          : projectsWithPlan[0] ?? activePlanProjects[0] ?? roots[0] ?? ""
        : "";

  const chooseProject = (root: string) => {
    // S2.48 rule: selecting a project ONLY marks it; the list NEVER reorders.
    setSelectedProject(root);
    setUserSwitchedProject(true);
    setExpandedColumns({});
    try {
      localStorage.setItem(PROJECT_BOARD_SELECTED_KEY, root);
    } catch {
      /* ignore */
    }
  };

  const onCopyProject = (root: string) => {
    void navigator.clipboard?.writeText(root).then(() => {
      setCopiedProjectRoot(root);
      window.setTimeout(() => {
        setCopiedProjectRoot((current) => (current === root ? null : current));
      }, 1400);
    });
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

  const allOrderedProjects = useMemo(
    () => (showPlanlessProjects ? [...activePlanProjects, ...otherProjects] : projectsWithPlan),
    [activePlanProjects, otherProjects, projectsWithPlan, showPlanlessProjects],
  );

  const existingPinnedProjects = useMemo(
    () => pinnedRoots.filter((r) => allOrderedProjects.includes(r)),
    [pinnedRoots, allOrderedProjects],
  );

  const visiblePickerProjects = useMemo(() => {
    const needle = projectQuery.trim().toLowerCase();
    if (needle) {
      return allOrderedProjects.filter((r) =>
        projectNameFromRoot(r).toLowerCase().includes(needle),
      );
    }
    if (pickerTab === "all") {
      return allOrderedProjects;
    }
    if (existingPinnedProjects.length > 0) {
      return existingPinnedProjects;
    }
    return projectsWithPlan;
  }, [allOrderedProjects, existingPinnedProjects, projectsWithPlan, projectQuery, pickerTab]);

  const tasks = useMemo<ProjectTask[]>(() => {
    if (!activeProject) return [];
    return (plans[activeProject] ?? []).map((task) => ({ ...task, projectRoot: activeProject }));
  }, [plans, activeProject]);

  const filteredTasks = useMemo(() => {
    const needle = taskQuery.trim().toLowerCase();
    const matched = tasks.filter((task) => {
      if (areaFilter && taskAreaForTask(task, task.projectRoot) !== areaFilter) return false;
      if (!matchesOwnerFilter(task, ownerFilter)) return false;
      if (needle && !`${task.id} ${task.title} ${task.detail ?? ""}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
    return sortTasksForBoard(matched, sortMode);
  }, [tasks, taskQuery, areaFilter, ownerFilter, sortMode]);

  const grouped = useMemo(() => {
    const buckets: Record<CalmBoardColumnId, ProjectTask[]> = {
      todo: [],
      working: [],
      review: [],
      done: [],
    };
    for (const task of filteredTasks) {
      buckets[calmColumnForTask(task)].push(task);
    }
    // Keep 'מחכה לך' cards at the top of 'לעשות' so they are immediately visible.
    buckets.todo.sort((a, b) => Number(isWaitingOnNoam(b)) - Number(isWaitingOnNoam(a)));
    return buckets;
  }, [filteredTasks]);

  const openCount = tasks.filter((t) => boardColumnForTask(t) !== "done").length;
  const loading = !discoveryReady || Boolean(activeProject && !(activeProject in plans));
  const hasActiveFilter = Boolean(areaFilter || ownerFilter !== "all" || taskQuery.trim());

  const cycleSortMode = () => {
    setSortMode((current) => SORT_MODES[(SORT_MODES.indexOf(current) + 1) % SORT_MODES.length]);
  };

  const cycleOwnerFilter = () => {
    setOwnerFilter(
      (current) => OWNER_FILTER_ORDER[(OWNER_FILTER_ORDER.indexOf(current) + 1) % OWNER_FILTER_ORDER.length],
    );
  };

  const clearAllFilters = () => {
    setAreaFilter(null);
    setOwnerFilter("all");
    setTaskQuery("");
  };

  const toggleColumnHidden = (colId: CalmBoardColumnId) => {
    setHiddenCols((current) => {
      const next = { ...current, [colId]: !current[colId] };
      // Never hide all 4 columns at once.
      if (Object.values(next).every(Boolean)) return current;
      try {
        localStorage.setItem(HIDDEN_COLS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const toggleColumnCollapsed = (colId: CalmBoardColumnId) => {
    setCollapsedCols((current) => {
      const next = { ...current, [colId]: !current[colId] };
      try {
        localStorage.setItem(COLLAPSED_COLS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>(
    () => loadCollapsedCategories(),
  );
  const toggleCategoryCollapsed = (categoryId: string) => {
    setCollapsedCategories((current) => {
      const next = { ...current, [categoryId]: !current[categoryId] };
      try {
        localStorage.setItem(COLLAPSED_CATEGORIES_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const isTermfleetProject = projectNameFromRoot(activeProject).toLowerCase() === "termfleet";
  const visibleColumnDefs = COLUMN_DEFS.filter((col) => !hiddenCols[col.id]);
  const boardGridColumns = visibleColumnDefs
    .map((col) => (collapsedCols[col.id] ? "56px" : "minmax(0, 1fr)"))
    .join(" ");

  return (
    <section data-testid="project-plans-board" aria-label="לוח משימות" className="project-board" dir="rtl">
      <aside className="tb-picker" aria-label="בחירת פרויקט">
        <div className="tb-picker-head">
          <h2>פרויקטים</h2>
        </div>

        <div className="tb-picker-tabs" role="tablist" aria-label="תצוגת פרויקטים">
          <button
            type="button"
            className="tb-picker-tab"
            aria-pressed={pickerTab === "pinned"}
            onClick={() => setPickerTab("pinned")}
          >
            <Pin size={13} aria-hidden="true" />
            <span>
              {existingPinnedProjects.length > 0
                ? `מוצמדים (${existingPinnedProjects.length})`
                : "פרויקטים שלי"}
            </span>
          </button>
          <button
            type="button"
            className="tb-picker-tab"
            aria-pressed={pickerTab === "all"}
            onClick={() => setPickerTab("all")}
          >
            <span>הכל ({allOrderedProjects.length})</span>
          </button>
        </div>

        <label className="tb-psearch">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="חיפוש פרויקט"
            placeholder="חיפוש פרויקט"
            value={projectQuery}
            onChange={(event) => setProjectQuery(event.target.value)}
          />
        </label>

        <p className="tb-plabel">
          {projectQuery.trim()
            ? "תוצאות חיפוש"
            : pickerTab === "all"
              ? "כל הפרויקטים — לחץ על הסיכה כדי להצמיד"
              : existingPinnedProjects.length > 0
                ? "הפרויקטים המוצמדים שלך"
                : "פרויקטים עם עבודה פתוחה (הצמד כדי לסנן)"}
        </p>

        <nav className="tb-plist">
          {(() => {
            const renderProjectRow = (root: string) => {
              const active = root === activeProject;
              const count = openCountByRoot[root] ?? 0;
              const isPinned = pinnedRoots.includes(root);
              return (
                <div key={root} className="tb-proj-row">
                  <button
                    type="button"
                    className={`tb-proj${active ? " tb-proj--sel" : ""}`}
                    aria-current={active ? "page" : undefined}
                    title={root}
                    onClick={() => chooseProject(root)}
                  >
                    <ProjectThumb root={root} />
                    <span className="tb-proj-meta">
                      <span className="tb-proj-name tb-ltr">{projectNameFromRoot(root)}</span>
                      <span className="tb-proj-count">
                        {count > 0 ? `${count} משימות פתוחות` : "בלי משימות פתוחות"}
                      </span>
                    </span>
                  </button>
                  <span className="tb-proj-actions">
                    <button
                      type="button"
                      className="tb-proj-act"
                      data-copied={copiedProjectRoot === root}
                      aria-label={`העתק נתיב של ${projectNameFromRoot(root)}`}
                      title={copiedProjectRoot === root ? "הועתק!" : "העתק נתיב פרויקט"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onCopyProject(root);
                      }}
                    >
                      {copiedProjectRoot === root ? <Check size={14} /> : <Copy size={13} />}
                    </button>
                    <button
                      type="button"
                      className="tb-proj-act"
                      aria-pressed={isPinned}
                      aria-label={isPinned ? `הסר הצמדה של ${projectNameFromRoot(root)}` : `הצמד את ${projectNameFromRoot(root)}`}
                      title={isPinned ? "הסר הצמדה" : "הצמד למוצמדים שלי"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onTogglePin(root);
                      }}
                    >
                      <Pin size={14} />
                    </button>
                  </span>
                </div>
              );
            };

            if (projectQuery.trim()) {
              return visiblePickerProjects.map(renderProjectRow);
            }

            const groups = groupProjectsByCategory(visiblePickerProjects, pinnedRoots, {
              separatePinned: pickerTab === "all",
            });

            return groups.map((group) => {
              const collapsed = Boolean(collapsedCategories[group.id]);
              return (
                <div key={group.id} className="tb-cat-group" data-category={group.id}>
                  <button
                    type="button"
                    className="tb-cat-header"
                    aria-expanded={!collapsed}
                    onClick={() => toggleCategoryCollapsed(group.id)}
                  >
                    {collapsed ? (
                      <ChevronLeft size={13} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={13} aria-hidden="true" />
                    )}
                    {group.isPinnedGroup ? (
                      <Pin size={13} aria-hidden="true" />
                    ) : (
                      <Folder size={13} aria-hidden="true" />
                    )}
                    <span className={`tb-cat-name${group.isPinnedGroup || group.label === "כללי" ? "" : " tb-ltr"}`}>
                      {group.label}
                    </span>
                    <span className="tb-cat-count">{group.roots.length}</span>
                  </button>
                  {!collapsed && (
                    <div className="tb-cat-items">{group.roots.map(renderProjectRow)}</div>
                  )}
                </div>
              );
            });
          })()}
        </nav>

        {planlessCount > 0 && (
          <button
            type="button"
            className="tb-pmore"
            onClick={() => setShowPlanlessProjects((value) => !value)}
          >
            <span>
              {showPlanlessProjects
                ? "הסתר פרויקטים ללא תוכנית"
                : `הצג גם פרויקטים ללא תוכנית (${planlessCount})`}
            </span>
          </button>
        )}

        <p className="tb-pnote">הסדר קבוע. בחירה רק מסמנת, שום דבר לא זז.</p>
      </aside>

      <main className="tb-main">
        <header className="tb-top">
          {activeProject && <ProjectThumb root={activeProject} className="tb-top-img" />}
          <div className="tb-top-title">
            <h1 className={activeProject ? "tb-ltr" : undefined}>
              {activeProject
                ? projectNameFromRoot(activeProject)
                : loading
                  ? "טוען פרויקטים…"
                  : "בחר פרויקט"}
            </h1>
            <p className="tb-sub">
              {openCount} משימות פתוחות{!userSwitchedProject ? " · הפרויקט האחרון שפתחת" : ""}
            </p>
          </div>

          <span className="tb-sp" />

          <label className="tb-find">
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="חיפוש משימה"
              placeholder="חיפוש משימה"
              value={taskQuery}
              onChange={(event) => setTaskQuery(event.target.value)}
            />
          </label>

          {selectedProjectBoardKey && (
            <button
              type="button"
              className="tb-filt"
              aria-pressed={projectBoardCoordinationOn}
              title="הפעל או כבה תיאום סוכנים במקביל (master-plan-board) לפרויקט זה"
              onClick={() =>
                setMasterPlanProjectEnabled(
                  selectedProjectBoardKey,
                  !projectBoardCoordinationOn,
                )
              }
            >
              <span>{projectBoardCoordinationOn ? "תיאום סוכנים: פעיל" : "תיאום סוכנים: כבוי"}</span>
            </button>
          )}

          <button
            type="button"
            className="tb-filt"
            aria-pressed={whoWorksView}
            onClick={() => setWhoWorksView((value) => !value)}
          >
            <span>מי עובד על מה</span>
          </button>

          <button
            type="button"
            className="tb-filt"
            aria-pressed={filtersOpen || hasActiveFilter}
            onClick={() => setFiltersOpen((value) => !value)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>סינון</span>
          </button>

          <button
            type="button"
            className="tb-add"
            aria-label="רענן תוכנית"
            title="טען מחדש את MASTER_PLAN.md"
            onClick={() => setRefresh((value) => value + 1)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>רענן</span>
          </button>
        </header>

        <div className="tb-status-bar" role="group" aria-label="הצגת עמודות לפי סטטוס">
          <span className="tb-status-label">סטטוסים:</span>
          {COLUMN_DEFS.map((col) => {
            const visible = !hiddenCols[col.id];
            return (
              <button
                key={col.id}
                type="button"
                className="tb-status-toggle"
                aria-pressed={visible}
                title={visible ? `הסתר עמודת ${col.label}` : `הצג עמודת ${col.label}`}
                onClick={() => toggleColumnHidden(col.id)}
              >
                <span className={`tb-cm tb-cm--${col.id}`} aria-hidden="true" />
                <span>{col.label}</span>
                <span className="tb-status-toggle-cnt">{grouped[col.id].length}</span>
              </button>
            );
          })}
        </div>

        {filtersOpen && (
          <div className="tb-filter-drawer" role="group" aria-label="מסנני לוח משימות">
            {isTermfleetProject &&
              (Object.keys(AREA_META) as TaskAreaId[]).map((area) => (
                <button
                  key={area}
                  type="button"
                  className="tb-filter-pill"
                  aria-pressed={areaFilter === area}
                  onClick={() => setAreaFilter((current) => (current === area ? null : area))}
                >
                  <AreaIcon area={area} />
                  <span>{AREA_META[area].label}</span>
                </button>
              ))}

            <button
              type="button"
              className="tb-filter-pill"
              aria-pressed={ownerFilter !== "all"}
              onClick={cycleOwnerFilter}
            >
              <span>{OWNER_FILTER_LABELS[ownerFilter]}</span>
            </button>

            <button
              type="button"
              className="tb-filter-pill"
              onClick={cycleSortMode}
            >
              <span>מיון: {SORT_LABELS[sortMode]}</span>
            </button>

            {hasActiveFilter && (
              <button type="button" className="tb-filter-pill" onClick={clearAllFilters}>
                <X size={13} aria-hidden="true" />
                <span>נקה סינון</span>
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div className="tb-empty-state" role="status">
            קורא את תוכנית הפרויקט…
          </div>
        ) : tasks.length === 0 ? (
          <div className="tb-empty-state">
            <AlertCircle size={20} />
            <h2>אין משימות בתוכנית של הפרויקט הזה</h2>
          </div>
        ) : whoWorksView ? (
          <WhoWorksOnWhatPanel
            projectName={projectNameFromRoot(selectedProject)}
            tasks={tasks}
          />
        ) : (
          <div className="tb-board" style={{ gridTemplateColumns: boardGridColumns }}>
            {visibleColumnDefs.map((col) => {
              const items = grouped[col.id];
              const isCollapsed = collapsedCols[col.id];
              if (isCollapsed) {
                return (
                  <section
                    key={col.id}
                    className={`tb-col tb-col--${col.id} tb-col--collapsed`}
                    aria-label={`${col.label} (מקופל)`}
                  >
                    <button
                      type="button"
                      className="tb-col-rail-btn"
                      title={`פתח עמודת ${col.label}`}
                      onClick={() => toggleColumnCollapsed(col.id)}
                    >
                      <ChevronLeft size={15} aria-hidden="true" />
                      <span className={`tb-cm tb-cm--${col.id}`} aria-hidden="true" />
                      <span className="tb-cnt">{items.length}</span>
                      <span className="tb-col-rail-title">{col.label}</span>
                    </button>
                  </section>
                );
              }
              const isExpanded = Boolean(expandedColumns[col.id]);
              const shown = isExpanded ? items : items.slice(0, INITIAL_VISIBLE_PER_COLUMN);
              const hiddenCount = items.length - shown.length;
              return (
                <section key={col.id} className={`tb-col tb-col--${col.id}`} aria-label={col.label}>
                  <header className="tb-ch">
                    <span className={`tb-cm tb-cm--${col.id}`} aria-hidden="true" />
                    <h2>{col.label}</h2>
                    <span className="tb-cnt">{items.length}</span>
                    <button
                      type="button"
                      className="tb-col-collapse-btn"
                      title={`קפל עמודת ${col.label}`}
                      aria-label={`קפל עמודת ${col.label}`}
                      onClick={() => toggleColumnCollapsed(col.id)}
                    >
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </header>
                  <div className="tb-col-body">
                    {shown.length > 0 ? (
                      <ul className="tb-cards">
                        {shown.map((task) => (
                          <TaskCard key={`${task.projectRoot}:${task.id}`} task={task} />
                        ))}
                      </ul>
                    ) : (
                      <p className="tb-empty">{col.emptyText}</p>
                    )}
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        className="tb-more"
                        onClick={() => setExpandedColumns((prev) => ({ ...prev, [col.id]: true }))}
                      >
                        עוד {hiddenCount} משימות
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
