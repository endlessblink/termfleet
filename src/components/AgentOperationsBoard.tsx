import { ProjectPlansBoard } from "./ProjectPlansBoard";

export function AgentOperationsBoard() {
  return (
    <div
      style={{ width: "100%", height: "100%", minWidth: 0, minHeight: 0, overflow: "hidden" }}
      data-testid="agent-operations-board"
    >
      <ProjectPlansBoard />
    </div>
  );
}
