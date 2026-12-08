import type { MonacoThemeData, ThemeMode } from "@pstdio/ui-core/theme";
import {
  type DockPosition,
  useStackedWorkbench,
  Workbench,
  WorkbenchLiveView,
  WorkbenchViewport,
  WorkbenchViews,
} from "@pstdio/ui-core/workbench";
import { useRef, useState } from "react";
import { ProjectChat, reviewMessages } from "./project-chat";
import { ProjectHeader } from "./project-header";
import { ProjectNavigation, type ProjectSection } from "./project-navigation";
import { useWorkspaceTabs } from "./use-workspace-tabs";
import { ResourceTree, type WorkbenchBrowser, WorkbenchBrowsers, WorkbenchStatus } from "./workbench-chrome";
import { ActivityView, NoteView, OutputView } from "./workbench-content";
import {
  closeResource,
  initialLayout,
  initialResources,
  type OptionalPane,
  type Pane,
  panes,
  type Resource,
  setTabPreview,
} from "./workbench-model";
import { WorkbenchPane } from "./workbench-pane";
import { WorkspaceMain } from "./workspace-main";
import type { WorkspaceTab } from "./workspace-page";

const checkOutput = ["UI Core validation", "✓ Components build", "✓ Theme tokens resolve", "✓ Keyboard navigation"];
const mainPages = new Set(["home", "settings", "workspace", "files", "extensions"]);
const projectSection = (active: string | null): ProjectSection =>
  active && mainPages.has(active) ? (active as ProjectSection) : "resources";

const nextSteps = "Open the release checklist to track review steps. You can move it beside the conversation.";

const continueReview = (messages: NonNullable<Resource["messages"]>, text: string, files: string[]) =>
  [
    ...messages,
    { kind: "user", text, files, createdAt: Date.now() },
    { kind: "assistant", text: nextSteps, createdAt: Date.now() },
  ] satisfies NonNullable<Resource["messages"]>;

interface LiveResourceProps {
  resource: Resource;
  now: number;
  lines: string[];
  onSend: (text: string, files: string[]) => void;
  onUpdate: (id: string, patch: Partial<Resource>) => void;
  onRun: () => void;
  onClear: () => void;
  onOpenChecklist: () => void;
  onOpenSession: (id: string) => void;
}

const LiveResource = (props: LiveResourceProps) => {
  const { resource, now, lines, onSend, onUpdate, onRun, onClear, onOpenChecklist, onOpenSession } = props;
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
      return (
        <ProjectChat
          draft={resource.draft ?? ""}
          onDraftChange={(draft) => onUpdate(resource.id, { draft })}
          messages={resource.messages ?? []}
          onSend={onSend}
          onOpenSession={onOpenSession}
        />
      );
    case "activity":
      return <ActivityView now={now} />;
    case "output":
      return <OutputView lines={lines} onRun={onRun} onClear={onClear} />;
  }
};

const withDisplayTitle = (resource: Resource) => ({ ...resource, title: resource.title || "Untitled note" });

const createResources = () =>
  initialResources.map((resource) =>
    resource.id === "session" ? { ...resource, messages: reviewMessages(Date.now()) } : resource,
  );

