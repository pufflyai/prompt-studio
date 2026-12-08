import { Avatar, AvatarFallback, Menu, MenuContent, MenuItem, MenuTrigger } from "@pstdio/ui-core/components";
import { ToolbarSpacer, WorkbenchIconButton, WorkbenchToolbar } from "@pstdio/ui-core/workbench";
import { ChevronsUpDown, ListCollapse, Maximize, Minimize } from "lucide-react";
import { usePaneIcons } from "./use-pane-icons";
import { type OptionalPane, paneLabels } from "./workbench-model";

interface PanelControlsProps {
  showNavigation: boolean;
  onToggleNavigation: () => void;
  visible: Record<OptionalPane, boolean>;
  onTogglePane: (pane: OptionalPane) => void;
}

const PanelControls = ({ showNavigation, onToggleNavigation, visible, onTogglePane }: PanelControlsProps) => {
  const paneIcons = usePaneIcons();
  return (
    <>
      <WorkbenchIconButton
        aria-label={showNavigation ? "Hide navigation" : "Show navigation"}
        aria-pressed={showNavigation}
        onClick={onToggleNavigation}
      >
        <ListCollapse aria-hidden="true" />
      </WorkbenchIconButton>
      {(["bottom", "side"] as const).map((pane) => {
        const Icon = paneIcons[pane];
        return (
          <WorkbenchIconButton
            key={pane}
            aria-label={`${visible[pane] ? "Hide" : "Show"} ${paneLabels[pane]} panel`}
            aria-pressed={visible[pane]}
            data-panel-toggle={pane}
            onClick={() => onTogglePane(pane)}
          >
            <Icon aria-hidden="true" />
          </WorkbenchIconButton>
        );
      })}
    </>
  );
};

export const ProjectHeader = ({
  fullscreen,
  onFullscreen,
  onOpenProject,
  ...panels
}: PanelControlsProps & { fullscreen: boolean; onFullscreen: () => void; onOpenProject: () => void }) => (
  <WorkbenchToolbar>
    {!fullscreen && (
      <Menu>
        <MenuTrigger className="pstdio-action-quiet" aria-label="Switch project">
          <Avatar aria-hidden="true">
            <AvatarFallback>PS</AvatarFallback>
          </Avatar>
          Prompt Studio <ChevronsUpDown aria-hidden="true" size={12} />
        </MenuTrigger>
        <MenuContent align="start">
          <MenuItem value="project" onSelect={onOpenProject}>
            Prompt Studio
          </MenuItem>
        </MenuContent>
      </Menu>
    )}
    <ToolbarSpacer />
    {!fullscreen && <PanelControls {...panels} />}
    <WorkbenchIconButton aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"} onClick={onFullscreen}>
      {fullscreen ? <Minimize /> : <Maximize />}
    </WorkbenchIconButton>
  </WorkbenchToolbar>
);
