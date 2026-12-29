import { describe, expect, test } from "bun:test";
import {
  defineMode,
  defineNavigationItem,
  definePlacement,
  defineResourceKind,
  type NavigationTarget,
  type PageContribution,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { defineExtension, definePage, defineView } from "../../test-utils/host-format";
import { createWorkbenchExtensionMetadata } from "../../workbench/metadata/workbench-extension-metadata";
import { canonicalNavigationOwners } from "../canonical-navigation-owners";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

const mode = workbenchModes.project;
const extensionId = "example.lab";
const viewOf = (id: string, title: string, icon?: string) =>
  defineView({ id, title, icon, body: { kind: "webview", entry: packageAsset(`./${id}.tsx`, "file:///fake/lab/") } });
const parcel = defineResourceKind({ id: "parcel", label: "Parcel" });
const truck = defineResourceKind({ id: "truck", label: "Truck" });
const overview = viewOf("overview", "Overview", "gauge");
const history = viewOf("history", "History");
const label = viewOf("label", "Label");
const nothing = viewOf("nothing", "No parcel");
const views = [overview, history, label, nothing];
const home = definePage({
  id: "home",
  title: "Home",
  path: "home",
  mode,
  main: { kind: "view", view: overview.ref, cardinality: "one" },
  slots: [],
});

const source = (name: string, definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  packagePath: `/fake/${name}`,
  sourcePath: `/fake/${name}/extension.ts`,
  sourceKind: "local_path",
  manifest: {
    id: `example.${name}`,
    name,
    version: "1.0.0",
    publisher: "example",
    main: "./extension.ts",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  },
  definition,
});
const load = (page: Partial<PageContribution>, extra: Partial<LoadedExtensionSource["definition"]> = {}) => {
  const legacy = definePage({
    id: "depot",
    title: "Depot",
    path: "depot",
    mode,
    main: { kind: "panels" },
    slots: [],
    ...page,
  });
  const runtime = normalizeExtensionSources([
    source("lab", defineExtension({ resourceKinds: [parcel, truck], views, ...extra, pages: [home, legacy] })),
  ]);
  const metadata = workbenchExtensionMetadataSchema.parse(
    JSON.parse(
      JSON.stringify(
        createWorkbenchExtensionMetadata({
          runtime,
          resolveWebview: ({ webview }) => ({ ...webview, runtimeUrl: "/runtime.js", moduleUrl: "/view.js" }),
        }),
      ),
    ),
  );
  const record = metadata.pages[1]!;
  const view = metadata.views.find(({ id }) => record.main.kind === "view" && id.endsWith(`.${record.main.view.id}`));
  return { diagnostics: runtime.diagnostics, metadata, record, view };
};
const staticSlot = (id: string, view: typeof overview, presence: "fixed" | "open" | "closed" = "open") => ({
  id,
  region: "main" as const,
  item: { kind: "view" as const, view: view.ref, presence },
});
const boundSlot = (
  id: string,
  view: typeof overview,
  { ref: kind }: Pick<typeof parcel, "ref"> = parcel,
  cardinality: "one" | "many" = "one",
) => ({
  id,
  region: "main" as const,
  item: { kind: "binding" as const, binding: { kinds: [kind], view: view.ref, cardinality } },
});
const sections = (view: ReturnType<typeof load>["view"]) => (view?.body.kind === "tabs" ? view.body : undefined);

