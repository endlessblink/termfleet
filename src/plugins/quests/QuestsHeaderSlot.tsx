import { GamificationPanel } from "../../components/GamificationPanel";
import { useWorkspaceStore } from "../../stores/workspace";

export default function QuestsHeaderSlot() {
  const workstreamQuestEnabled = useWorkspaceStore(
    (state) => state.workspaceUiState.workstreamQuestEnabled,
  );
  if (!workstreamQuestEnabled) return null;
  return <GamificationPanel />;
}
