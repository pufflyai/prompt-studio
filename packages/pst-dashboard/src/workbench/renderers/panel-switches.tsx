import { IconButton } from "@chakra-ui/react";
import { PANEL_HEADER_CONTROL_SIZE, Tooltip } from "@pstdio/ui";
import { createPortal } from "react-dom";
import { useControlSlot } from "../shell/header/control-slot";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchTranslation } from "../use-workbench-translation";
import type { ResolvedViewPanel } from "./view-panel";

export interface PanelSwitchesProps {
  panels: ResolvedViewPanel[];
  open: ResolvedViewPanel["child"][];
  onToggle(child: ResolvedViewPanel["child"]): void;
}

// A Panel opens beside the body, so its switch sits at that end of the row.
export const PanelSwitches = ({ panels, open, onToggle }: PanelSwitchesProps) =>
  panels.map(({ child, label, icon }, index) => (
    <Tooltip key={child.id} content={label}>
      <IconButton
        size="xs"
        variant={open.includes(child) ? "subtle" : "ghost"}
        aria-label={label}
        aria-expanded={open.includes(child)}
        ms={child.side === "right" && index === 0 ? "auto" : undefined}
        onClick={() => onToggle(child)}
      >
        <WorkbenchIcon name={icon ?? (child.side === "left" ? "PanelLeft" : "PanelRight")} />
      </IconButton>
    </Tooltip>
  ));

// Only Main owns the app header. A file view opened elsewhere keeps its own switch.
export const FileTreeSwitch = ({
  panel,
  main,
  open,
  onToggle,
}: {
  panel: ResolvedViewPanel;
  main: boolean;
  open: boolean;
  onToggle: PanelSwitchesProps["onToggle"];
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const slot = useControlSlot("file-tree-toggle");
  const label = translate(open ? "closeNamed" : "openNamed", { name: panel.label });
  const button = (
    <Tooltip content={label}>
      <IconButton
        size={PANEL_HEADER_CONTROL_SIZE}
        variant="ghost"
        aria-label={label}
        aria-expanded={open}
        onClick={() => onToggle(panel.child)}
      >
        <WorkbenchIcon name={open ? "PanelLeftClose" : "PanelLeftOpen"} size={14} />
      </IconButton>
    </Tooltip>
  );
  return main && slot ? createPortal(button, slot) : button;
};