describe("pages that declare tabs", () => {
  test("a page view keeps its view, whatever its tabs were", () => {
    const { diagnostics, record } = load({
      parent: home.ref,
      resource: { kinds: [parcel.ref] },
      main: { kind: "view", view: label.ref, cardinality: "many", presentation: "tabs", empty: nothing.ref },
    });
    expect(diagnostics).toEqual([]);
    expect(record.main).toMatchObject({ kind: "view", view: { id: "label" }, empty: { id: "nothing" } });
  });

  test("tabs in Main become the sections of one view, and the landing tab the default", () => {
    const { diagnostics, record, view } = load({
      main: { kind: "panels", landing: "past" },
      slots: [{ ...staticSlot("past", history), order: 2 }, staticSlot("now", overview)],
    });
    expect(diagnostics).toEqual([]);
    expect(record.slots).toEqual([]);
    expect(sections(view)).toMatchObject({
      default: "past",
      tabs: [
        { id: "now", title: "Overview", icon: "gauge", view: { extensionId, id: "overview" } },
        { id: "past", title: "History", view: { extensionId, id: "history" } },
      ],
    });
  });

  test("a view that already has the generated name keeps it, and the page's view gets another", () => {
    const { diagnostics, record, metadata } = load(
      { slots: [staticSlot("now", overview), staticSlot("past", history)] },
      { views: [...views, viewOf("depot.page-view", "Mine")] },
    );
    expect(diagnostics).toEqual([]);
    expect(record.main).toMatchObject({ kind: "view", view: { id: "depot.page-view-page" } });
    const ids = metadata.views.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("a page without a landing tab starts with its fixed tab, or else with one that was open", () => {
    const main = { kind: "panels" as const };
    const defaultOf = (slots: PageContribution["slots"]) => sections(load({ main, slots }).view)?.default;
    expect(defaultOf([staticSlot("now", overview), staticSlot("past", history, "fixed")])).toBe("past");
    expect(defaultOf([staticSlot("now", overview, "closed"), staticSlot("past", history)])).toBe("past");
  });

  test("a single tab becomes the page's own view", () => {
    expect(load({ slots: [staticSlot("now", overview)] }).record.main).toMatchObject({ view: { id: "overview" } });
  });

  test("a page view stays the first section when Main had tabs beside it", () => {
    const { view } = load({
      main: { kind: "view", view: overview.ref, cardinality: "one" },
      slots: [staticSlot("past", history)],
    });
    expect(sections(view)).toMatchObject({ default: "main", tabs: [{ id: "main" }, { id: "past" }] });
  });

  test("a tab for the page's resource shows it, and one for another kind of resource is dropped", () => {
    const { diagnostics, record } = load({
      resource: { kinds: [parcel.ref] },
      main: { kind: "panels", empty: nothing.ref },
      slots: [boundSlot("parcel", label, parcel, "many"), boundSlot("truck", history, truck, "many")],
    });
    expect(diagnostics).toEqual([]);
    expect(record.main).toMatchObject({ view: { id: "label" }, empty: { id: "nothing" } });
  });

  test("a landing panel's view opens in the page, and the panel itself in Side", () => {
    const viewer = definePlacement({
      id: "viewer",
      mode,
      region: "main",
      addableIn: ["main"],
      item: { kind: "binding", binding: { kinds: [parcel.ref], view: label.ref } },
    });
    const { diagnostics, metadata, record } = load(
      { resource: { kinds: [parcel.ref] }, main: { kind: "panels", landing: viewer.ref } },
      { placements: [viewer] },
    );
    expect(diagnostics).toEqual([]);
    expect(record.main).toMatchObject({ view: { id: "label" } });
    expect(metadata.placements[0]).toMatchObject({ region: "side", addableIn: ["side"] });
  });

  test("a page without any content still loads, with its placeholder when it has one", () => {
    expect(load({}).diagnostics).toEqual([]);
    expect(sections(load({}).view)?.tabs).toEqual([]);
    expect(load({ main: { kind: "panels", empty: nothing.ref } }).record.main).toMatchObject({
      view: { id: "nothing" },
    });
  });
});

describe("panels that a page declares", () => {
  test("become panels of its view; one that follows the chosen item opens instead of the others", () => {
    const { diagnostics, record, view } = load({
      parent: home.ref,
      resource: { kinds: [parcel.ref] },
      main: { kind: "view", view: label.ref, cardinality: "one" },
      slots: [
        { ...staticSlot("past", history), region: "side" },
        { ...boundSlot("follower", history), region: "side", openOn: "page-resource" },
        { ...boundSlot("details", overview), region: "secondary" },
        { ...boundSlot("truck", overview, truck), region: "side" },
      ],
    });
    expect(diagnostics).toEqual([]);
    expect(record.main).toMatchObject({ view: { id: "depot.page-view" } });
    expect(view).toMatchObject({ title: "Label", body: { kind: "webview" } });
    expect(view?.content).toMatchObject([
      { kind: "body" },
      { kind: "panel", id: "past", side: "right", defaultOpen: false, view: { id: "history" } },
      { kind: "panel", id: "follower", side: "right", defaultOpen: true, view: { id: "history" } },
      { kind: "panel", id: "details", side: "right", defaultOpen: false, view: { id: "overview" } },
    ]);
  });

  test("stand beside the sections of a page with tabs", () => {
    const { view } = load({
      slots: [
        staticSlot("now", overview),
        staticSlot("past", history),
        { ...staticSlot("label", label), region: "side" },
      ],
    });
    expect(sections(view)?.tabs).toHaveLength(2);
    expect(view?.content).toMatchObject([{ kind: "body" }, { kind: "panel", id: "label" }]);
  });

  test("keep the menus of the view they are added to", () => {
    const { metadata } = load(
      {
        main: { kind: "view", view: label.ref, cardinality: "one" },
        slots: [{ ...staticSlot("past", history), region: "side" }],
      },
      {
        viewMenus: [
          {
            id: "outline",
            ref: { kind: "view-menu", id: "outline" },
            owner: label.ref,
            view: overview.ref,
            side: "left",
          },
        ],
      } as never,
    );
    expect(metadata.viewMenus.map(({ owner }) => owner.id)).toEqual(["label", "depot.page-view"]);
  });
});

describe("mistakes in a page that declares tabs", () => {
  const beside = { ...staticSlot("past", history), region: "side" as const };

  test("are reported and do not stop the other extensions", () => {
    const broken = { ...label, body: undefined } as never;
    const withoutBody = load({ main: { kind: "view", view: label.ref, cardinality: "one" }, slots: [beside] }, {
      views: [overview, history, broken, nothing],
    } as never);
    expect(withoutBody.metadata.pages[0]?.id).toBe(`${extensionId}.page.home`);
    expect(withoutBody.diagnostics.length).toBeGreaterThan(0);

    const viewer = { id: "viewer", ref: { kind: "placement", id: "viewer" }, mode, region: "main" } as never;
    const withoutItem = load(
      { main: { kind: "panels", landing: { kind: "placement", id: "viewer" } } },
      { placements: [viewer] },
    );
    expect(withoutItem.metadata.pages[0]?.id).toBe(`${extensionId}.page.home`);
    expect(withoutItem.diagnostics.length).toBeGreaterThan(0);
  });

  test("name the page's panel when it shows another extension's view", () => {
    const foreign = { ...history, ref: { ...history.ref, extensionId: "example.other" } };
    const { diagnostics, record, view } = load({
      slots: [staticSlot("now", overview), { ...staticSlot("theirs", foreign), region: "side" }],
    });
    expect(diagnostics).toMatchObject([
      { code: "extension_page_panel_invalid", metadata: { fieldPath: "pages.depot.slots.theirs" } },
    ]);
    expect(record.main).toMatchObject({ view: { id: "overview" } });
    expect(view?.content).toBeUndefined();
  });

  test("a tab called main keeps its id beside the page's view", () => {
    const { view } = load({
      main: { kind: "view", view: overview.ref, cardinality: "one" },
      slots: [staticSlot("main", history)],
    });
    expect(sections(view)).toMatchObject({
      tabs: [
        { id: "main-page", view: { id: "overview" } },
        { id: "main", view: { id: "history" } },
      ],
    });
  });
});

test("a mode that only offered Main gets Side for a panel that moved there", () => {
  const review = defineMode({ id: "review", label: "Review", regions: ["main"] });
  const tool = definePlacement({
    id: "tool",
    mode: review.ref,
    region: "main",
    item: { kind: "view", view: label.ref, presence: "open" },
  });
  const { diagnostics, metadata } = load({}, { modes: [review], placements: [tool] });
  expect(diagnostics).toEqual([]);
  expect(metadata.modes[0]?.regions).toEqual(["main", "side"]);
  expect(review.regions).toEqual(["main"]);
});

test("a mode gets that Side also when its extension loads after the panel's", () => {
  const review = defineMode({ id: "review", label: "Review", regions: ["main"] });
  const tool = definePlacement({
    id: "tool",
    mode: { ...review.ref, extensionId: "example.modes" },
    region: "main",
    item: { kind: "view", view: label.ref, presence: "open" },
  });
  const { modes } = normalizeExtensionSources([
    source("lab", defineExtension({ views, placements: [tool] })),
    source("modes", defineExtension({ modes: [review] })),
  ]);
  expect(modes[0]?.contribution.regions).toEqual(["main", "side"]);
});

describe("links to a page's tab", () => {
  const page = { kind: "page" as const, id: "depot" };
  const panel = { kind: "page-slot" as const, page, id: "past" };

  test("open the page at that section", () => {
    const { diagnostics, metadata } = load(
      { slots: [staticSlot("now", overview), staticSlot("past", history)] },
      {
        navigationItems: [
          defineNavigationItem({ id: "past", owner: mode, label: "Past", action: { kind: "panel", panel } }),
        ],
      },
    );
    expect(diagnostics).toEqual([]);
    expect(metadata.navigationItems[0]?.action).toEqual({ kind: "page", page: { ...page, extensionId }, tab: "past" });
  });

  test("keep the resource that a link with several targets opens", () => {
    const resource = { type: "parcel", id: "P-1" };
    expect(
      canonicalNavigationOwners({
        kind: "compound",
        targets: [
          { kind: "page", page, resource },
          { kind: "panel", panel },
        ],
      }),
    ).toMatchObject({ kind: "compound", targets: [{ kind: "page", page, resource, tab: "past" }] });
    expect(canonicalNavigationOwners({ kind: "panel", panel, resource, open: "pin" })).toEqual({
      kind: "page",
      page,
      resource,
      tab: "past",
      parent: undefined,
    });
  });

  test("tell pages of different extensions with the same name apart", () => {
    const foreign = { ...page, extensionId: "example.other" };
    const own = { ...page, extensionId };
    const { targets } = canonicalNavigationOwners({
      kind: "compound",
      targets: [
        { kind: "page", page: own },
        { kind: "page", page: foreign },
        { kind: "panel", panel: { ...panel, page: foreign } },
      ],
    }) as Extract<NavigationTarget, { kind: "compound" }>;
    expect(targets.map((target) => target.kind === "page" && [target.page.extensionId, target.tab])).toEqual([
      [extensionId, undefined],
      ["example.other", "past"],
    ]);
  });

  test("treat a page without an owner as the extension's own", () => {
    const { metadata } = load(
      { slots: [staticSlot("now", overview), staticSlot("past", history)] },
      {
        navigationItems: [
          defineNavigationItem({
            id: "past",
            owner: mode,
            label: "Past",
            action: {
              kind: "compound",
              targets: [
                { kind: "page", page },
                { kind: "panel", panel: { ...panel, page: { ...page, extensionId } } },
              ],
            },
          }),
        ],
      },
    );
    expect(metadata.navigationItems[0]?.action).toEqual({
      kind: "compound",
      targets: [{ kind: "page", page: { ...page, extensionId }, tab: "past" }],
    });
  });
});
