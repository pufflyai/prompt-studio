import { expect, test } from "bun:test";
import { modePanelFixture, pageRef } from "../../core/controllers/page-runtime/mode-panel-state.fixture";
import { retainRecentViewPlacements } from "../../react/region/retained-view-lifetime";
import { getBridgeWebviewHostEventPublisher } from "./bridge-webview-renderer";
import { withFrameSignal } from "./webview-command-streams";

test("leaving a loading preview releases its cancelled view before returning", async () => {
  const { w, open, navigate } = modePanelFixture();
  open("loading-canvas", "main");
  const instance = w.layout.listPanelInstances("main").find((p) => p.resource?.id === "loading-canvas")!;
  const events = getBridgeWebviewHostEventPublisher(w, instance);
  events.bind(() => {});
  const loaded = Promise.withResolvers<void>();
  let signal!: AbortSignal;
  const pending = withFrameSignal(events, async (current) => {
    signal = current;
    await loaded.promise;
    current.throwIfAborted();
    return "ready";
  });
  const initial = {
    placements: [w.layout.getLayout().regions.main.widgets.find((p) => p.widgetId === instance.instanceId)!],
    expires: new Map<string, number>(),
  };
  navigate("alpha-list");
  loaded.resolve();
  try {
    expect(signal.aborted).toBe(true);
    const retained = retainRecentViewPlacements(initial, [], new Set(["document"]), new Set(), 0);
    expect(retained.placements).toEqual([]);
    open("loading-canvas", "main");
    const reopened = w.layout.listPanelInstances("main").find((p) => p.resource?.id === "loading-canvas")!;
    const nextEvents = getBridgeWebviewHostEventPublisher(w, reopened);
    expect(
      await withFrameSignal(nextEvents, async (current) => {
        current.throwIfAborted();
        return "ready";
      }),
    ).toBe("ready");
  } finally {
    await pending.catch(() => {});
    await w.dispose();
  }
});

test("a retained static tab keeps the same read authority while its resource page is hidden", async () => {
  const { w, navigate } = modePanelFixture(new Map(), true, [
    {
      id: "reader",
      ref: pageRef("reader"),
      path: "reader",
      modeId: "alpha",
      parentId: "alpha",
      resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
      main: { kind: "panels", landing: "summary" },
      slots: [
        {
          id: "summary",
          region: "main",
          item: { kind: "view", view: { kind: "view", id: "document" }, presence: "open" },
        },
      ],
    },
  ]);
  try {
    expect(navigate("reader", "a").ok).toBe(true);
    const placement = w.layout.getActivePanel("main")!;
    expect(placement.resource?.id).toBe("a");
    const read = w.viewers.captureDataContext(placement.placementIdentity);
    expect(read.isViewerCurrent?.()).toBe(true);

    expect(navigate("alpha").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(true);
    const whileHidden = w.viewers.captureDataContext(placement.placementIdentity);
    expect(whileHidden.isViewerCurrent?.()).toBe(true);
    expect(navigate("reader", "a").ok).toBe(true);
    expect(whileHidden.isViewerCurrent?.()).toBe(true);

    expect(navigate("alpha").ok).toBe(true);
    w.resources.removed(placement.resource!);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(false);
    expect(navigate("reader", "a").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
  } finally {
    await w.dispose();
  }
});

test("closing the current static tab revokes reads even if another contextual page has the same slot", async () => {
  const { w } = modePanelFixture(new Map(), true, [
    {
      id: "reader",
      ref: pageRef("reader"),
      path: "reader",
      modeId: "alpha",
      main: { kind: "panels", landing: "summary" },
      slots: ["summary", "extra"].map((id) => ({
        id,
        region: "main",
        item: { kind: "view", view: { kind: "view", id: "document" }, presence: "open" },
      })),
    },
  ]);
  const navigate = (parent: string) =>
    w.pageLocations.navigate({ kind: "page", page: pageRef("reader"), parent: { page: pageRef(parent) } });
  try {
    expect(navigate("alpha").ok).toBe(true);
    const placement = w.layout
      .listPanelInstances("main")
      .find((panel) => panel.placementIdentity?.kind === "page" && panel.placementIdentity.slotId === "extra")!;
    const read = w.viewers.captureDataContext(placement.placementIdentity);
    expect(navigate("alpha-list").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(true);
    await w.closePlacement(placement.placementIdentity!);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(false);

    expect(navigate("alpha").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
  } finally {
    await w.dispose();
  }
});
