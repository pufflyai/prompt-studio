import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchStory } from "../../examples/workbench-story";
import { createWorkbench } from "../../model";

const createFixture = (pageOwned: boolean, resourceDependent: boolean) => {
  const workbench = createWorkbench();
  const pending = Promise.withResolvers<void>();
  const page = { kind: "page", id: "sessions", extensionId: "preview" } as const;
  const open = (id: string) =>
    workbench.pageLocations.navigate({ kind: "page", page, resource: { type: "session", id } });
  const sections = async () => {
    const id = workbench.pages.store.getState().location?.resource?.id;
    if (id === "second") await pending.promise;
    return [
      {
        id: "sessions",
        nodes: [
          { id: "first", label: "First session" },
          { id: "second", label: "Second session" },
          { id: "current", label: `Loaded ${id}` },
        ],
      },
    ];
  };
  workbench.modes.registerMode({ id: "sessions", activate: () => undefined });
  workbench.views.registerView({
    id: "session-guide",
    title: "Session",
    body: {
      kind: "react",
      render: () => (
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
          <p>Shared navigation stays mounted while the next session loads.</p>
          <SdkButton onClick={() => open("second")}>Open second session</SdkButton>
          <SdkButton onClick={() => pending.resolve()}>Finish loading</SdkButton>
        </div>
      ),
    },
  });
  const parent = { kind: "page", id: "session-list", extensionId: "preview" } as const;
  workbench.pages.registerPage({
    id: parent.id,
    ref: parent,
    title: "Session list",
    path: "session-list",
    modeId: "sessions",
    main: { kind: "view", view: { kind: "view", id: "session-guide" }, cardinality: "one" },
    slots: [],
  });
  workbench.pages.registerPage({
    id: page.id,
    ref: page,
    title: "Sessions",
    path: "sessions",
    modeId: "sessions",
    parentId: parent.id,
    resource: { kinds: [{ kind: "resource-kind", id: "session" }] },
    main: { kind: "view", view: { kind: "view", id: "session-guide" }, cardinality: "one" },
    slots: [],
  });
  const owner = { kind: pageOwned ? ("page" as const) : ("mode" as const), id: page.id, extensionId: "preview" };
  workbench.navigationTrees.registerContribution({
    id: "sessions",
    owner,
    sourceExtensionId: "preview",
    declarationIndex: 0,
    ...(!pageOwned && !resourceDependent ? { resolveResource: () => undefined } : {}),
    getSections: sections,
  });
  workbench.views.registerView({
    id: "session-navigation",
    title: "Sessions navigation",
    body: {
      kind: "tree",
      getReadKey: () => workbench.navigationTrees.getReadKey(owner, { resource: workbench.getPrimaryResource() }),
      getBody: () =>
        workbench.navigationTrees.getSections(owner, "content", { resource: workbench.getPrimaryResource() }),
      getChildren: () => [],
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "session-navigation",
    region: "sidenav",
    item: { kind: "view", presence: "fixed", view: { kind: "view", id: "session-navigation" } },
  });
  workbench.pages.store.subscribe(() => workbench.views.refreshView("session-navigation"));
  workbench.pageLocations.setProject("preview");
  open("first");
  return workbench;
};
const ResourceNavigation = (props: { pageOwned: boolean; resourceDependent: boolean }) => {
  const { pageOwned, resourceDependent } = props;
  const [workbench] = useState(() => createFixture(pageOwned, resourceDependent));
  return <WorkbenchStory workbench={workbench} />;
};
const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Tree resource navigation",
  component: ResourceNavigation,
  args: { pageOwned: false, resourceDependent: false },
  fullscreen: true,
} satisfies CanvasMeta<typeof ResourceNavigation>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SharedNavigation: Story = {
  id: "pstdio-workbench-guides-tree-resource-navigation--shared-navigation",
};
export const PageResourceActions: Story = {
  id: "pstdio-workbench-guides-tree-resource-navigation--page-resource-actions",
  args: { pageOwned: true },
};
export const ResourceDependentMode: Story = {
  id: "pstdio-workbench-guides-tree-resource-navigation--resource-dependent-mode",
  args: { resourceDependent: true },
};
