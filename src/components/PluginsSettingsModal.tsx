import { SettingsModal } from "./SettingsModal";

interface PluginsSettingsModalProps {
  open: boolean;
  onClose: () => void;
  activeProjectRoot?: string | null;
  activeProjectName?: string | null;
}

export function PluginsSettingsModal(props: PluginsSettingsModalProps) {
  return <SettingsModal {...props} initialTab="addons" />;
}
