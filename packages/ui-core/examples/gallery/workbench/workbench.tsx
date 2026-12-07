/** @jsxImportSource @emotion/react */
import type { TabDropPoint } from "@pstdio/ui-core/components";
import {
  type DockPosition,
  useStackedWorkbench,
  Workbench,
  WorkbenchLiveView,
  WorkbenchViewOutlet,
  WorkbenchViews,
  workbenchTabDestination,
} from "@pstdio/ui-core/workbench";
import { type RefObject, useRef, useState } from "react";
import type { ChatMessage } from "../chat-transcript";
import { useMovedTabFocus } from "./use-moved-tab-focus";
import { PanelControls, ReleaseActionBar, ResourceBrowser, ResourceTree, WorkbenchStatus } from "./workbench-chrome";
import { ActivityView, initialMessages, NoteView, OutputView, SessionView } from "./workbench-content";
import {
  closeResource,
  initialLayout,
  initialResources,
  type OptionalPane,
  openResource,
  type Pane,
  panes,
  type Resource,
  stepHistory,
} from "./workbench-model";
import { WorkbenchNavigation } from "./workbench-navigation";
import { WorkbenchPane } from "./workbench-pane";
import { shell } from "./workbench-styles";

const checkOutput = ["UI Core validation", "✓ Components build", "✓ Theme tokens resolve", "✓ Keyboard navigation"];
const nextSteps = "Open the release checklist to track review steps. You can move it beside the conversation.";

interface LiveResourceProps {
  resource: Resource;
  now: number;
  draft: RefObject<string>;
  messages: ChatMessage[];
  lines: string[];
  onSend: (text: string) => void;
  onUpdate: (id: string, patch: Partial<Resource>) => void;
  onRun: () => void;
  onClear: () => void;
  onOpenChecklist: () => void;
}

const LiveResource = (props: LiveResourceProps) => {
  const { resource, now, draft, messages, lines, onSend, onUpdate, onRun, onClear, onOpenChecklist } = props;
  switch (resource.kind) {
    case "note":
      return (
        <NoteView
          resource={resource}
          onChange={(text) => onUpdate(resource.id, { text })}
          onTitleChange={resource.id.startsWith("note-") ? (title) => onUpdate(resource.id, { title }) : undefined}
          onOpenChecklist={onOpenChecklist}
        />
      );
    case "session":
      return <SessionView draft={draft} messages={messages} onSend={onSend} />;
    case "activity":
      return <ActivityView now={now} />;
    case "output":
      return <OutputView lines={lines} onRun={onRun} onClear={onClear} />;
  }
};

const withDisplayTitle = (resource: Resource) => ({ ...resource, title: resource.title || "Untitled note" });

const initialWorkbenchLayout = (stacked: boolean) =>
  stacked ? { ...initialLayout, visible: { ...initialLayout.visible, side: false } } : initialLayout;

