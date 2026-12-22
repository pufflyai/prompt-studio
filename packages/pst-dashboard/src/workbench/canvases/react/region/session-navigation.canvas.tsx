import { Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { HostStorageProvider } from "@pstdio/ui";
import { ChatPanel } from "@pstdio/ui/chat-ui";
import { LazyMarkdownEditor } from "@pstdio/ui/rich-text";
import { useState } from "react";
import { createWorkbench } from "../../../model/index";
import { WorkbenchStory } from "../../examples/workbench-story";

const page = (id: string) => ({ kind: "page" as const, extensionId: "preview", id });
const listPanel = { kind: "placement" as const, extensionId: "preview", id: "session-list" };
const panel = { kind: "placement" as const, extensionId: "preview", id: "session" };
const session = { type: "session", id: "review", extensionId: "preview", label: "Review session" };
const SessionComposer = () => {
  const [sent, setSent] = useState("");
  return (
    <>
      <Text role="status" aria-label="Submitted follow-up">
        {sent}
      </Text>
      <ChatPanel
        messages={[]}
        emptyStateTitle="Review session"
        emptyStateDescription="Send a follow-up with resources attached."
        chatInputPlaceholder="Reply"
        chatInputDefaultValue="Check related resources"
        onSubmitMessage={(text) => setSent(text)}
      />
    </>
  );
};
const createStoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};
const registerDocuments = (w: ReturnType<typeof createWorkbench>) => {
  w.pages.registerPage({
    id: "documents",
    ref: page("documents"),
    path: "documents",
    modeId: "project",
    main: { kind: "panels" },
    slots: [
      {
        id: "note",
        region: "main",
        item: {
          kind: "binding",
          binding: {
            kinds: [{ kind: "resource-kind", extensionId: "preview", id: "note" }],
            view: { kind: "view", id: "notes" },
            cardinality: "many",
          },
        },
      },
    ],
  });
};
// Match the dashboard: Bottom starts closed, so pages that become addable there don't open an empty panel.
const workbenchOptions = {
  defaultPage: page("sessions"),
  initialSidePanelMode: "attached" as const,
  defaultPanelOpenByRegionId: { secondary: false },
};
const registerSessionList = (w: ReturnType<typeof createWorkbench>) => {
  w.commands.registerCommand(
    { id: "new-session", label: "New session" },
    {
      execute: () =>
        w.navigation.openPage({ page: page("sessions"), resource: { ...session, id: "new", label: "New session" } }),
    },
  );
  w.keybindings.registerKeybinding({
    id: "create-session",
    action: { kind: "command", commandId: "new-session", args: {} },
    layer: "create",
    keybinding: "S",
  });

  w.views.registerView({
    id: "session-list",
    title: "Sessions",
    icon: "messages-circle",
    body: {
      kind: "tree",
      searchable: true,
      searchPlaceholder: "Search sessions",
      getChildren: () => [],
      getBody: () => [
        {
          id: "sessions",
          collapsible: false,
          label: "Sessions",
          actions: [{ id: "new", label: "New session", icon: "plus", commandId: "new-session" }],
          nodes: [session, { ...session, id: "other", label: "Another session" }].map((resource) => ({
            id: resource.id,
            label: resource.label,
            canDrag: true,
            resource,
            target: { kind: "page", page: page("sessions"), resource },
          })),
        },
      ],
    },
  });
  w.modePlacements.registerPlacement({
    id: "session-list",
    ref: listPanel,
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "session-list" }, presence: "closed" },
  });
};
const SessionNavigation = ({ composer = false, browse = false }: { composer?: boolean; browse?: boolean }) => {
  const [fixture] = useState(() => {
    const storage = createStoryStorage();
    const w = createWorkbench(workbenchOptions);
    w.modes.registerMode({ id: "project", chrome: { sidenav: "navigation" }, activate() {} });
    w.views.registerView({
      id: "session",
      title: "Session",
      body: {
        kind: "react",
        render: (input) =>
          composer ? (
            <SessionComposer />
          ) : (
            <Text p="md" data-testid="session-content">
              {input.instance.resource?.label ?? "Choose a session"}
            </Text>
          ),
      },
    });
    w.views.registerView({
      id: "session-resources",
      title: "Related resources",
      icon: "link",
      body: {
        kind: "tree",
        defaultExpandedSectionIds: ["tickets"],
        getChildren: () => [],
        getBody: ({ resource }) =>
          resource?.id === "other"
            ? []
            : [
                {
                  id: "tickets",
                  label: "Tickets",
                  nodes: [
                    {
                      id: "P3",
                      label: "Relationship test",
                      icon: "ticket",
                      target: { kind: "page", page: page("tickets") },
                    },
                  ],
                },
              ],
      },
    });
    w.viewMenus.registerViewMenu({
      id: "session.resources",
      ownerViewId: "session",
      viewId: "session-resources",
      side: "right",
    });
    w.views.registerView({
      id: "notes",
      title: "Notes",
      body: {
        kind: "react",
        render: () => <LazyMarkdownEditor isEditable defaultState="Select these words to show the editor toolbar." />,
      },
    });
    w.modePlacements.registerPlacement({
      id: "session",
      ref: panel,
      modeId: "project",
      region: "side",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", extensionId: "preview", id: "session" }],
          view: { kind: "view", id: "session" },
          cardinality: "many",
        },
      },
    });
    w.pages.registerPage({
      id: "home",
      ref: page("home"),
      path: "",
      modeId: "project",
      main: { kind: "panels" },
      slots: [],
    });
    w.views.registerView({
      id: "tickets",
      title: "Tickets",
      body: { kind: "react", render: () => <Text p="md">Ticket collection</Text> },
    });
    const ticketsPanel = { kind: "placement" as const, extensionId: "preview", id: "tickets" };
    w.modePlacements.registerPlacement({
      id: "tickets",
      ref: ticketsPanel,
      modeId: "project",
      region: "side",
      item: { kind: "view", view: { kind: "view", id: "tickets" }, presence: "closed" },
    });
    for (const id of ["sessions", "notes", "tickets"])
      w.pages.registerPage({
        id,
        ref: page(id),
        title: id,
        path: id,
        modeId: "project",
        parentId: "home",
        ...(id === "sessions"
          ? {
              panelView: panel,
              resource: { kinds: [{ kind: "resource-kind" as const, extensionId: "preview", id: "session" }] },
            }
          : {}),
        ...(id === "tickets" ? { panelView: ticketsPanel } : {}),
        main: {
          kind: "view",
          view: { kind: "view", id: id === "sessions" ? "session" : id },
          cardinality: "one",
          presentation: "page",
          empty: { kind: "view", id: "session" },
        },
        slots: [],
      });
    registerDocuments(w);
    registerSessionList(w);
    w.views.registerView({
      id: "files",
      title: "Files",
      body: { kind: "react", render: () => <Text p="md">Workspace files</Text> },
    });
    w.pages.registerPage({
      id: "files",
      ref: page("files"),
      path: "files",
      modeId: "project",
      parentId: "home",
      resource: { kinds: [{ kind: "resource-kind", extensionId: "preview", id: "file" }] },
      main: { kind: "view", view: { kind: "view", id: "files" }, cardinality: "many", presentation: "tabs" },
      slots: [],
    });
    w.views.registerView({
      id: "navigation",
      title: "Navigation",
      body: {
        kind: "tree",
        canMove: ({ source, destination }) => source.moveScope === destination.moveScope,
        getHeader: () => [
          {
            id: "header",
            moveScope: "project",
            nodes: [
              {
                id: "sessions",
                label: "Sessions",
                canHide: true,
                target: { kind: "panel", panel: listPanel },
                contextMenuActions: [{ id: "new", label: "New session", commandId: "new-session", args: {} }],
              },
              { id: "notes", label: "Notes", canHide: true, target: { kind: "page", page: page("notes") } },
              {
                id: "sample-note",
                label: "Sample note",
                resource: { type: "note", id: "sample", extensionId: "preview", label: "Sample note" },
                target: {
                  kind: "compound",
                  targets: [
                    { kind: "page", page: page("documents") },
                    {
                      kind: "panel",
                      panel: { kind: "page-slot", page: page("documents"), id: "note" },
                      resource: { type: "note", id: "sample", extensionId: "preview", label: "Sample note" },
                      open: "pin",
                    },
                  ],
                },
              },
              { id: "tickets", label: "Tickets", canHide: true, target: { kind: "page", page: page("tickets") } },
              {
                id: "files",
                label: "Files",
                canHide: true,
                target: {
                  kind: "page",
                  page: page("files"),
                  resource: { type: "file", id: "readme", extensionId: "preview", label: "README" },
                },
              },
              {
                id: "linked-session",
                label: "Linked session",
                icon: "loader-circle",
                iconColor: "fg.info",
                resource: session,
                canHide: true,
                target: { kind: "panel", panel, resource: session },
              },
            ],
          },
        ],
        getBody: () => [],
        getChildren: () => [],
      },
    });
    w.pageLocations.setProject("session-navigation");
    if (browse) {
      w.pageLocations.navigate({ kind: "page", page: page("sessions"), resource: session });
      void w.navigation.openPanel({ panel: listPanel });
      return { workbench: w, storage };
    }
    w.pageLocations.navigate({ kind: "page", page: page("sessions") });
    void w.navigation.openPanel({ panel, resource: session, region: "side", open: "pin" });
    void w.navigation.openPanel({
      panel,
      resource: { ...session, id: "other", label: "Another session" },
      region: "side",
      open: "pin",
    });
    void w.navigation.openPanel({ panel: ticketsPanel, region: "side" });
    if (composer) {
      w.pageLocations.navigate({ kind: "page", page: page("sessions"), resource: { ...session, id: "composer" } });
      w.shell.setRegionOpen("side", false);
    }
    return { workbench: w, storage };
  });
  return (
    <HostStorageProvider storage={fixture.storage}>
      <WorkbenchStory workbench={fixture.workbench} />
    </HostStorageProvider>
  );
};
export default {
  title: "Product/Workbench/Navigation/Sessions and tabs",
  component: SessionNavigation,
  fullscreen: true,
} satisfies CanvasMeta;
export const Interactive: CanvasFrame = {};

export const ComposerWithResources: CanvasFrame = { render: () => <SessionNavigation composer /> };

export const SessionsWidget: CanvasFrame = {
  id: "dashboard-sidenav--session-mode",
  render: () => <SessionNavigation browse />,
};
