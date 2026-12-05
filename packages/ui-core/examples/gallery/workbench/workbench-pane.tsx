/** @jsxImportSource @emotion/react */
import { Breadcrumb, EmptyState, IconButton, ReorderableTabs, type TabDropPoint } from "@pstdio/ui-core/components";
import { Panel } from "@pstdio/ui-core/workbench";
import { ArrowLeft, ArrowRight, Folder } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { usePaneIcons } from "./use-pane-icons";
import { placementActions, ResourceIcon, ResourcesMenu } from "./workbench-chrome";
import { type Pane, paneLabels, type Resource } from "./workbench-model";
import { compactIcon, sectionHeader, spacer } from "./workbench-styles";

interface PaneProps {
  pane: Pane;
  resources: Resource[];
  open: Resource[];
  active: string | null;
  drop: boolean;
  insertionIndex?: number;
  canGoBack: boolean;
  canGoForward: boolean;
  onHistory: (step: number) => void;
  onOpen: (id: string, pane: Pane) => void;
  onClose: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onCreate: (pane: Pane) => void;
  onSelectResource: () => void;
  onDropOutside: (id: string, point: TabDropPoint) => void;
  onDragOutside: (id: string, point: TabDropPoint | null) => void;
  content: ReactNode;
  controls?: ReactNode;
}

export const WorkbenchPane = ({
  pane,
  resources,
  open,
  active,
  drop,
  insertionIndex,
  canGoBack,
  canGoForward,
  onHistory,
  onOpen,
  onClose,
  onReorder,
  onCreate,
  onSelectResource,
  onDropOutside,
  onDragOutside,
  content,
  controls,
}: PaneProps) => {
  const icons = usePaneIcons();
  const add = useRef<HTMLButtonElement>(null);
  const current = resources.find(({ id }) => id === active);
  const label = `${paneLabels[pane]} panel`;
  const tabs = open.map(({ id, title, kind }) => ({
    id,
    title,
    icon: <ResourceIcon kind={kind} />,
    content: id === active ? content : undefined,
  }));
  return (
    <Panel
      aria-label={label}
      tabRegion={pane}
      data-workbench-drop={drop || undefined}
      activeTab={active}
      header={
        pane === "main" && (
          <div css={sectionHeader}>
            <IconButton
              aria-label="Go back"
              data-variant="ghost"
              className="pstdio-action-quiet"
              css={compactIcon}
              disabled={!canGoBack}
              onClick={() => onHistory(-1)}
            >
              <ArrowLeft aria-hidden="true" />
            </IconButton>
            <IconButton
              aria-label="Go forward"
              data-variant="ghost"
              className="pstdio-action-quiet"
              css={compactIcon}
              disabled={!canGoForward}
              onClick={() => onHistory(1)}
            >
              <ArrowRight aria-hidden="true" />
            </IconButton>
            <div css={{ minInlineSize: 0, overflow: "hidden" }}>
              <Breadcrumb
                label="Page path"
                items={[
                  { label: "Default workspace", icon: <Folder aria-hidden="true" /> },
                  ...(current ? [{ label: current.title, icon: <ResourceIcon kind={current.kind} /> }] : []),
                ]}
                labelMaxWidth="var(--pstdio-breadcrumb-max-width)"
                onNavigate={onSelectResource}
              />
            </div>
            <div css={spacer} />
            {controls}
          </div>
        )
      }
    >
      <ReorderableTabs
        label={`${label} tabs`}
        tabs={tabs}
        insertionIndex={insertionIndex}
        value={active}
        onValueChange={(id) => {
          if (id) onOpen(id, pane);
        }}
        onReorder={(next) => onReorder(next.map(({ id }) => id))}
        onClose={onClose}
        focusWhenEmpty={() => add.current}
        getContextActions={(id) => placementActions(icons, pane, (destination) => onOpen(id, destination))}
        onDropOutside={onDropOutside}
        onDragOutside={onDragOutside}
        empty={<EmptyState>No open tabs</EmptyState>}
        actions={
          <ResourcesMenu pane={pane} resources={resources} onOpen={onOpen} onCreate={onCreate} triggerRef={add} />
        }
      />
    </Panel>
  );
};
