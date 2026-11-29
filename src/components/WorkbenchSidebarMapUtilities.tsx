import {
ArrowSquareOut,
CaretDown,
CaretRight,
ClipboardText,
Note
} from "@phosphor-icons/react";
import {
formatLocalServiceBrief,
type LocalServiceSummary
} from "../lib/localServices";
import type {
CanvasNode
} from "../lib/types";
import './MapUtilities.css';
import {
localServiceHostText,
localServiceStatusText
} from "./workbenchSidebarHelpers";
import { styles } from "./workbenchSidebarStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).

import type { WorkspaceMode } from "../lib/types";

interface MapSummaryFacet {
  label: string;
  count: number;
}

interface MapSummary {
  headline: string;
  workspaces: MapSummaryFacet[];
  roles: MapSummaryFacet[];
  branches: MapSummaryFacet[];
  services: MapSummaryFacet[];
}

export function WorkbenchSidebarMapScopeSummary({
  mapSummary,
  scopeCollapsed,
  onToggleScope,
}: {
  mapSummary: MapSummary;
  scopeCollapsed: boolean;
  onToggleScope: () => void;
}) {
  return (
          <div
            style={styles.utilityPanel}
            className="map-utility-panel"
            data-testid="map-workspace-summary"
            aria-label="Map workspace grouping summary"
            title={mapSummary.headline}
          >
            <div className="map-utility-header" style={styles.compactUtilityHeader}>
              <span>Scope</span>
              <span className="map-utility-meta" style={styles.compactUtilityMeta}>
                {mapSummary.headline}
              </span>
              <button
                type="button"
                style={styles.compactToggle}
                data-testid="map-workspace-summary-toggle"
                aria-expanded={!scopeCollapsed}
                aria-controls="map-workspace-summary-content"
                aria-label={
                  scopeCollapsed
                    ? "Show map scope summary"
                    : "Hide map scope summary"
                }
                onClick={onToggleScope}
              >
                {scopeCollapsed ? <CaretRight size={12} /> : <CaretDown size={12} />}
              </button>
            </div>
            {!scopeCollapsed && (
              <div id="map-workspace-summary-content" className="map-utility-content">
                <div style={styles.agentLaneStats}>
                  <span
                    style={styles.agentLaneChip}
                    data-testid="map-workspace-group-count"
                  >
                    {mapSummary.workspaces.length} workspace
                    {mapSummary.workspaces.length === 1 ? "" : "s"}
                  </span>
                  <span style={styles.agentLaneChip}>
                    {mapSummary.roles.length} role
                    {mapSummary.roles.length === 1 ? "" : "s"}
                  </span>
                  <span style={styles.agentLaneChip}>
                    {mapSummary.branches.length} branch
                    {mapSummary.branches.length === 1 ? "" : "es"}
                  </span>
                  <span style={styles.agentLaneChip}>
                    {mapSummary.services.length} service
                    {mapSummary.services.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div
                  style={{ ...styles.agentLaneStats, display: "none" }}
                  aria-label="Map workspace groups"
                >
                  {mapSummary.workspaces.slice(0, 4).map((workspace) => (
                    <div
                      key={workspace.label}
                      style={{ ...styles.agentLaneItem, cursor: "default" }}
                      data-testid="map-workspace-group"
                      title={`${workspace.label}: ${workspace.count} node${workspace.count === 1 ? "" : "s"}`}
                    >
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {workspace.label}
                      </span>
                      <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                        {workspace.count} node{workspace.count === 1 ? "" : "s"}
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  style={styles.agentLaneStats}
                  data-testid="map-workspace-summary-facets"
                >
                  {mapSummary.branches.slice(0, 3).map((branch) => (
                    <span
                      key={`branch-${branch.label}`}
                      style={styles.agentLaneChip}
                    >
                      {branch.label} · {branch.count}
                    </span>
                  ))}
                  {mapSummary.roles.slice(0, 3).map((role) => (
                    <span
                      key={`role-${role.label}`}
                      style={styles.agentLaneChip}
                    >
                      {role.label} · {role.count}
                    </span>
                  ))}
                  {mapSummary.services.slice(0, 2).map((service) => (
                    <span
                      key={`service-${service.label}`}
                      style={styles.agentLaneChip}
                    >
                      {service.label} · {service.count}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
  );
}

export function WorkbenchSidebarMapLocalServices({
  localServices,
  canvasNodes,
  servicesCollapsed,
  onToggleServices,
  serviceActionStatus,
  setActiveTab,
  setWorkspaceMode,
  focusCanvasNode,
  copyServiceText,
  openServiceOnMap,
}: {
  localServices: LocalServiceSummary[];
  canvasNodes: CanvasNode[];
  servicesCollapsed: boolean;
  onToggleServices: () => void;
  serviceActionStatus: string;
  setActiveTab: (tabId: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  focusCanvasNode: (node: CanvasNode) => void;
  copyServiceText: (text: string, label: string) => Promise<void>;
  openServiceOnMap: (service: LocalServiceSummary) => void;
}) {
  return (
          <div
            style={{ ...styles.servicePanel, order: 2 }}
            className="map-utility-panel"
            data-testid="map-local-services"
            aria-label="Local services"
            title={`${localServices.length} local service${localServices.length === 1 ? "" : "s"}`}
          >
            <div className="map-utility-header" style={styles.compactUtilityHeader}>
              <span>Services</span>
              <span className="map-utility-meta" style={styles.compactUtilityMeta}>
                {localServices.length} detected
              </span>
              <button
                type="button"
                style={styles.compactToggle}
                data-testid="map-local-services-toggle"
                aria-expanded={!servicesCollapsed}
                aria-controls="map-local-services-content"
                aria-label={
                  servicesCollapsed
                    ? "Show local services"
                    : "Hide local services"
                }
                onClick={onToggleServices}
              >
                {servicesCollapsed ? "Show" : "Hide"}
              </button>
            </div>
            {!servicesCollapsed && (
              <div id="map-local-services-content" className="map-utility-content">
                <div
                  style={styles.serviceActionStatus}
                  data-testid="map-local-service-action-status"
                >
                  {serviceActionStatus || "Ready"}
                </div>
                <div style={styles.agentLaneList}>
                  {localServices.slice(0, 3).map((service) => {
                    const focusNode =
                      canvasNodes.find(
                        (node) => node.id === service.previewNodeId,
                      ) ??
                      canvasNodes.find(
                        (node) => node.id === service.terminalNodeId,
                      ) ??
                      canvasNodes.find(
                        (node) => node.terminalTabId === service.ownerTabId,
                      );
                    return (
                      <div
                        key={service.id}
                        style={styles.serviceRow}
                        className="map-service-row"
                        data-testid="map-local-service-row"
                        title={`Focus ${service.url}`}
                        onClick={() => {
                          if (service.ownerTabId)
                            setActiveTab(service.ownerTabId);
                          setWorkspaceMode("canvas");
                          if (focusNode) focusCanvasNode(focusNode);
                        }}
                      >
                        <span style={{ minWidth: 0, display: "block" }}>
                          <span style={styles.serviceTitleRow}>
                            <span style={styles.serviceHost}>
                              {localServiceHostText(service)}
                            </span>
                            <span style={styles.servicePort}>
                              :{service.port}
                            </span>
                          </span>
                          <span style={styles.serviceMetaLine}>
                            {localServiceStatusText(service)} ·{" "}
                            {service.ownerTitle}
                          </span>
                        </span>
                        <span className="map-service-actions" style={styles.serviceActions}>
                          <button
                            type="button"
                            style={styles.serviceActionButton}
                            title={`Copy ${service.url}`}
                            aria-label={`Copy ${service.url}`}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              void copyServiceText(service.url, "URL");
                            }}
                          >
                            <ClipboardText size={13} />
                          </button>
                          <button
                            type="button"
                            style={styles.serviceActionButton}
                            title={`Copy logs for ${service.url}`}
                            aria-label={`Copy logs for ${service.url}`}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              void copyServiceText(
                                formatLocalServiceBrief(service),
                                "Logs",
                              );
                            }}
                          >
                            <Note size={13} />
                          </button>
                          <button
                            type="button"
                            style={styles.serviceActionButton}
                            title={`Open ${service.url} on map`}
                            aria-label={`Open ${service.url} on map`}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              openServiceOnMap(service);
                            }}
                          >
                            <ArrowSquareOut size={13} />
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
  );
}
