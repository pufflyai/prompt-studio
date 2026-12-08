import { Breadcrumb, EmptyState, ReorderableTabs, type TabDropPoint } from "@pstdio/ui-core/components";
import { type PageHistory, Panel, WorkbenchPageContent, WorkbenchPageHeader } from "@pstdio/ui-core/workbench";
import { Folder, Pin, PinOff, Plus, RotateCcw, X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { usePaneIcons } from "./use-pane-icons";
import { placementActions, ResourceIcon, ResourcesMenu } from "./workbench-chrome";
import { type Pane, paneLabels, type Resource } from "./workbench-model";

interface PaneProps extends PageHistory {
  pane: Pane;
  resources: Resource[];
  open: Resource[];
  active: string | null;
  preview?: string;
  onTogglePin: (id: string) => void;
  onReopen?: () => void;
  incoming?: Resource;
  incomingIndex?: number;
  outgoingId?: string;
  onOpen: (id: string, pane: Pane) => void;
  onAddTab: (id: string) => void;
  onClose: (id: string) => void;
  onReorder: (ids: string[], moved: string) => void;
  onCreate: (pane: Pane) => void;
  onBrowseNotes: () => void;
  onSelectResource: () => void;
  onDropOutside: (id: string, point: TabDropPoint) => void;
  onDragOutside: (id: string, point: TabDropPoint | null) => void;
  content: ReactNode;
}

export const WorkbenchPane = ({
  pane,
  resources,
  open,
  active,
  preview,
  onTogglePin,
  onReopen,
  incoming,
  incomingIndex,
  outgoingId,
  canGoBack,
  canGoForward,
  onHistory,
  onOpen,
  onAddTab,
  onClose,
  onReorder,
  onCreate,
  onBrowseNotes,
  onSelectResource,
  onDropOutside,
  onDragOutside,
  content,
}: PaneProps) => {
  const icons = usePaneIcons();
  const add = useRef<HTMLButtonElement>(null);
  const current = resources.find(({ id }) => id === active);
  const standalone = pane === "main" && open.length === 0 && current;
  const label = `${paneLabels[pane]} panel`;
  const tabs = (standalone && incoming ? [standalone] : open).map(({ id, title, kind }) => ({
    id,
    title,
    preview: id === preview,
    icon: <ResourceIcon kind={kind} />,
    content: id === active ? content : undefined,
  }));
  const moveActions = (id: string) => placementActions(icons, pane, (destination) => onOpen(id, destination));
  const tabActions = (id: string) => [
    {
      label: id === preview ? "Pin tab" : "Unpin tab",
      icon: id === preview ? Pin : PinOff,
      run: () => onTogglePin(id),
    },
    ...moveActions(id),
    { label: "Close tab", icon: X, run: () => onClose(id) },
    ...(onReopen ? [{ label: "Reopen closed tab", icon: RotateCcw, run: onReopen }] : []),
  ];
  return (
    <Panel
      aria-label={label}
      tabRegion={pane}
      activeTab={active}
      header={
        pane === "main" && (
          <WorkbenchPageHeader canGoBack={canGoBack} canGoForward={canGoForward} onHistory={onHistory}>
            <Breadcrumb
              label="Page path"
              items={[
                { label: current?.kind === "session" ? "Sessions" : "Notes", icon: <Folder aria-hidden="true" /> },
                ...(current ? [{ label: current.title, icon: <ResourceIcon kind={current.kind} /> }] : []),
              ]}
              labelMaxWidth="var(--pstdio-breadcrumb-max-width)"
              onNavigate={onSelectResource}
              actions={
                current && {
                  label: `Actions for ${current.title}`,
                  items: standalone
                    ? [
                        { label: "Open as Main tab", icon: Plus, run: () => onAddTab(current.id) },
                        ...moveActions(current.id),
                      ]
                    : tabActions(current.id),
                }
              }
            />
          </WorkbenchPageHeader>
        )
      }
    >
      {standalone && !incoming ? (
        <WorkbenchPageContent>{content}</WorkbenchPageContent>
      ) : (
        <ReorderableTabs
          label={`${label} tabs`}
          tabs={tabs}
          incoming={
            incoming && {
              tab: { ...incoming, icon: <ResourceIcon kind={incoming.kind} /> },
              index: incomingIndex === 0 && preview ? 1 : incomingIndex,
            }
          }
          outgoingId={outgoingId}
          value={active}
          onValueChange={(id) => {
            if (id) onOpen(id, pane);
          }}
          onReorder={(next, moved) =>
            onReorder(
              next.map(({ id }) => id),
              moved,
            )
          }
          onClose={onClose}
          focusWhenEmpty={() => add.current}
          getContextActions={tabActions}
          onDropOutside={onDropOutside}
          onDragOutside={onDragOutside}
          empty={<EmptyState>No open tabs</EmptyState>}
          actions={<ResourcesMenu pane={pane} onBrowseNotes={onBrowseNotes} onCreate={onCreate} triggerRef={add} />}
        />
      )}
    </Panel>
  );
};
