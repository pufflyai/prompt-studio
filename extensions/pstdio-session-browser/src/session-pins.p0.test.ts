import { expect, test } from "bun:test";
import { type EventRef, type ExtensionSession, viewDataEvents } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import extension from "../extension";
import { browse, browsePage } from "./browse";
import { nativeSubmissionIndex, readNativeSubmissions, saveNativeSubmission } from "./native-submission";
import {
  pinSession,
  readPinnedSessions,
  readSessionPins,
  sessionPinsChanged,
  sessionPinsIndex,
  setSessionPinned,
} from "./session-pins";

test("dropping onto Pinned persists the first pin and dropping onto a pinned row saves another", async () => {
  const sessions = ["first", "second"].map(
    (id) => ({ id, title: id, updatedAt: "2026-11-10T10:00:00Z", status: "completed" }) as ExtensionSession,
  );
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        get: async (id) => sessions.find((session) => session.id === id) as never,
        query: async () => ({ items: sessions as never, nextCursor: null }),
      },
    },
  });
  const view = extension.views?.find((view) => view.id === "list")?.body;
  if (view?.kind !== "tree" || !view.onMove) throw new Error("Sessions must accept tree drops.");
  const renderer = { rendererId: "sessions" };
  const firstRead = await view.body(ctx, { renderer });
  const group = firstRead.find((section) => section.id === "pinned")?.nodes[0];
  expect(group).toMatchObject({ canDrop: true });
  const history = firstRead.find((section) => section.id === "sessions")!.nodes;
  const first = history.find((node) => node.resource?.id === "first")!;
  const second = history.find((node) => node.resource?.id === "second")!;
  expect(first.canDrag).toBe(true);
  await view.onMove(ctx, { renderer, source: first, position: "inside" });
  expect((await readSessionPins(ctx, sessions)).get("first")).toBe(false);

  await view.onMove(ctx, { renderer, source: first, target: group, position: "inside" });
  const afterPin = await view.body(ctx, { renderer });
  const pinned = afterPin.find((section) => section.id === "pinned")!.nodes;
  const recent = afterPin.find((section) => section.id === "sessions")!.nodes.find((node) => node.resource)!;
  expect(pinned[0].canDrag).toBe(true);
  expect(recent.canDrop).toBe(true);
  expect(pinned[0].metadata?.reorderPreview).toBe(true);
  expect(recent.metadata?.reorderPreview).toBe(false);
  // Dragging a pinned session out onto the empty tree background unpins it.
  await view.onMove(ctx, { renderer, source: pinned[0], position: "inside" });
  expect((await readSessionPins(ctx, sessions)).get("first")).toBe(false);
  await view.onMove(ctx, { renderer, source: first, target: group, position: "inside" });
  expect((await readSessionPins(ctx, sessions)).get("first")).toBe(true);
  await view.onMove(ctx, { renderer, source: pinned[0], target: recent, position: "before" });
  expect((await view.body(ctx, { renderer }))[1].nodes.filter((node) => node.resource).map((node) => node.id)).toEqual([
    "first",
    "second",
  ]);
  await view.onMove(ctx, { renderer, source: first, target: group, position: "inside" });
  expect(pinned).toMatchObject([{ id: "first", canDrop: true }]);
  await view.onMove(ctx, { renderer, source: second, target: pinned[0], position: "after" });
  await view.onMove(ctx, { renderer, source: pinned[0], target: group, position: "inside" });
  const sections = await view.body(ctx, { renderer });
  expect(sections.find((section) => section.id === "pinned")!.nodes.map((node) => node.id)).toEqual([
    "first",
    "second",
  ]);
  const emptyHistory = sections.find((section) => section.id === "sessions")!.nodes;
  expect(emptyHistory.filter((node) => node.resource)).toHaveLength(0);
  expect(emptyHistory[0]?.canDrop).toBe(true);
  await view.onMove(ctx, { renderer, source: pinned[0], target: emptyHistory[0], position: "inside" });
  expect((await readSessionPins(ctx, sessions)).get("first")).toBe(false);
});

test("a pinned older session appears above recent results and can be unpinned", async () => {
  const old = { id: "old", title: "Old", updatedAt: "2026-10-01T10:00:00Z", status: "completed" } as ExtensionSession;
  const recent = { ...old, id: "recent", title: "Recent", updatedAt: "2026-11-10T10:00:00Z" };
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        get: async () => old as never,
        query: async (input) => ({ items: (input?.ids ? [old] : [recent]) as never, nextCursor: null }),
      },
    },
  });
  await pinSession.run(ctx, { sessionId: "old", pinned: true });
  const sections = await browse(ctx, { renderer: { rendererId: "sessions" } });
  expect(sections[0]?.nodes[0]?.resource?.id).toBe("old");
  expect(sections[1]?.nodes.find((n) => n.resource)?.resource?.id).toBe("recent");
  await pinSession.run(ctx, { sessionId: "old", pinned: false });
  expect((await browse(ctx, { renderer: { rendererId: "sessions" } }))[0]?.nodes[0]?.resource).toBeUndefined();
});

