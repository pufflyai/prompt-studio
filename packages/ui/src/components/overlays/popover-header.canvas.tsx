import { Cloud, Gauge, Play } from "lucide-react";
import { CopyButton } from "../primitives/copy-button";
import { PopoverHeader } from "./popover-header";

export default { title: "UI V1/Design system/Components/Overlays/Popover header" };

export const TitledPopovers = () => (
  <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
    <PopoverHeader icon={<Cloud />} title="Prompt Studio Cloud" />
    <PopoverHeader
      icon={<Gauge />}
      title="Performance"
      actions={<CopyButton label="Copy performance snapshot" text='{"frameRate":60}' />}
    />
    <PopoverHeader icon={<Play />} title="Auto Build" />
  </div>
);
