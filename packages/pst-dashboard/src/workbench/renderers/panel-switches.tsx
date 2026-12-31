import { IconButton } from "@chakra-ui/react";
import { PANEL_HEADER_CONTROL_SIZE, Tooltip } from "@pstdio/ui";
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

export const FileTreeSwitch = ({
  panel,
  open,
  onToggle,
}: {
  panel: ResolvedViewPanel;
  open: boolean;
  onToggle: PanelSwitchesProps["onToggle"];
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const label = translate(open ? "closeNamed" : "openNamed", { name: panel.label });
  return (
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
};
