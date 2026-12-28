import { expect, test } from "bun:test";
import { defaultPageResourceCodec, serializeWorkbenchPageUrl } from "pst-api-contracts";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type RegisteredFileRendererContribution } from "../../model";
import { createMemoryWorkbenchPageLocationBrowser } from "../../model/controllers/page-location/page-location-memory";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { FileRendererContentView, type FileRendererContentViewProps } from "./file-renderer-content";
import { WorkbenchFileRendererView } from "./file-renderer-view";
import { openWorkbenchPageLink } from "./workbench-page-link";

const origin = "http://workbench.local";
const homePage = { kind: "page", extensionId: "pstdio", id: "home" } as const;
const ticketPage = { kind: "page", extensionId: "pstdio.planner", id: "ticket" } as const;
const canvasPage = { kind: "page", extensionId: "pstdio.canvas", id: "design" } as const;
const canvas = { type: "canvas", id: "PS-1538-link", extensionId: "pstdio.canvas" };

type Lookup = (resource: { id: string }) => Promise<unknown>;
const setup = async (
  lookup: Lookup = async (resource) => (resource.id === canvas.id ? resource : null),
  registerBefore?: (w: ReturnType<typeof createWorkbench>) => void,
) => {
  const w = createWorkbench({ defaultPage: homePage, pageLocationBrowser: createMemoryWorkbenchPageLocationBrowser() });
  w.modes.registerMode({ id: "project", activate() {} });
  w.pages.registerPage({ id: "home", ref: homePage, path: "", modeId: "project", main: { kind: "panels" }, slots: [] });
  for (const [ref, path, kind] of [
    [ticketPage, "tickets", "ticket"],
    [canvasPage, "canvases/design", "canvas"],
  ] as const) {
    w.views.registerView({ id: ref.id, title: ref.id, body: { kind: "react", render: () => null } });
    w.pages.registerPage({
      id: ref.id,
      ref,
      path,
      parentId: "home",
      modeId: "project",
      resource: { kinds: [{ kind: "resource-kind", extensionId: ref.extensionId, id: kind }] },
      params: { comparison: { type: "string", default: "base" } },
      main: { kind: "view", view: { kind: "view", id: ref.id }, cardinality: "one", presentation: "page" },
      slots: [],
    });
  }
  registerBefore?.(w);
  // The owner reports a deleted canvas as missing while this one is available.
  w.resources.registerKind({
    kind: "canvas",
    extensionId: "pstdio.canvas",
    label: "Canvas",
    lookup: async (resource) => ((await lookup(resource)) ? resource : null),
  });
  expect(w.pageLocations.boot("project-1").ok).toBe(true);
  await w.navigation.openPage({
    page: ticketPage,
    resource: { type: "ticket", id: "PS-1538", extensionId: "pstdio.planner" },
  });
  const link = (resource: { type: string; id: string; extensionId?: string; projectId?: string }) =>
    serializeWorkbenchPageUrl({
      projectId: "project-1",
      location: { page: canvasPage, resource, params: { comparison: "current" } },
      pages: w.pages.listPages(),
      resources: defaultPageResourceCodec,
    });
  return {
    w,
    href: link(canvas),
    foreignResource: link({ ...canvas, projectId: "project-2" }),
    deletedCanvas: link({ ...canvas, id: "removed-flow" }),
    link,
    renamedOwnerTicket: serializeWorkbenchPageUrl({
      projectId: "project-1",
      location: { page: ticketPage, resource: { type: "ticket", id: "PS-9", extensionId: "pstdio.pstdio-planner" } },
      pages: w.pages.listPages(),
      resources: defaultPageResourceCodec,
    }).replace("/extensions/pstdio.planner/", "/extensions/pstdio.pstdio-planner/"),
  };
};
const activePage = (w: ReturnType<typeof createWorkbench>) => w.pages.store.getState().location?.page.id;
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));

test("a ticket's file renderer opens an internal canvas link in the workbench, and Back returns to the ticket", async () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean; location?: unknown };
  const previous = { act: environment.IS_REACT_ACT_ENVIRONMENT, location: environment.location };
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  environment.location = { origin };
  const { w, href } = await setup();
  const contribution: RegisteredFileRendererContribution = {
    id: "ticket-file",
    title: "Ticket",
    source: "extension",
    ownerId: "pstdio.planner",
    saveMode: "manual",
    priority: 0,
    // The empty state keeps the browser-only editor unmounted; the editor gesture is covered in @pstdio/ui.
    load: () => ({ emptyState: { title: "Ticket" } }),
  };
  const panel = { id: "ticket", title: "Ticket", region: "main", rendererId: contribution.id } as const;
  const instance = {
    instanceId: "ticket",
    panelId: panel.id,
    resource: { type: "ticket", id: "PS-1538" },
    closable: true,
  };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(
        <WorkbenchThemeProvider>
          <WorkbenchFileRendererView
            workbench={w}
            contribution={contribution}
            placement={instance}
            presentationInput={{ workbench: w, panel, instance, viewId: "ticket", refresh: () => {} }}
          />
        </WorkbenchThemeProvider>,
      );
    });
    const props = tree!.root.findByType(FileRendererContentView).props as FileRendererContentViewProps;
    await act(async () => {
      expect(props.onOpenLink?.(href)).toBe(true);
    });
    await settle();
    expect(activePage(w)).toBe("design");
    expect(w.pages.store.getState().location).toMatchObject({
      resource: { type: "canvas", id: canvas.id },
      params: { comparison: "current" },
    });
    await act(async () => w.pageLocations.goBack());
    await settle();
    expect(activePage(w)).toBe("ticket");
    await act(async () => w.pageLocations.goForward());
    await settle();
    expect(activePage(w)).toBe("design");
  } finally {
    await act(async () => tree?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous.act;
    environment.location = previous.location;
  }
});