test("pinned sessions paginate and respect workspace search", async () => {
  const sessions = Array.from(
    { length: 55 },
    (_, i) =>
      ({
        id: String(i).padStart(2, "0"),
        title: `Session ${i}`,
        workspaceId: "workspace",
        updatedAt: "2026-11-10T10:00:00Z",
        status: "completed",
      }) as ExtensionSession,
  );
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        get: async (id) => sessions.find((s) => s.id === id) as never,
        query: async (input) => ({
          items: sessions.filter((session) => input?.ids?.includes(session.id)) as never,
          nextCursor: null,
        }),
      },
    },
  });
  for (const session of sessions) await pinSession.run(ctx, { sessionId: session.id, pinned: true });
  const renderer = { rendererId: "sessions" };
  const sections = await browse(ctx, { renderer });
  const group = sections[0];
  expect(group.nodes).toHaveLength(50);
  const second = await browsePage(ctx, {
    renderer,
    parent: { kind: "section", id: group.id },
    cursor: group.nextCursor!,
  });
  expect(second.nodes).toHaveLength(5);
  expect(second.nextCursor).toBeUndefined();
  expect((await browse(ctx, { renderer, filter: "Session 10" }))[0].nodes[0].resource?.id).toBe("10");
  expect(
    (await browse(ctx, { renderer: { ...renderer, resource: { type: "workspace", id: "another" } } }))[0].nodes.filter(
      (node) => node.resource,
    ),
  ).toEqual([]);
  await pinSession.run(ctx, { sessionId: sessions[0].id, pinned: false });
  expect((await readSessionPins(ctx, [sessions[0]])).get(sessions[0].id)).toBe(false);
});

test("pinning a session preserves its native conversation inputs", async () => {
  const session = { id: "s", title: "Session", status: "completed" } as ExtensionSession;
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex, nativeSubmissionIndex] }),
    params: {},
    overrides: { sessions: { get: async () => session as never } },
  });
  await pinSession.run(ctx, { sessionId: session.id, pinned: true });
  expect(await readNativeSubmissions(ctx, session.id)).toEqual([]);
  const draft = { text: "Keep this input", attachments: [], values: {} };
  await saveNativeSubmission(
    ctx,
    session.id,
    { draft, operation: { kind: "command", text: `/compact ${draft.text}` } },
    null,
    false,
  );
  expect((await readNativeSubmissions(ctx, session.id))[0]?.body.draft).toEqual(draft);
  await pinSession.run(ctx, { sessionId: session.id, pinned: false });
  expect((await readNativeSubmissions(ctx, session.id))[0]?.body.draft).toEqual(draft);
});

test("pinning a resource updates its project-wide navigation state", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const session = {
    id: "scoped",
    title: "Scoped",
    status: "completed",
    updatedAt: "2026-11-11T18:00:00Z",
  } as ExtensionSession;
  const overrides = { sessions: { get: async () => session as never } };
  const browseContext = makeCommandContext({ storage, params: {}, overrides });
  const resourceContext = makeCommandContext({
    storage: storage.scope({ type: "resource", resource: { type: "session", id: session.id } }),
    params: {},
    overrides,
  });
  await pinSession.run(resourceContext, { sessionId: session.id, pinned: true });
  expect((await readSessionPins(browseContext, [session])).get(session.id)).toBe(true);
});

test("pin changes do not announce conversation changes", async () => {
  const session = { id: "s", title: "Session", updatedAt: "2026-11-10T10:00:00Z" } as ExtensionSession;
  const events: (string | EventRef)[] = [];
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: { get: async () => session as never },
      events: {
        emit: async (event) => {
          events.push(event);
          return { delivered: 0 };
        },
      },
    },
  });
  await pinSession.run(ctx, { sessionId: session.id, pinned: true });
  await pinSession.run(ctx, { sessionId: session.id, pinned: false });
  expect(events).toHaveLength(2);
  expect(events).not.toContainEqual(viewDataEvents.sessionsChanged);
  expect(
    events.every((event) => typeof event !== "string" && event.extensionId === "pstdio.pstdio-session-browser"),
  ).toBe(true);
});