export const WorkbenchExample = ({
  themeMode,
  editorTheme,
}: {
  themeMode: ThemeMode;
  editorTheme: MonacoThemeData;
}) => {
  const stacked = useStackedWorkbench();
  const [layout, setLayout] = useState(initialLayout);
  const [workspaceResources, setResources] = useState(createResources);
  const [navigationOpen, showNavigation] = useState(!stacked);
  const [dockPositions, setDockPositions] = useState<Partial<Record<OptionalPane, DockPosition>>>({});
  const setEdge = (pane: OptionalPane, edge: DockPosition) =>
    setDockPositions((current) => ({ ...current, [pane]: edge }));
  const [expanded, setExpanded] = useState(["notes", "review"]);
  const [browser, setBrowser] = useState<WorkbenchBrowser>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("files");
  const [fullscreen, setFullscreen] = useState(false);
  const [lines, setLines] = useState(checkOutput);
  const [now] = useState(Date.now);
  const root = useRef<HTMLElement>(null);
  const resources = workspaceResources.map(withDisplayTitle);
  const { open, previewResource, moveOrOpen, openMainTab, region, destination, reopen, moveBottomPanel } =
    useWorkspaceTabs({
      root,
      resources,
      layout,
      setLayout,
      setEdge,
    });
  const paneRegion = (pane: Pane) => ({
    ...region(pane),
    onBrowseNotes: () => setBrowser({ kind: "notes", pane }),
  });
  const openBrowser = () => setBrowser({ kind: "resources" });
  const create = (pane: Pane) => {
    const id = `note-${crypto.randomUUID()}`;
    setResources((current) => [...current, { id, title: "", kind: "note", text: "" }]);
    setExpanded((current) => (current.includes("notes") ? current : [...current, "notes"]));
    if (pane === "main") openMainTab(id);
    else open(id, pane);
  };

  const update = (id: string, patch: Partial<Resource>) => {
    const pane = panes.find((pane) => layout.panes[pane].preview === id);
    if (pane) setLayout((current) => setTabPreview(current, id, pane, false));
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

  const openReview = () => {
    const blank = resources.find(({ id }) => id === "new-session");
    if (layout.panes.side.preview === blank?.id && blank && !blank.draft && !blank.messages?.length) {
      setLayout((current) => closeResource(current, blank.id, "side"));
    }
    moveOrOpen("session", "side");
  };

  const startIdea = (draft: string) => {
    const blank = resources.find(({ id }) => id === "new-session");
    if (blank && !blank.draft && !blank.messages?.length) {
      update(blank.id, { draft });
      moveOrOpen(blank.id, "side");
      return;
    }
    const id = crypto.randomUUID();
    setResources((current) => [...current, { id, kind: "session", title: "New session", draft }]);
    open(id, "side");
  };

  const send = (resource: Resource, text: string, files: string[]) =>
    update(resource.id, { draft: "", messages: continueReview(resource.messages ?? [], text, files) });

  const active = layout.panes.main.active;
  const section = projectSection(active);

  return (
    <WorkbenchViews>
      <WorkbenchViewport
        ref={root}
        aria-label="UI Core Workbench"
        onKeyDown={(event) => {
          if (event.altKey && event.shiftKey && event.code === "KeyR") {
            event.preventDefault();
            reopen();
            return;
          }
          if (event.key === "Escape" && fullscreen) setFullscreen(false);
          if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
          event.preventDefault();
          setBrowser((value) => (value && value.kind !== "help" ? null : { kind: "resources" }));
        }}
      >
        <Workbench
          tabDrop={destination}
          fullscreen={fullscreen}
          titleBar={
            <ProjectHeader
              fullscreen={fullscreen}
              onOpenProject={() => open("home", "main")}
              onFullscreen={() => setFullscreen(!fullscreen)}
              showNavigation={navigationOpen}
              onToggleNavigation={() => showNavigation(!navigationOpen)}
              visible={layout.visible}
              onTogglePane={toggle}
            />
          }
          main={
            <WorkspaceMain
              section={section}
              region={paneRegion("main")}
              themeMode={themeMode}
              editorTheme={editorTheme}
              onEditResource={(id, text) => update(id, { text })}
              onOpen={(id) => moveOrOpen(id, "main")}
              onBrowse={openBrowser}
              onCreate={create}
              onBuild={startIdea}
              onOpenReview={openReview}
              settings={{
                navigationOpen,
                onNavigationChange: showNavigation,
                visible: layout.visible,
                onPanelVisibilityChange: setVisible,
                sidePosition: dockPositions.side ?? "right",
                onSidePositionChange: (position) => setEdge("side", position),
              }}
              workspace={{ tab: workspaceTab, onTabChange: setWorkspaceTab }}
            />
          }
          navigation={{
            label: "navigation",
            maxSize: 360,
            visible: navigationOpen,
            onVisibleChange: showNavigation,
            content: (
              <ProjectNavigation
                section={section}
                standaloneResource={section === "resources" && !layout.panes.main.tabs.length ? active : null}
                onHome={() => open("home", "main")}
                onChat={openReview}
                onFiles={() => open("files", "main")}
                onWorkspace={() => open("workspace", "main")}
                onSettings={() => open("settings", "main")}
                onExtensions={() => open("extensions", "main")}
                onBrowse={openBrowser}
                onHelp={() => setBrowser({ kind: "help" })}
              >
                <ResourceTree
                  resources={resources}
                  active={layout.panes.main.active}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                  onOpen={open}
                  onPreview={previewResource}
                  onOpenTab={openMainTab}
                />
              </ProjectNavigation>
            ),
          }}
          side={{
            position: dockPositions.side ?? "right",
            onPositionChange: (edge) => setEdge("side", edge),
            label: "Side panel",
            visible: layout.visible.side,
            tabCount: layout.panes.side.tabs.length,
            onVisibleChange: (visible) => setVisible("side", visible),
            content: <WorkbenchPane {...paneRegion("side")} onCreate={create} onSelectResource={openBrowser} />,
          }}
          bottom={{
            position: dockPositions.bottom ?? "bottom",
            positions: layout.visible.side ? ["top", "bottom"] : ["top", "bottom", "left", "right"],
            onPositionChange: moveBottomPanel,
            label: "Bottom panel",
            visible: layout.visible.bottom,
            tabCount: layout.panes.bottom.tabs.length,
            maxSize: 420,
            onVisibleChange: (visible) => setVisible("bottom", visible),
            content: <WorkbenchPane {...paneRegion("bottom")} onCreate={create} onSelectResource={openBrowser} />,
          }}
          status={<WorkbenchStatus />}
        />
        {resources
          .filter(({ id }) => layout.history.includes(id) || panes.some((pane) => layout.panes[pane].tabs.includes(id)))
          .map((resource) => (
            <WorkbenchLiveView key={resource.id} id={resource.id}>
              <LiveResource
                resource={resource}
                now={now}
                lines={lines}
                onSend={(text, files) => send(resource, text, files)}
                onUpdate={update}
                onRun={() => setLines(checkOutput)}
                onClear={() => setLines([])}
                onOpenChecklist={() => moveOrOpen("checklist", "side")}
                onOpenSession={(id) => previewResource(id, "side", resource.id)}
              />
            </WorkbenchLiveView>
          ))}
        <WorkbenchBrowsers
          browser={browser}
          onChange={setBrowser}
          resources={resources}
          onSelect={(id, pane) => (pane === "main" ? openMainTab(id) : moveOrOpen(id, pane ?? "main"))}
        />
      </WorkbenchViewport>
    </WorkbenchViews>
  );
};
