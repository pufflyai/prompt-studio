/** @jsxImportSource @emotion/react */
import {
  Badge,
  BrowserModal,
  Button,
  IconButton,
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  StatusWidget,
  Toolbar,
  ToolbarButton,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  TreeRowMenu,
} from "@pstdio/ui-core/components";
import { Panel } from "@pstdio/ui-core/workbench";
import {
  ChevronDown,
  CircleCheck,
  FileText,
  FolderTree,
  GitBranch,
  ListTree,
  MessageSquare,
  Plus,
  Search,
  Terminal,
} from "lucide-react";
import type { ReactElement, Ref } from "react";
import { usePaneIcons } from "./use-pane-icons";
import { WorkbenchScroll } from "./workbench-content";
import { type OptionalPane, type Pane, paneLabels, panes, type Resource, type ResourceKind } from "./workbench-model";
import { compactIcon, spacer, status } from "./workbench-styles";

const resourceIcons = { note: FileText, session: MessageSquare, activity: ListTree, output: Terminal };

export const ResourceIcon = ({ kind }: { kind: ResourceKind }) => {
  const Icon = resourceIcons[kind];
  return <Icon data-pstdio-icon="base" aria-hidden="true" />;
};

export const placementActions = (
  paneIcons: ReturnType<typeof usePaneIcons>,
  pane: Pane,
  move: (target: Pane) => void,
) =>
  panes
    .filter((target) => target !== pane)
    .map((target) => ({
      label: `Move to ${paneLabels[target]} panel`,
      icon: paneIcons[target],
      run: () => move(target),
    }));

const Quiet = ({ label, children }: { label: string; children: ReactElement }) => (
  <IconButtonTooltip label={label}>{children}</IconButtonTooltip>
);

export const ReleaseActionBar = ({
  horizontal,
  onBrowse,
  onOpen,
  navigationOpen,
  onNavigation,
}: {
  horizontal: boolean;
  onBrowse: () => void;
  onOpen: (resource: string, pane: Pane) => void;
  navigationOpen: boolean;
  onNavigation: () => void;
}) => (
  <Toolbar
    aria-label="Default workspace actions"
    orientation={horizontal ? "horizontal" : "vertical"}
    css={{
      height: "100%",
      width: "100%",
      boxSizing: "border-box",
      flexDirection: horizontal ? "row" : "column",
      justifyContent: "start",
      alignItems: "center",
      gap: "var(--pstdio-space-xs)",
      padding: "var(--pstdio-space-md)",
      background: "transparent",
      border: 0,
      boxShadow: "none",
      "& button": {
        flex: "none",
        width: 32,
        height: 32,
        padding: 0,
        border: 0,
        background: "transparent",
        color: "var(--ui-muted-foreground)",
      },
      "& button:is(:hover, :focus-visible, [aria-pressed=true])": {
        background: "var(--pstdio-surface-selected)",
        color: "var(--ui-foreground)",
      },
      "& svg": { width: 16, height: 16 },
    }}
  >
    <Quiet label="Project resources">
      <ToolbarButton aria-pressed={navigationOpen} onClick={onNavigation}>
        <FolderTree />
      </ToolbarButton>
    </Quiet>
    <Quiet label="Browse resources">
      <ToolbarButton aria-keyshortcuts="Control+k Meta+k" onClick={onBrowse}>
        <Search />
      </ToolbarButton>
    </Quiet>
    <Quiet label="Review activity">
      <ToolbarButton onClick={() => onOpen("activity", "main")}>
        <ListTree />
      </ToolbarButton>
    </Quiet>
    <Quiet label="Validation output">
      <ToolbarButton onClick={() => onOpen("output", "bottom")}>
        <Terminal />
      </ToolbarButton>
    </Quiet>
  </Toolbar>
);

interface PanelControlsProps {
  showNavigation: boolean;
  onToggleNavigation: () => void;
  visible: Record<OptionalPane, boolean>;
  onTogglePane: (pane: OptionalPane) => void;
}

export const PanelControls = ({ showNavigation, onToggleNavigation, visible, onTogglePane }: PanelControlsProps) => {
  const paneIcons = usePaneIcons();
  const Navigation = paneIcons.navigation;
  return (
    <>
      <IconButton
        aria-label={showNavigation ? "Hide navigation" : "Show navigation"}
        aria-pressed={showNavigation}
        className="pstdio-action-quiet"
        css={compactIcon}
        onClick={onToggleNavigation}
      >
        <Navigation aria-hidden="true" />
      </IconButton>
      {(["side", "bottom"] as const).map((pane) => {
        const Icon = paneIcons[pane];
        return (
          <IconButton
            key={pane}
            aria-label={`${visible[pane] ? "Hide" : "Show"} ${paneLabels[pane]} panel`}
            aria-pressed={visible[pane]}
            data-panel-toggle={pane}
            className="pstdio-action-quiet"
            css={compactIcon}
            onClick={() => onTogglePane(pane)}
          >
            <Icon aria-hidden="true" />
          </IconButton>
        );
      })}
    </>
  );
};