test("reordering never restores a neighbour another client unpinned after the index query", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: { sessions: { get: async (id) => ({ id }) as never } },
  });
  await setSessionPinned(ctx, { sessionId: "b", pinned: true });
  await setSessionPinned(ctx, { sessionId: "a", pinned: true });
  const project = storage.scope({ type: "project" });
  const query = project.records.query;
  project.records.query = async (input) => {
    const page = await query(input);
    await setSessionPinned(ctx, { sessionId: "b", pinned: false });
    return page;
  };
  const racing = { ...ctx, storage: { ...storage, scope: () => project } };
  await setSessionPinned(racing, { sessionId: "a", pinned: true, placement: { after: "b" } });
  expect(await readSessionPins(ctx, [{ id: "a" }, { id: "b" }])).toEqual(
    new Map([
      ["a", true],
      ["b", false],
    ]),
  );
});

test("a failed second batch still announces the pins saved by the first", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const project = storage.scope({ type: "project" });
  await project.records.commit({
    operationId: project.ids.create(),
    edits: Array.from({ length: 100 }, (_, order) => ({
      recordId: project.records.id(`pin:${order}`),
      replace: { pinnedSessionId: String(order), pinned: true, order },
    })),
  });
  const commit = project.records.commit;
  let batches = 0;
  project.records.commit = async (group) => {
    if (++batches === 2) throw new Error("Order changed");
    return commit(group);
  };
  const events: (string | EventRef)[] = [];
  const ctx = makeCommandContext({
    storage: { ...storage, scope: () => project },
    params: {},
    overrides: {
      sessions: { get: async (id) => ({ id }) as never },
      events: {
        emit: async (event) => {
          events.push(event);
          return { delivered: 0 };
        },
      },
    },
  });
  await expect(setSessionPinned(ctx, { sessionId: "new", pinned: true })).rejects.toThrow(
    "Only part of the pinned session order was saved",
  );
  expect((await readSessionPins(ctx, [{ id: "new" }])).get("new")).toBe(true);
  expect(events).toEqual([sessionPinsChanged]);
});

test("pinning preserves an intervening reorder even if the index returned the old order", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      sessions: {
        get: async (id) => ({ id }) as never,
        query: async (input) => ({ items: input?.ids?.map((id) => ({ id })) as never, nextCursor: null }),
      },
    },
  });
  await setSessionPinned(ctx, { sessionId: "b", pinned: true });
  await setSessionPinned(ctx, { sessionId: "a", pinned: true });
  const project = storage.scope({ type: "project" });
  const query = project.records.query;
  project.records.query = async (input) => {
    const page = await query(input);
    await setSessionPinned(ctx, { sessionId: "a", pinned: true, placement: { after: "b" } });
    return page;
  };
  const racing = { ...ctx, storage: { ...storage, scope: () => project } };
  await setSessionPinned(racing, { sessionId: "c", pinned: true });
  expect((await readPinnedSessions(ctx)).items.map((session) => session.id)).toEqual(["c", "b", "a"]);
});

test("shuffled pin reads display and renumber ties by ID with legacy pins last", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const project = storage.scope({ type: "project" });
  await project.records.commit({
    operationId: project.ids.create(),
    edits: Object.entries({ a: undefined, b: undefined, c: 1, d: 1, e: 0 }).map(([id, order]) => ({
      recordId: project.records.id(`pin:${id}`),
      replace: {
        pinnedSessionId: id,
        pinned: true,
        ...(order === undefined ? {} : { order }),
      },
    })),
  });
  const read = project.records.readMany;
  project.records.readMany = async (ids) => (await read(ids)).reverse();
  const ctx = makeCommandContext({
    storage: { ...storage, scope: () => project },
    params: {},
    overrides: {
      sessions: {
        get: async (id) => ({ id }) as never,
        query: async (input) => ({ items: input?.ids?.map((id) => ({ id })) as never, nextCursor: null }),
      },
    },
  });
  const ids = async () => (await readPinnedSessions(ctx)).items.map((session) => session.id);
  expect(await ids()).toEqual(["e", "c", "d", "a", "b"]);
  await setSessionPinned(ctx, { sessionId: "a", pinned: true, placement: { before: "c" } });
  expect(await ids()).toEqual(["e", "a", "c", "d", "b"]);
});

test("pinning during the first read leaves the only recent session visible", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const session = { id: "recent", title: "Recent", updatedAt: "2026-12-26T14:00:00Z", status: "completed" };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      sessions: {
        get: async () => session as never,
        query: async () => ({ items: [session] as never, nextCursor: null }),
      },
    },
  });
  const project = storage.scope({ type: "project" });
  const query = project.records.query;
  project.records.query = async (input) => {
    const page = await query(input);
    await setSessionPinned(ctx, { sessionId: session.id, pinned: true });
    return page;
  };
  const racing = { ...ctx, storage: { ...storage, scope: () => project } };
  const sections = await browse(racing, { renderer: { rendererId: "sessions" } });
  expect(sections.find((section) => section.id === "pinned")?.nodes[0]?.resource?.id).toBe(session.id);
  expect(sections.flatMap((section) => section.nodes).filter((node) => node.resource)).toHaveLength(1);
});
