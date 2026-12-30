import { SettingsView } from "../../ui/settings-view";
import { PreviewMemories } from "./supervisor-preview";

export default { title: "Proposals/PS-1758 Supervisor memory times", fullscreen: true };

const t = (_: string, fallback?: string) => fallback ?? "";

export function Memories() {
  return <SettingsView t={t} section="memory" memory={<PreviewMemories t={t} />} />;
}