export const ResourcesMenu = ({
  pane,
  resources,
  onOpen,
  onCreate,
  triggerRef,
}: {
  pane: Pane;
  resources: Resource[];
  onOpen: (id: string, pane: Pane) => void;
  onCreate: (pane: Pane) => void;
  triggerRef: Ref<HTMLButtonElement>;
}) => (
  <Menu>
    <Quiet label={`Add tab to ${paneLabels[pane]} panel`}>
      <MenuTrigger ref={triggerRef} className="pstdio-action-quiet" css={compactIcon}>
        <Plus aria-hidden="true" />
      </MenuTrigger>
    </Quiet>
    <MenuContent align="end">
      <MenuItem value="new-note" onSelect={() => onCreate(pane)}>
        <MenuItemIcon>
          <Plus aria-hidden="true" />
        </MenuItemIcon>
        New note
      </MenuItem>
      {resources.map((resource) => (
        <MenuItem key={resource.id} value={resource.id} onSelect={() => onOpen(resource.id, pane)}>
          <MenuItemIcon>
            <ResourceIcon kind={resource.kind} />
          </MenuItemIcon>
          {resource.title}
        </MenuItem>
      ))}
    </MenuContent>
  </Menu>
);

export const ResourceBrowser = ({
  resources,
  open,
  onOpenChange,
  onSelect,
}: {
  resources: Resource[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
}) => (
  <BrowserModal
    title="Browse resources"
    open={open}
    onOpenChange={onOpenChange}
    searchLabel="Search resources"
    groups={[
      {
        label: "Default workspace",
        items: resources.map(({ id, title, kind }) => ({ id, label: title, icon: <ResourceIcon kind={kind} /> })),
      },
    ]}
    onSelect={({ id }) => onSelect(id)}
  />
);

export const ResourceTree = ({
  resources,
  active,
  expanded,
  onExpandedChange,
  onOpen,
}: {
  resources: Resource[];
  active: string | null;
  expanded: string[];
  onExpandedChange: (expanded: string[]) => void;
  onOpen: (id: string, pane: Pane) => void;
}) => {
  const paneIcons = usePaneIcons();
  const groups = [
    { value: "notes", label: "Notes", children: resources.filter(({ kind }) => kind === "note") },
    { value: "review", label: "Review", children: resources.filter(({ kind }) => kind !== "note") },
  ];
  return (
    <Panel navigation aria-label="Project navigation">
      <WorkbenchScroll label="Project resources">
        <Tree
          aria-label="Workspace resources"
          className="pstdio-tree"
          items={groups.map(({ value, label, children }) => ({
            value,
            label,
            children: children.map(({ id, title }) => ({ value: id, label: title })),
          }))}
          value={active}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          onValueChange={(id) => {
            if (id && resources.some((resource) => resource.id === id)) onOpen(id, "main");
          }}
        >
          {groups.map(({ value, label, children }) => (
            <TreeItem key={value} value={value} aria-label={label}>
              <TreeItemLabel>
                <TreeItemIndicator>
                  <ChevronDown data-pstdio-icon="base" aria-hidden="true" />
                </TreeItemIndicator>
                <span>{label}</span>
                <Badge tone="outline">{children.length}</Badge>
              </TreeItemLabel>
              <TreeGroup>
                {children.map((resource) => (
                  <TreeRowMenu
                    key={resource.id}
                    render={
                      <TreeItem
                        value={resource.id}
                        aria-label={resource.title}
                        aria-keyshortcuts="Shift+F10 ContextMenu"
                      />
                    }
                    actions={panes.map((pane) => ({
                      label: `Open in ${paneLabels[pane]} panel`,
                      icon: paneIcons[pane],
                      run: () => onOpen(resource.id, pane),
                    }))}
                  >
                    <TreeItemLabel>
                      <ResourceIcon kind={resource.kind} />
                      <span>{resource.title}</span>
                    </TreeItemLabel>
                  </TreeRowMenu>
                ))}
              </TreeGroup>
            </TreeItem>
          ))}
        </Tree>
      </WorkbenchScroll>
    </Panel>
  );
};

export const WorkbenchStatus = ({ hasResults, onOpenOutput }: { hasResults: boolean; onOpenOutput: () => void }) => (
  <footer css={status}>
    <GitBranch aria-hidden="true" />
    <span>release/ui-core</span>
    <div css={spacer} />
    <StatusWidget
      label="Validation"
      value={hasResults ? "Checks passed" : "No results"}
      icon={CircleCheck}
      description="Validation results for this preview workspace."
      tone={hasResults ? "success" : "info"}
    >
      <Button data-variant="ghost" onClick={onOpenOutput}>
        Show output
      </Button>
    </StatusWidget>
  </footer>
);
