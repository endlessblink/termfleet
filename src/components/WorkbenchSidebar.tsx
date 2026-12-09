import { useEffect, useState } from "react";
import type { Tab } from "../lib/types";
import { useWorkspaceStore } from "../stores/workspace";
import { FileExplorer } from "./FileExplorer";
import { styles } from "./workbenchSidebarStyles";
import { SidebarRail } from "./WorkbenchSidebarRail";
import { TerminalContextMenu, ProjectContextMenu } from "./WorkbenchSidebarMenus";
import { SessionsPanel } from "./WorkbenchSidebarSessions";
import { MapPanel } from "./WorkbenchSidebarMap";

export function WorkbenchSidebar() {
  const ui = useWorkspaceStore((state) => state.workspaceUiState);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const operationsCollapsed = ui.workspaceMode === "factory" || ui.primarySidebarCollapsed;
  const filesCollapsed = ui.fileExplorerCollapsed;
  const [openFolderRequest, setOpenFolderRequest] = useState(0);
  const [terminalMenu, setTerminalMenu] = useState<{
    tab: Tab;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    const openProjectFolder = () => {
      updateUi({ fileExplorerCollapsed: false });
      setOpenFolderRequest((request) => request + 1);
    };
    window.addEventListener("workspace:open-project-folder", openProjectFolder);
    return () => window.removeEventListener("workspace:open-project-folder", openProjectFolder);
  }, [updateUi]);
  const [projectMenu, setProjectMenu] = useState<{
    id: string;
    name: string;
    emoji?: string;
    x: number;
    y: number;
  } | null>(null);

  const openTerminalMenu = (event: React.MouseEvent, tab: Tab) => {
    event.preventDefault();
    event.stopPropagation();
    setTerminalMenu({ tab, x: event.clientX, y: event.clientY });
  };

  const openProjectMenu = (
    event: React.MouseEvent,
    project: { id: string; name: string; emoji?: string },
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setProjectMenu({
      id: project.id,
      name: project.name,
      emoji: project.emoji,
      x: event.clientX,
      y: event.clientY,
    });
  };

  if (operationsCollapsed && filesCollapsed) {
    return (
      <aside
        style={{ ...styles.shell, ...styles.collapsed }}
        aria-label="Workspace sidebar"
      >
        <SidebarRail collapsed />
      </aside>
    );
  }

  return (
    <aside style={styles.shell} aria-label="Workspace sidebar">
      <SidebarRail collapsed={operationsCollapsed} />
      {/* One side panel at a time: Files replaces the list instead of stacking beside it. */}
      {!operationsCollapsed && filesCollapsed && (
        <div
          style={{ ...styles.panel, ...styles.operationsPanel }}
          aria-label="Operations panel"
        >
          <div
            style={{
              display: ui.primarySidebarPanel === "sessions" ? undefined : "none",
            }}
          >
            <SessionsPanel
              onOpenTerminalMenu={openTerminalMenu}
              onOpenProjectMenu={openProjectMenu}
            />
          </div>
          {ui.primarySidebarPanel === "map" && (
            <MapPanel
              onOpenTerminalMenu={openTerminalMenu}
              onOpenProjectMenu={openProjectMenu}
            />
          )}
        </div>
      )}
      {!filesCollapsed && (
        <div style={styles.filePanel} aria-label="Files panel">
          <FileExplorer openFolderRequest={openFolderRequest} />
        </div>
      )}
      {terminalMenu && (
        <TerminalContextMenu
          tab={terminalMenu.tab}
          x={terminalMenu.x}
          y={terminalMenu.y}
          onClose={() => setTerminalMenu(null)}
        />
      )}
      {projectMenu && (
        <ProjectContextMenu
          id={projectMenu.id}
          name={projectMenu.name}
          emoji={projectMenu.emoji}
          x={projectMenu.x}
          y={projectMenu.y}
          onClose={() => setProjectMenu(null)}
        />
      )}
    </aside>
  );
}

