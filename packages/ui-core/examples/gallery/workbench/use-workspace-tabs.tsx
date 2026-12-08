import type { TabDropPoint } from "@pstdio/ui-core/components";
import {
  type DockPosition,
  type WorkbenchTabDestination,
  WorkbenchViewOutlet,
  workbenchTabDestination,
} from "@pstdio/ui-core/workbench";
import { type Dispatch, type RefObject, type SetStateAction, useRef, useState } from "react";
import { useMovedTabFocus } from "./use-moved-tab-focus";
import {
  closeResource,
  type OptionalPane,
  openResource,
  openResourceAsMainTab,
  type Pane,
  panes,
  type Resource,
  setTabPreview,
  stepHistory,
  type WorkbenchLayout,
} from "./workbench-model";

interface WorkspaceTabsProps {
  root: RefObject<HTMLElement | null>;
  resources: Resource[];
  layout: WorkbenchLayout;
  setLayout: Dispatch<SetStateAction<WorkbenchLayout>>;
  setEdge: (pane: OptionalPane, edge: DockPosition) => void;
}

export const useWorkspaceTabs = ({ root, resources, layout, setLayout, setEdge }: WorkspaceTabsProps) => {
  const [destination, setDestination] = useState<WorkbenchTabDestination & { id: string; source: Pane }>();
  const closedTabs = useRef<{ id: string; pane: Pane }[]>([]);
  const focusTab = useMovedTabFocus(root);
  const open = (id: string, pane: Pane) => {
    setLayout((current) => openResource(current, id, pane));
  };

  const previewResource = (id: string, pane: Pane, fromId?: string) => {
    if (fromId && id !== fromId) {
      const pinnedPane = panes.find((candidate) => {
        const placement = layout.panes[candidate];
        return (placement.tabs.includes(id) || placement.active === id) && placement.preview !== id;
      });
      if (pinnedPane) {
        focusTab.current = { id, pane: pinnedPane };
        open(id, pinnedPane);
        return;
      }
      focusTab.current = { id, pane };
    }
    setLayout((current) => {
      const source =
        fromId && current.panes[pane].preview === fromId && id !== fromId
          ? setTabPreview(current, fromId, pane, false)
          : current;
      const next = openResource(source, id, pane);
      return current.panes[pane].tabs.includes(id) ? next : setTabPreview(next, id, pane, true);
    });
  };

  const moveOrOpen = (id: string, pane: Pane) => {
    if (
      panes.some(
        (other) => other !== pane && (layout.panes[other].tabs.includes(id) || layout.panes[other].active === id),
      )
    ) {
      focusTab.current = { id, pane };
    }
    open(id, pane);
  };

  const openMainTab = (id: string) => {
    focusTab.current = { id, pane: "main" };
    setLayout((current) => openResourceAsMainTab(current, id));
  };

  const reopen = (pane?: Pane) => {
    const index = closedTabs.current.findLastIndex((tab) => !pane || tab.pane === pane);
    if (index < 0) return;
    const [tab] = closedTabs.current.splice(index, 1);
    focusTab.current = tab;
    if (tab.pane === "main") openMainTab(tab.id);
    else open(tab.id, tab.pane);
  };

  const moveBottomPanel = (edge: DockPosition) => {
    if (edge !== "left" && edge !== "right") return setEdge("bottom", edge);
    setEdge("side", edge);
    if (layout.panes.bottom.active) focusTab.current = { id: layout.panes.bottom.active, pane: "side" };
    setLayout((current) => ({
      ...current,
      panes: { ...current.panes, side: current.panes.bottom, bottom: current.panes.side },
      visible: { side: true, bottom: false },
    }));
  };

  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const region = (pane: Pane) => {
    const placement = layout.panes[pane];
    const active = placement.active && byId.get(placement.active);
    const openTabs = placement.tabs.flatMap((id) => {
      const resource = byId.get(id);
      return resource ? [resource] : [];
    });
    return {
      pane,
      resources,
      open: openTabs,
      active: placement.active,
      preview: placement.preview,
      onTogglePin: (id: string) =>
        setLayout((current) => setTabPreview(current, id, pane, current.panes[pane].preview !== id)),
      onReopen: closedTabs.current.some((tab) => tab.pane === pane) ? () => reopen(pane) : undefined,
      incoming: destination?.pane === pane && destination.source !== pane ? byId.get(destination.id) : undefined,
      incomingIndex: destination?.pane === pane ? destination.insertionIndex : undefined,
      outgoingId: destination?.source === pane && destination.pane !== pane ? destination.id : undefined,
      canGoBack: layout.cursor > 0,
      canGoForward: layout.cursor < layout.history.length - 1,
      onHistory: (step: number) => setLayout((current) => stepHistory(current, step)),
      onOpen: moveOrOpen,
      onAddTab: pane === "main" ? openMainTab : (id: string) => moveOrOpen(id, pane),
      onClose: (id: string) => {
        closedTabs.current = [...closedTabs.current.filter((tab) => tab.id !== id), { id, pane }].slice(-60);
        if (placement.active === id && placement.tabs.length > 1) {
          const index = placement.tabs.indexOf(id);
          focusTab.current = { id: placement.tabs[index + 1] ?? placement.tabs[index - 1], pane };
        }
        setLayout((current) => closeResource(current, id, pane));
        if (placement.tabs.length === 1 && pane !== "main")
          requestAnimationFrame(() => {
            const toggle = root.current?.querySelector<HTMLButtonElement>(`[data-panel-toggle="${pane}"]`);
            (toggle ?? root.current?.querySelector<HTMLButtonElement>('[aria-label="Browse resources"]'))?.focus();
          });
      },
      onReorder: (tabs: string[], moved: string) =>
        setLayout((current) => ({
          ...current,
          panes: {
            ...current.panes,
            [pane]: {
              ...placement,
              preview: placement.preview === moved ? undefined : placement.preview,
              tabs:
                placement.preview && moved !== placement.preview
                  ? [placement.preview, ...tabs.filter((id) => id !== placement.preview)]
                  : tabs,
            },
          },
        })),
      onDragOutside: (id: string, point: TabDropPoint | null) => {
        const target = workbenchTabDestination(root.current, point, pane);
        setDestination(target && { ...target, id, source: pane });
      },
      onDropOutside: (id: string, point: TabDropPoint) => {
        const target = workbenchTabDestination(root.current, point, pane);
        if (!target) return;
        if (target.edge && target.pane !== "main") setEdge(target.pane, target.edge);
        focusTab.current = { id, pane: target.pane };
        setLayout((current) => {
          if (target.pane === "main" && !current.panes.main.tabs.length) {
            return openResourceAsMainTab(current, id);
          }
          const next = openResource(current, id, target.pane, true, target.before);
          return setTabPreview(next, id, target.pane, false);
        });
      },
      content: active && <WorkbenchViewOutlet id={active.id} />,
    };
  };

  return { open, previewResource, moveOrOpen, openMainTab, region, destination, reopen, moveBottomPanel };
};
