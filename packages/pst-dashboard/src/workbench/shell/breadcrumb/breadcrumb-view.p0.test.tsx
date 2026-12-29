import { expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { Breadcrumb } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchBreadcrumbView } from "./breadcrumb-view";

// The renderer has no DOM. Tooltip focus tracking resolves an environment root even here.
const environmentRoot = new EventTarget() as Document;

test("shows the resource owner's changing icon in the page breadcrumb", async () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, extensionId: "test", id: "conversation" };
  const resource = {
    type: "publication",
    id: "draft-1",
    label: "Release notes",
    icon: "file-pen",
    iconColor: "fg.info",
    iconLabel: "Draft publication",
  };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: page.id, title: "Conversation", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "sessions",
    ref: { ...page, id: "sessions" },
    title: "Sessions",
    path: "sessions",
    modeId: "project",
    main: { kind: "group", default: page },
    slots: [],
  });
  workbench.pages.registerPage({
    id: page.id,
    ref: page,
    title: "Conversation",
    path: "conversation",
    modeId: "project",
    parentId: "sessions",
    resource: { kinds: [{ kind: "resource-kind", id: "publication" }] },
    main: {
      kind: "view",
      presentation: "page",
      cardinality: "one",
      view: { kind: "view", id: page.id },
    },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page, resource });

  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  const statusLabel = () => renderer!.root.findAllByType("svg").map((icon) => icon.props["aria-label"]);
  try {
    await act(async () => {
      renderer = create(
        <EnvironmentProvider value={environmentRoot}>
          <WorkbenchThemeProvider>
            <WorkbenchBreadcrumbView workbench={workbench} />
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    expect(statusLabel()).toEqual(["Draft publication"]);

    await act(async () => {
      workbench.pages.refreshResource({
        ...resource,
        icon: "book-open",
        iconColor: "fg.success",
        iconLabel: "Published",
      });
    });
    expect(statusLabel()).toEqual(["Published"]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a page tab without a label shows its resource's title in the breadcrumb", async () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, extensionId: "test", id: "note" };
  const resource = { type: "note", id: "note-1", label: "Recover before closing" };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: page.id, title: "Note", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "notes",
    ref: { ...page, id: "notes" },
    title: "Notes",
    path: "notes",
    modeId: "project",
    main: { kind: "group", default: page },
    slots: [],
  });
  workbench.pages.registerPage({
    id: page.id,
    ref: page,
    title: "Note",
    path: "note",
    modeId: "project",
    parentId: "notes",
    resource: { kinds: [{ kind: "resource-kind", id: "note" }] },
    main: {
      kind: "view",
      presentation: "page",
      cardinality: "one",
      view: { kind: "view", id: page.id },
      // A removed note's tab answers without a label.
      tab: { getSnapshot: () => ({}) },
    },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page, resource });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <EnvironmentProvider value={environmentRoot}>
          <WorkbenchThemeProvider>
            <WorkbenchBreadcrumbView workbench={workbench} />
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    expect(JSON.stringify(renderer!.toJSON())).toContain("Recover before closing");
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("right-clicking the page's name offers the view's own actions, and the parent's name does not", async () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, extensionId: "test", id: "note" };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.commands.registerCommand({ id: "test.command.create", label: "New note" }, { execute() {} });
  workbench.views.registerView({
    id: page.id,
    title: "Note",
    content: {
      extensionId: "test",
      children: [
        {
          kind: "action",
          subject: "view",
          placement: "menu",
          command: { kind: "command", id: "create" },
          layout: ["label"],
        },
        { kind: "body" },
      ],
    },
    body: { kind: "react", render: () => null },
  });
  const main = {
    kind: "view" as const,
    presentation: "page" as const,
    cardinality: "one" as const,
    view: { kind: "view" as const, id: page.id },
  };
  const registerPage = (id: string, title: string, parentId?: string) =>
    workbench.pages.registerPage({
      id,
      ref: { ...page, id },
      title,
      path: id,
      modeId: "project",
      parentId,
      main,
      slots: [],
    });
  registerPage("notes", "Notes");
  registerPage(page.id, "Note", "notes");
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <EnvironmentProvider value={environmentRoot}>
          <WorkbenchThemeProvider>
            <WorkbenchBreadcrumbView workbench={workbench} />
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    const items: { contextMenuActions?: { label: string }[] }[] = renderer!.root.findByType(Breadcrumb).props.items;
    expect(items.map((item) => item.contextMenuActions?.map(({ label }) => label))).toEqual([undefined, ["New note"]]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
