import type { ResourceRef } from "@pstdio/sdk/extensions";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useState } from "react";
import { createWorkbench } from "../../model";

let nextMount = 0;
const ResourceEditor = (props: { resource?: ResourceRef }) => {
  const [draft, setDraft] = useState("");
  const [mount] = useState(() => ++nextMount);
  const label = props.resource?.id ?? "composer";
  return (
    <div data-resource-editor={label} data-editor-mount={mount} style={{ padding: "var(--pstdio-space-xl)" }}>
      <p>{props.resource?.label ?? "New draft"}</p>
      <SdkInput aria-label={`Draft for ${label}`} value={draft} onChange={(event) => setDraft(event.target.value)} />
    </div>
  );
};

export const createResourcePagesWorkbench = () => {
  const page = (id: string) => ({ kind: "page" as const, extensionId: "preview.pages", id });
  const workbench = createWorkbench({
    defaultPage: page("home"),
    initialSidePanelMode: "attached",
    defaultPanelOpenByRegionId: { secondary: false },
  });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({
    id: "editor",
    title: "Editor",
    body: { kind: "react", render: ({ instance }) => <ResourceEditor resource={instance.resource} /> },
  });
  workbench.views.registerView({
    id: "companion",
    title: "Companion",
    body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Companion content</p> },
  });
  workbench.views.registerView({
    id: "home",
    title: "Home",
    body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Home content</p> },
  });
  workbench.views.registerView({
    id: "properties",
    title: "Properties",
    body: {
      kind: "react",
      render: ({ instance }) => (
        <p style={{ padding: "var(--pstdio-space-xl)" }}>Properties for {instance.resource?.id}</p>
      ),
    },
  });
  workbench.views.registerView({
    id: "navigation",
    title: "Pages",
    body: {
      kind: "tree",
      getChildren: () => [],
      getBody: () => [
        {
          id: "pages",
          nodes: [
            { id: "home", label: "Home", target: { kind: "page", page: page("home") } },
            { id: "tabs", label: "Collection", target: { kind: "page", page: page("tabs") } },
          ],
        },
      ],
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "navigation",
    region: "sidenav",
    item: { kind: "view", view: { kind: "view", id: "navigation" }, presence: "fixed" },
  });
  workbench.viewMenus.registerViewMenu({
    id: "properties",
    ownerViewId: "editor",
    viewId: "properties",
    side: "right",
  });
  workbench.pages.registerPage({
    id: "home",
    ref: page("home"),
    title: "Home",
    path: "home",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "tabs",
    ref: page("tabs"),
    title: "Collection",
    path: "tabs",
    modeId: "project",
    main: { kind: "panels" },
    slots: [
      {
        id: "collection",
        region: "main",
        item: { kind: "view", view: { kind: "view", id: "companion" }, presence: "open" },
      },
    ],
  });
  workbench.pages.registerPage({
    id: "record",
    ref: page("record"),
    title: "Record",
    path: "record",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", id: "record" }] },
    main: {
      kind: "view",
      presentation: "page",
      view: { kind: "view", id: "editor" },
      cardinality: "one",
      mountStrategy: "keep-mounted",
    },
    slots: [],
  });
  workbench.modePlacements.registerPlacement({
    id: "companion",
    ref: { kind: "placement", extensionId: "preview.pages", id: "companion" },
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "companion" }, presence: "open" },
  });
  workbench.pageLocations.setProject("preview");
  const open = (id: string) =>
    workbench.navigation.openTarget({
      kind: "page",
      page: page("record"),
      resource: { type: "record", id, label: `Resource ${id}` },
    });
  let nextRecord = 0;
  workbench.commands.registerCommand(
    { id: "create", label: "New record" },
    {
      execute: () => open(`Created ${++nextRecord}`),
    },
  );
  workbench.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "create" },
    keybinding: "Alt+Shift+N",
    allowInInputs: true,
  });
  workbench.pageLocations.navigate({
    kind: "page",
    page: page("record"),
    resource: { type: "record", id: "A", label: "Resource A" },
  });
  return {
    workbench,
    open,
    link: () =>
      workbench.navigation.openTarget({
        kind: "page",
        page: page("record"),
        resource: { type: "record", id: "B", label: "Resource B" },
        region: "side",
        open: "preview",
      }),
    create: () => workbench.commands.executeCommand("create"),
    togglePanel: (region: "side" | "secondary") =>
      workbench.shell.setRegionOpen(region, !workbench.shell.getPanelPolicy(region).open),
    home: () => workbench.pageLocations.navigate({ kind: "page", page: page("home") }),
    tabs: () => workbench.pageLocations.navigate({ kind: "page", page: page("tabs") }),
  };
};
