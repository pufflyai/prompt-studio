import {
  Badge,
  BrowserModal,
  Button,
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  NavigationTree,
} from "@pstdio/ui-core/components";
import { StatusWidgetStrip, ToolbarSpacer, WorkbenchStatusBar } from "@pstdio/ui-core/workbench";
import {
  CircleCheck,
  FileText,
  GitBranch,
  ListTree,
  MessageSquare,
  Monitor,
  Plus,
  Terminal,
  WifiOff,
} from "lucide-react";
import { type ReactElement, type Ref, useState } from "react";
import { usePaneIcons } from "./use-pane-icons";
import { type Pane, paneLabels, panes, type Resource, type ResourceKind } from "./workbench-model";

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

export const ResourcesMenu = ({
  pane,
  onBrowseNotes,
  onCreate,
  triggerRef,
}: {
  pane: Pane;
  onBrowseNotes: () => void;
  onCreate: (pane: Pane) => void;
  triggerRef: Ref<HTMLButtonElement>;
}) => (
  <Menu>
    <Quiet label={`Add tab to ${paneLabels[pane]} panel`}>
      <MenuTrigger ref={triggerRef} className="pstdio-action-quiet" data-size="xs">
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
      <MenuItem value="open-note" onSelect={() => requestAnimationFrame(onBrowseNotes)}>
        <MenuItemIcon>
          <ResourceIcon kind="note" />
        </MenuItemIcon>
        Open note
      </MenuItem>
    </MenuContent>
  </Menu>
);

export type WorkbenchBrowser = { kind: "resources" } | { kind: "notes"; pane: Pane } | { kind: "help" } | null;

export const WorkbenchBrowsers = ({
  browser,
  resources,
  onChange,
  onSelect,
}: {
  browser: WorkbenchBrowser;
  resources: Resource[];
  onChange: (browser: WorkbenchBrowser) => void;
  onSelect: (id: string, pane?: Pane) => void;
}) => {
  const notesOnly = browser?.kind === "notes";
  const entries = notesOnly ? resources.filter(({ kind }) => kind === "note") : resources;
  return (
    <>
      <BrowserModal
        title={notesOnly ? "Open note" : "Browse resources"}
        open={notesOnly || browser?.kind === "resources"}
        onOpenChange={(open) => !open && onChange(null)}
        searchLabel={notesOnly ? "Search notes" : "Search resources"}
        groups={[
          {
            label: "Default workspace",
            items: entries.map(({ id, title, kind }) => ({ id, label: title, icon: <ResourceIcon kind={kind} /> })),
          },
        ]}
        onSelect={({ id }) => onSelect(id, notesOnly ? browser.pane : undefined)}
      />
      <BrowserModal
        title="Help"
        open={browser?.kind === "help"}
        onOpenChange={(open) => !open && onChange(null)}
        searchLabel="Filter help options"
        groups={[{ label: "Project", items: [{ id: "search", label: "Search project resources (⌘/Ctrl K)" }] }]}
        onSelect={() => requestAnimationFrame(() => onChange({ kind: "resources" }))}
      />
    </>
  );
};

export const ResourceTree = ({
  resources,
  active,
  expanded,
  onExpandedChange,
  onOpen,
  onPreview,
  onOpenTab,
}: {
  resources: Resource[];
  active: string | null;
  expanded: string[];
  onExpandedChange: (expanded: string[]) => void;
  onPreview: (id: string, pane: Pane) => void;
  onOpenTab: (id: string) => void;
  onOpen: (id: string, pane: Pane) => void;
}) => {
  const paneIcons = usePaneIcons();
  const groups = [
    { value: "notes", label: "Notes", resources: resources.filter(({ kind }) => kind === "note") },
    { value: "review", label: "Review", resources: resources.filter(({ kind }) => kind !== "note") },
  ];
  return (
    <NavigationTree
      label="Workspace resources"
      value={active}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      onSelect={(id) => {
        if (resources.some((resource) => resource.id === id)) onPreview(id, "main");
      }}
      reorderable
      items={groups.map(({ value, label, resources: entries }) => ({
        value,
        label,
        trailing: <Badge tone="outline">{entries.length}</Badge>,
        children: entries.map((resource) => ({
          value: resource.id,
          label: resource.title,
          icon: <ResourceIcon kind={resource.kind} />,
          actions: [
            ...panes.map((pane) => ({
              label: `Open in ${paneLabels[pane]} panel`,
              icon: paneIcons[pane],
              run: () => onOpen(resource.id, pane),
            })),
            { label: "Open as Main tab", icon: Plus, run: () => onOpenTab(resource.id) },
          ],
        })),
      }))}
    />
  );
};

export const WorkbenchStatus = () => {
  const [connected, setConnected] = useState(true);
  return (
    <WorkbenchStatusBar>
      <ToolbarSpacer />
      <StatusWidgetStrip
        widgets={[
          {
            id: "branch",
            label: "Branch",
            value: "main",
            icon: GitBranch,
            tone: "info",
            description: "Current preview branch.",
          },
          {
            id: "checks",
            label: "Checks",
            value: "3 passed",
            icon: CircleCheck,
            tone: "success",
            description: "Package build, Canvas previews, and browser validation passed.",
          },
          {
            id: "connection",
            label: "Workspace",
            value: connected ? "Local" : "Offline",
            icon: connected ? Monitor : WifiOff,
            tone: connected ? "success" : "warning",
            description: connected
              ? "The preview is using the local workspace."
              : "The preview workspace is disconnected.",
            children: (
              <Button onClick={() => setConnected((current) => !current)}>
                {connected ? "Disconnect preview" : "Reconnect preview"}
              </Button>
            ),
          },
        ]}
      />
    </WorkbenchStatusBar>
  );
};
