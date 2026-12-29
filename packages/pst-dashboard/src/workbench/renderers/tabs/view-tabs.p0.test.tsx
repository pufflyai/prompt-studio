import { afterEach, beforeEach, expect, test } from "bun:test";
import { Tabs } from "@chakra-ui/react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { createMemoryWorkbenchPageLocationBrowser } from "../../model/controllers/page-location/page-location-memory";
import { PAGE_MAIN_SLOT_ID } from "../../model/registries/pages/page-main";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { TestEnvironment } from "../environment.fixture";
import { installViewPanelPage } from "../view-panel-page.fixture";
import { ViewTabs } from "./view-tabs";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
const frames = { request: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame };
let restorePage: () => void;
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  restorePage = installViewPanelPage();
  // The tabs measure themselves in a frame, which needs a real page.
  Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined });
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  Object.assign(globalThis, { requestAnimationFrame: frames.request, cancelAnimationFrame: frames.cancel });
  restorePage();
});

const home = { kind: "page", extensionId: "acme.shop", id: "home" } as const;
const page = { kind: "page", extensionId: "acme.shop", id: "files" } as const;
const file = (path: string) => ({
  type: "workspace",
  id: "one",
  extensionId: "acme.shop",
  projectId: "p1",
  metadata: { file: path },
});

test("a file behind the open one keeps its section when both belong to one resource", async () => {
  const workbench = createWorkbench({
    defaultPage: home,
    pageLocationBrowser: createMemoryWorkbenchPageLocationBrowser(),
  });
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  for (const id of ["source", "history"])
    workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
  const tabs = ["source", "history"].map((id) => ({ id, title: id, viewId: id }));
  workbench.views.registerView({ id: "file", title: "File", body: { kind: "tabs", tabs } });
  workbench.pages.registerPage({
    id: "home",
    ref: home,
    path: "",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "files",
    parentId: "home",
    ref: page,
    path: "files",
    modeId: "project",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "acme.shop", id: "workspace" }] },
    document: { metadataKey: "file" },
    main: { kind: "view", view: { kind: "view", id: "file" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  workbench.pageLocations.boot("p1");
  workbench.pageLocations.navigate({ kind: "page", page, resource: file("a.ts") });

  const view = (path: string) => (
    <ViewTabs
      key={path}
      viewId="file"
      renderChild={() => null}
      input={{
        workbench,
        panel: { id: "file", title: "File", region: "main", rendererId: "file" },
        instance: {
          instanceId: path,
          panelId: "file",
          viewId: "file",
          closable: true,
          resource: file(path),
          placementIdentity: { kind: "page", pageId: "files", slotId: PAGE_MAIN_SLOT_ID, instanceKey: path },
        },
        refresh() {},
      }}
    />
  );
  await act(async () => {
    renderer = create(
      <WorkbenchThemeProvider>
        <TestEnvironment>
          {view("a.ts")}
          {view("b.ts")}
        </TestEnvironment>
      </WorkbenchThemeProvider>,
    );
  });
  const sections = () => renderer!.root.findAll(({ type }) => type === Tabs.Root).map(({ props }) => props.value);
  await act(async () => workbench.pageLocations.selectTab("history"));
  expect(sections()).toEqual(["history", "source"]);
  await act(async () => {
    workbench.pageLocations.navigate({ kind: "page", page, resource: file("b.ts") });
  });
  expect(sections()).toEqual(["history", "source"]);
});
