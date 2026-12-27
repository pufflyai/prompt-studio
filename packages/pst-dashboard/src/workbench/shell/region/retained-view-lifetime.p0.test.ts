import { expect, test } from "bun:test";
import { retainRecentViewPlacements } from "./retained-view-lifetime";

const tab = { widgetId: "session", contributionId: "session", viewId: "chat" };
const registered = new Set(["chat"]);
const initial = () => ({ placements: [tab], expires: new Map<string, number>() });

test("closed views preserve reading position and drafts for thirty minutes before unmounting", () => {
  const closed = retainRecentViewPlacements(initial(), [], registered, new Set(), 0);
  expect(closed.placements).toEqual([tab]);
  expect(closed.expires.get("session")).toBe(30 * 60_000);
  expect(retainRecentViewPlacements(closed, [], registered, new Set(), 30 * 60_000 - 1)).toBe(closed);
  expect(retainRecentViewPlacements(closed, [], registered, new Set(), 30 * 60_000).placements).toEqual([]);
});

test("inactive open tabs never expire and reopening a recent view restores its existing instance", () => {
  const cached = initial();
  expect(retainRecentViewPlacements(cached, [], registered, new Set(["session"]), 60 * 60_000)).toBe(cached);
  const closed = retainRecentViewPlacements(cached, [], registered, new Set(), 0);
  const reopened = retainRecentViewPlacements(closed, [{ ...tab }], registered, new Set(["session"]), 10 * 60_000);
  expect(reopened.placements[0]).toBe(tab);
  expect(reopened.expires.size).toBe(0);
  const closedAgain = retainRecentViewPlacements(reopened, [], registered, new Set(), 20 * 60_000);
  expect(closedAgain.expires.get("session")).toBe(50 * 60_000);
});

test("closed previews release their view while open previews and pinned views retain theirs", () => {
  const preview = { ...tab, tabRetention: "preview" as const };
  const previous = { placements: [preview], expires: new Map<string, number>() };
  expect(retainRecentViewPlacements(previous, [], registered, new Set(), 0).placements).toEqual([]);
  expect(retainRecentViewPlacements(previous, [], registered, new Set([tab.widgetId]), 0)).toBe(previous);
  expect(retainRecentViewPlacements(previous, [preview], registered, new Set(), 0)).toBe(previous);
  const pinned = { placements: [{ ...tab, tabRetention: "persistent" as const }], expires: new Map<string, number>() };
  expect(retainRecentViewPlacements(pinned, [], registered, new Set(), 0).placements).toEqual(pinned.placements);
});

test("returning to a cached view preserves mount order before the open placement snapshot catches up", () => {
  const second = { ...tab, widgetId: "second" };
  const previous = { placements: [tab, second], expires: new Map([[tab.widgetId, 30 * 60_000]]) };
  const returned = retainRecentViewPlacements(previous, [{ ...tab }], registered, new Set(["second"]), 100);
  expect(returned.placements).toBe(previous.placements);
  expect(returned.expires.has(tab.widgetId)).toBe(false);
});

test("removing a view contribution releases it immediately while registered chrome retains its owner", () => {
  expect(retainRecentViewPlacements(initial(), [], new Set(), new Set(), 0).placements).toEqual([]);
  expect(retainRecentViewPlacements(initial(), [], registered, undefined, 60 * 60_000).placements).toEqual([tab]);
});

test("a standalone page keeps its live note beyond the closed-view timeout", async () => {
  const { createResourceViewerFixture } = await import(
    "../../model/controllers/resource-viewers/resource-viewer-test-fixture"
  );
  const { w, openMain, other } = createResourceViewerFixture({ tabs: false });
  try {
    await openMain("document");
    const note = w.pages.getContent()!;
    other();
    const current = [w.pages.getContent()!];
    const views = new Set([note.viewId!, current[0].viewId!]);
    const open = w.host.getOpenPlacementIds();
    expect(open.has(note.widgetId)).toBe(false);
    const previous = { placements: [note], expires: new Map<string, number>() };
    const away = retainRecentViewPlacements(previous, current, views, open, 0, w);
    const later = retainRecentViewPlacements(away, current, views, open, 60 * 60_000, w);
    expect(later.placements).toContain(note);
    expect(later.expires.has(note.widgetId)).toBe(false);
  } finally {
    await w.dispose();
  }
});
