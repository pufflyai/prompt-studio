import { SettingsMenu, type SettingsMenuField } from "@pstdio/ui-core/components";
import {
  type DockPosition,
  type PageHistory,
  Panel,
  WorkbenchDocument,
  WorkbenchPageHeader,
} from "@pstdio/ui-core/workbench";
import type { OptionalPane } from "./workbench-model";

const sidePositions = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "floating", label: "Floating" },
] as const;

interface ProjectSettingsProps extends PageHistory {
  navigationOpen: boolean;
  onNavigationChange: (open: boolean) => void;
  visible: Record<OptionalPane, boolean>;
  onPanelVisibilityChange: (pane: OptionalPane, open: boolean) => void;
  sidePosition: DockPosition;
  onSidePositionChange: (position: DockPosition) => void;
}

export const ProjectSettings = (props: ProjectSettingsProps) => {
  const {
    canGoBack,
    canGoForward,
    onHistory,
    navigationOpen,
    onNavigationChange,
    visible,
    onPanelVisibilityChange,
    sidePosition,
    onSidePositionChange,
  } = props;
  const panels: SettingsMenuField[] = [
    {
      id: "navigation",
      type: "boolean",
      label: "Show project navigation",
      description: "Keep project pages and resources within reach.",
      value: navigationOpen,
      onChange: onNavigationChange,
    },
    {
      id: "side",
      type: "boolean",
      label: "Show Side panel",
      description: "Keep a conversation or document open beside the main page.",
      value: visible.side,
      onChange: (open) => onPanelVisibilityChange("side", open),
    },
    {
      id: "side-position",
      type: "selection",
      label: "Side panel position",
      description: "Choose an edge or float the panel over the workspace.",
      value: sidePosition,
      options: sidePositions,
      onChange: (value) => {
        const option = sidePositions.find((position) => position.value === value);
        if (option) onSidePositionChange(option.value);
      },
    },
    {
      id: "bottom",
      type: "boolean",
      label: "Show Bottom panel",
      description: "Keep validation output visible while you work.",
      value: visible.bottom,
      onChange: (open) => onPanelVisibilityChange("bottom", open),
    },
  ];

  return (
    <Panel
      aria-label="Main panel"
      tabRegion="main"
      header={<WorkbenchPageHeader {...{ canGoBack, canGoForward, onHistory }}>Settings</WorkbenchPageHeader>}
    >
      <WorkbenchDocument label="Settings content">
        <SettingsMenu
          title="Settings"
          description="Manage the layout of this workspace."
          groups={[{ id: "layout", title: "Workspace layout", fields: panels }]}
        />
      </WorkbenchDocument>
    </Panel>
  );
};
