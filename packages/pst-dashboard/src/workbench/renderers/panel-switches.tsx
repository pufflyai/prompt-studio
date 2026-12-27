import { IconButton } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { WorkbenchIcon } from "../shell/shared/icon";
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