test("external links stay with the browser", async () => {
  const { w } = await setup();
  expect(openWorkbenchPageLink(w, "https://example.com/projects/project-1/x", origin)).toBe(false);
  expect(openWorkbenchPageLink(w, "mailto:team@example.com", origin)).toBe(false);
  await w.dispose();
});

test.each([
  ["another project", () => "/projects/project-2/extensions/pstdio.canvas/canvases/design", "another project"],
  ["another project's resource", (links: { foreignResource: string }) => links.foreignResource, "another project"],
  ["an unknown page", () => "/projects/project-1/extensions/missing/page", "unavailable"],
  ["a deleted canvas", (links: { deletedCanvas: string }) => links.deletedCanvas, "unavailable"],
])("a link to %s shows a notice and stays on the ticket", async (_case, href, message) => {
  const { w, ...links } = await setup();
  expect(openWorkbenchPageLink(w, href(links), origin)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(activePage(w)).toBe("ticket");
  expect(w.notifications.listNotifications().map((notice) => notice.message)).toEqual([
    expect.stringContaining(message),
  ]);
  await w.dispose();
});

test("a same-origin protocol-relative link opens in the workbench", async () => {
  const { w, href } = await setup();
  expect(openWorkbenchPageLink(w, `//workbench.local${href}`, origin)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(activePage(w)).toBe("design");
  await w.dispose();
});

test("a link written before its extension was renamed still opens", async () => {
  const { w, renamedOwnerTicket } = await setup();
  expect(renamedOwnerTicket).toContain("/extensions/pstdio.pstdio-planner/");
  expect(openWorkbenchPageLink(w, renamedOwnerTicket, origin)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(w.pages.store.getState().location?.resource).toMatchObject({ id: "PS-9", extensionId: "pstdio.planner" });
  expect(w.notifications.listNotifications()).toEqual([]);
  await w.dispose();
});

test("a link to a section of a page opens that section", async () => {
  const { w, href } = await setup();
  expect(openWorkbenchPageLink(w, `${href}&tab=layers`, origin)).toBe(true);
  await settle();
  expect(w.pages.store.getState().location).toMatchObject({ page: canvasPage, tab: "layers" });
  await w.dispose();
});

test("only the latest of two quick link activations navigates", async () => {
  const pending = new Map<string, () => void>();
  const { w, link } = await setup(
    (resource) => new Promise((resolve) => pending.set(resource.id, () => resolve(true))),
  );
  expect(openWorkbenchPageLink(w, link({ ...canvas, id: "first" }), origin)).toBe(true);
  expect(openWorkbenchPageLink(w, link({ ...canvas, id: "second" }), origin)).toBe(true);
  pending.get("first")!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(activePage(w)).toBe("ticket");
  pending.get("second")!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(w.pages.store.getState().location?.resource).toMatchObject({ type: "canvas", id: "second" });
  await w.dispose();
});

test("an unqualified canvas link is checked by the owner its page accepts, not a same-named kind", async () => {
  // Another extension's "canvas" kind, registered first, would report every canvas as present.
  const { w, link } = await setup(undefined, (w) =>
    w.resources.registerKind({ kind: "canvas", extensionId: "acme.boards", label: "Board", lookup: async (r) => r }),
  );
  expect(openWorkbenchPageLink(w, link({ type: "canvas", id: "removed-flow" }), origin)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(activePage(w)).toBe("ticket");
  expect(w.notifications.listNotifications().map((notice) => notice.message)).toEqual([
    expect.stringContaining("unavailable"),
  ]);
  await w.dispose();
});

test("a superseded link's failed lookup shows no error after the newer link opens", async () => {
  const pending = new Map<string, { resolve(): void; reject(): void; signal?: AbortSignal }>();
  const { w, link } = await setup(
    (resource) =>
      new Promise((resolve, reject) =>
        pending.set(resource.id, { resolve: () => resolve(true), reject: () => reject(new Error("Owner failed")) }),
      ),
  );
  openWorkbenchPageLink(w, link({ ...canvas, id: "first" }), origin);
  openWorkbenchPageLink(w, link({ ...canvas, id: "second" }), origin);
  pending.get("second")!.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  pending.get("first")!.reject();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(w.pages.store.getState().location?.resource).toMatchObject({ type: "canvas", id: "second" });
  expect(w.notifications.listNotifications()).toEqual([]);
  await w.dispose();
});