export const WorkbenchExample = () => {
  const stacked = useStackedWorkbench();
  const [layout, setLayout] = useState(() => initialWorkbenchLayout(stacked));
  const [workspaceResources, setResources] = useState(initialResources);
  const [navigationOpen, showNavigation] = useState(!stacked);
  const [dockPositions, setDockPositions] = useState<Partial<Record<OptionalPane, DockPosition>>>({});
  const setEdge = (pane: OptionalPane, edge: DockPosition) =>
    setDockPositions((current) => ({ ...current, [pane]: edge }));
  const [actionPosition, setActionPosition] = useState<DockPosition>();
  const actionEdge = actionPosition ?? (stacked ? "top" : "left");
  const [expanded, setExpanded] = useState(["notes", "review"]);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [destination, setDestination] = useState<ReturnType<typeof workbenchTabDestination>>();
  const draft = useRef("");
  const [messages, setMessages] = useState(initialMessages);
  const [lines, setLines] = useState(checkOutput);
  const [now] = useState(Date.now);
  const root = useRef<HTMLElement>(null);
  const resources = workspaceResources.map(withDisplayTitle);
  const focusTab = useMovedTabFocus(root);
  const open = (id: string, pane: Pane) => {
    setLayout((current) => openResource(current, id, pane));
  };

  const create = (pane: Pane) => {
    const id = `note-${crypto.randomUUID()}`;
    setResources((current) => [...current, { id, title: "", kind: "note", text: "" }]);
    setExpanded((current) => (current.includes("notes") ? current : [...current, "notes"]));
    open(id, pane);
  };

  const update = (id: string, patch: Partial<Resource>) => {
    setResources((current) => current.map((resource) => (resource.id === id ? { ...resource, ...patch } : resource)));
  };

  const setVisible = (pane: OptionalPane, visible: boolean) =>
    setLayout((current) =>
      current.visible[pane] === visible
        ? current
        : {
            ...current,
            visible: { ...current.visible, [pane]: visible },
          },
    );
  const toggle = (pane: OptionalPane) => setVisible(pane, !layout.visible[pane]);

  const send = (text: string) => {
    setMessages((current) => [...current, { kind: "user", text }, { kind: "assistant", text: nextSteps }]);
  };

  const moveOrOpen = (id: string, pane: Pane) => {
    if (panes.some((other) => other !== pane && layout.panes[other].tabs.includes(id))) {
      focusTab.current = { id, pane };
    }
    open(id, pane);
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
      drop: destination?.pane === pane,
      insertionIndex: destination?.pane === pane ? destination.insertionIndex : undefined,
      canGoBack: layout.cursor > 0,
      canGoForward: layout.cursor < layout.history.length - 1,
      onHistory: (step: number) => setLayout((current) => stepHistory(current, step)),
      onOpen: moveOrOpen,
      onClose: (id: string) => {
        setLayout((current) => closeResource(current, id, pane));
        if (placement.tabs.length === 1 && pane !== "main")
          requestAnimationFrame(() => {
            const toggle = root.current?.querySelector<HTMLButtonElement>(`[data-panel-toggle="${pane}"]`);
            (toggle ?? root.current?.querySelector<HTMLButtonElement>('[aria-label="Browse resources"]'))?.focus();
          });
      },
      onReorder: (tabs: string[]) =>
        setLayout((current) => ({
          ...current,
          panes: { ...current.panes, [pane]: { ...current.panes[pane], tabs } },
        })),
      onCreate: create,
      onSelectResource: () => setBrowserOpen(true),
      onDragOutside: (_id: string, point: TabDropPoint | null) =>
        setDestination(workbenchTabDestination(root.current, point, pane)),
      onDropOutside: (id: string, point: TabDropPoint) => {
        const target = workbenchTabDestination(root.current, point, pane);
        if (!target) return;
        if (target.edge && target.pane !== "main") setEdge(target.pane, target.edge);
        focusTab.current = { id, pane: target.pane };
        setLayout((current) => openResource(current, id, target.pane, true, target.before));
      },
      content: active && <WorkbenchViewOutlet id={active.id} />,
    };
  };

  return (
    <WorkbenchViews>
      <main
        css={shell}
        ref={root}
        aria-label="UI Core Workbench"
        onKeyDown={(event) => {
          if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
          event.preventDefault();
          setBrowserOpen((value) => !value);
        }}
      >
        <Workbench
          tabDrop={destination}
          activity={{
            label: "Action bar",
            size: 48,
            minSize: 48,
            maxSize: 48,
            resizable: false,
            collapsible: false,
            position: actionEdge,
            onPositionChange: setActionPosition,
            content: (
              <ReleaseActionBar
                horizontal={actionEdge === "top" || actionEdge === "bottom"}
                onBrowse={() => setBrowserOpen(true)}
                onOpen={moveOrOpen}
                navigationOpen={navigationOpen}
                onNavigation={() => showNavigation(!navigationOpen)}
              />
            ),
          }}
          main={
            <WorkbenchPane
              {...region("main")}
              controls={
                <PanelControls
                  showNavigation={navigationOpen}
                  onToggleNavigation={() => showNavigation(!navigationOpen)}
                  visible={layout.visible}
                  onTogglePane={toggle}
                />
              }
            />
          }
          navigation={{
            label: "navigation",
            visible: navigationOpen,
            onVisibleChange: showNavigation,
            content: (
              <WorkbenchNavigation
                resources={resources}
                onOpenSession={(id) => open(id, "main")}
                onBrowse={() => setBrowserOpen(true)}
              >
                <ResourceTree
                  resources={resources}
                  active={layout.panes.main.active}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                  onOpen={open}
                />
              </WorkbenchNavigation>
            ),
          }}
          side={{
            position: dockPositions.side ?? "right",
            onPositionChange: (edge) => setEdge("side", edge),
            label: "Side panel",
            visible: layout.visible.side,
            tabCount: layout.panes.side.tabs.length,
            onVisibleChange: (visible) => setVisible("side", visible),
            content: <WorkbenchPane {...region("side")} />,
          }}
          bottom={{
            position: dockPositions.bottom ?? "bottom",
            onPositionChange: (edge) => setEdge("bottom", edge),
            label: "Bottom panel",
            visible: layout.visible.bottom,
            tabCount: layout.panes.bottom.tabs.length,
            maxSize: 420,
            onVisibleChange: (visible) => setVisible("bottom", visible),
            content: <WorkbenchPane {...region("bottom")} />,
          }}
          status={<WorkbenchStatus hasResults={lines.length > 0} onOpenOutput={() => open("output", "bottom")} />}
        />
        {resources
          .filter(({ id }) => panes.some((pane) => layout.panes[pane].tabs.includes(id)))
          .map((resource) => (
            <WorkbenchLiveView key={resource.id} id={resource.id}>
              <LiveResource
                resource={resource}
                now={now}
                draft={draft}
                messages={messages}
                lines={lines}
                onSend={send}
                onUpdate={update}
                onRun={() => setLines(checkOutput)}
                onClear={() => setLines([])}
                onOpenChecklist={() => moveOrOpen("checklist", "side")}
              />
            </WorkbenchLiveView>
          ))}
        <ResourceBrowser
          resources={resources}
          open={browserOpen}
          onOpenChange={setBrowserOpen}
          onSelect={(id) => moveOrOpen(id, "main")}
        />
      </main>
    </WorkbenchViews>
  );
};
