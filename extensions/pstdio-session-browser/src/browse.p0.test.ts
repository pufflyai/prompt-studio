import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { browse, browsePage, browseWidget, pinDroppedSession, search } from "./browse";
import { sessionNickname } from "./session-nickname";
import { sessionPinsIndex, setSessionPinned } from "./session-pins";

test("activity-ordered sessions keep date headings unique when older requests finish or change today", async () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const earlier = new Date(yesterday);
  earlier.setDate(earlier.getDate() - 1);
  const items = [
    {
      id: "finished",
      startedBy: "automation",
      lastRequestStarted: yesterday.toISOString(),
      lastRequestEnded: today.toISOString(),
    },
    { id: "started", startedBy: "agent", lastRequestStarted: today.toISOString(), lastRequestEnded: null },
    { id: "renamed", lastRequestStarted: yesterday.toISOString(), updatedAt: today.toISOString() },
    { id: "older", lastRequestStarted: yesterday.toISOString(), lastRequestEnded: null },
  ].map((session) => ({
    title: session.id,
    status: "completed",
    createdAt: earlier.toISOString(),
    updatedAt: yesterday.toISOString(),
    lastRequestEnded: yesterday.toISOString(),
    ...session,
  }));
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: { sessions: { query: async () => ({ items: items as never, nextCursor: null }) } },
  });
  const sections = await browse(ctx, { renderer: { rendererId: "list" } });
  const nodes = sections.find((section) => section.id === "sessions")!.nodes;
  expect(nodes.find((node) => node.id === "finished")?.tags).toMatchObject([
    { icon: "clock", tooltip: expect.any(String) },
  ]);
  expect(nodes.find((node) => node.id === "started")?.tags).toMatchObject([
    { icon: "bot", tooltip: expect.any(String) },
  ]);
  expect(nodes.find((node) => node.id === "renamed")?.tags).toBeUndefined();
  expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
  expect(nodes.map((node) => node.resource?.id ?? node.label)).toEqual([
    { $l10n: "sessions.today", default: "Today" },
    "finished",
    "started",
    "renamed",
    { $l10n: "sessions.yesterday", default: "Yesterday" },
    "older",
  ]);
});

test("browsing and search use bounded public queries, workspace scope and cursor pages", async () => {
  const queries: unknown[] = [];
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        query: async (input) => {
          queries.push(input);
          return { items: [], nextCursor: input?.workspaceId && !input?.cursor ? "next" : null };
        },
      },
    },
  });
  const renderer = { rendererId: "list", resource: { type: "workspace", id: "workspace" } };
  const sections = await browse(ctx, { renderer, filter: "needle" });
  expect(queries).toEqual([{ limit: 50, orderBy: "lastActivity", workspaceId: "workspace", search: "needle" }]);
  const group = sections.find((section) => section.id === "sessions")!.nodes[0]!;
  expect(group.nextCursor).toBe("next");
  const page = await browsePage(ctx, {
    renderer,
    filter: "needle",
    cursor: group.nextCursor!,
    parent: { kind: "node", node: group },
  });
  expect(page).toEqual({ nodes: [], nextCursor: undefined });
  expect(queries.at(-1)).toEqual({
    limit: 50,
    orderBy: "lastActivity",
    workspaceId: "workspace",
    search: "needle",
    cursor: "next",
  });
  await search.query(ctx, { query: "exact", limit: 5, providerId: "sessions", renderer });
  expect(queries.at(-1)).toEqual({ limit: 5, orderBy: "lastActivity", search: "exact" });
  expect(queries).toHaveLength(3);
});

test("workspace sessions keep the contextual page and open chat in shared Side preview", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        query: async () => ({
          items: [
            { id: "s", title: "Saved", status: "completed", updatedAt: new Date().toISOString(), workspaceId: "w" },
          ] as never,
          nextCursor: null,
        }),
      },
    },
  });
  const sections = await browse(ctx, { renderer: { rendererId: "list", resource: { type: "workspace", id: "w" } } });
  const group = sections
    .find((section) => section.id === "sessions")!
    .nodes.find((node) => node.id === "workspace-sessions");
  expect(group).toMatchObject({ collapsible: true, canHide: true });
  expect(group?.children?.find((node) => node.resource?.id === "s")).toMatchObject({
    target: { kind: "panel", open: "preview", resource: { extensionId: "pstdio", id: "s" } },
  });
});

test("project history pages preserve ordering and date identities through exhaustion", async () => {
  const sessions = Array.from({ length: 121 }, (_, index) => ({
    id: `s${index}`,
    title: `Session ${index}`,
    status: "completed",
    updatedAt: "2026-11-09T10:00:00Z",
  }));
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        query: async (input = {}) => {
          expect(input.limit).toBe(50);
          const start = Number(input.cursor ?? 0);
          return {
            items: sessions.slice(start, start + 50) as never,
            nextCursor: start + 50 < sessions.length ? `${start + 50}` : null,
          };
        },
      },
    },
  });
  const renderer = { rendererId: "list" };
  const first = (await browse(ctx, { renderer })).find((section) => section.id === "sessions")!;
  expect(first.nextCursor).toBe("50");
  const second = await browsePage(ctx, {
    renderer,
    cursor: first.nextCursor!,
    parent: { kind: "section", id: first.id },
  });
  const third = await browsePage(ctx, {
    renderer,
    cursor: second.nextCursor!,
    parent: { kind: "section", id: first.id },
  });
  expect(third.nextCursor).toBeUndefined();
  expect(
    [first, second, third].flatMap((page) => page.nodes.filter((node) => node.resource).map((node) => node.id)),
  ).toEqual(sessions.map((session) => session.id));
  expect(first.nodes[0]!.id).toBe(second.nodes[0]!.id);
  expect(second.nodes[0]!.id).toBe(third.nodes[0]!.id);
});

test("session resource search follows cursors beyond the public 200-row page limit", async () => {
  const queries: Array<{ limit?: number; cursor?: string; search?: string; orderBy?: string }> = [];
  const sessions = Array.from({ length: 301 }, (_, index) => ({
    id: `s${index}`,
    title: `History ${index}`,
    status: "completed",
    updatedAt: "2026-11-06T00:00:00Z",
  }));
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        query: async (input = {}) => {
          queries.push(input);
          const start = Number(input.cursor ?? 0);
          const end = Math.min(start + Math.min(200, input.limit ?? 50), sessions.length);
          return { items: sessions.slice(start, end) as never, nextCursor: end < sessions.length ? `${end}` : null };
        },
      },
    },
  });
  const result = await search.query(ctx, {
    query: "history",
    limit: 300,
    providerId: "sessions",
    renderer: { rendererId: "list" },
  });
  expect(result.items).toHaveLength(300);
  expect(result.items.at(-1)?.id).toBe("s299");
  expect(queries).toEqual([
    { limit: 200, orderBy: "lastActivity", search: "history" },
    { limit: 100, orderBy: "lastActivity", search: "history", cursor: "200" },
  ]);
});

test("session rows distinguish running sessions from drafts and preserve resource identity", async () => {
  const sessions = [
    { status: "completed" },
    { status: "failed" },
    { status: "cancelled" },
    { status: "disconnected" },
    { status: "queued" },
    { status: "in_progress" },
    { status: "awaiting_input" },
    { status: "completed", lastRequestStarted: null, lastRequestEnded: null },
  ];
  const ctx = makeCommandContext({
    storage: createMemoryStorage({ indexes: [sessionPinsIndex] }),
    params: {},
    overrides: {
      sessions: {
        query: async () => ({
          items: sessions.map((session, index) => ({
            ...session,
            id: `s${index}`,
            title: `Session ${index}`,
            updatedAt: new Date().toISOString(),
          })) as never,
          nextCursor: null,
        }),
      },
    },
  });
  const sections = await browse(ctx, { renderer: { rendererId: "list" } });
  const rows = sections.find((section) => section.id === "sessions")!.nodes.filter((row) => row.resource);
  expect(rows.map((row) => [row.icon, row.iconColor])).toEqual([
    ["circle-check", "fg.success"],
    ["circle-alert", "fg.error"],
    ["circle-stop", "fg.warning"],
    ["circle-pause", "fg.warning"],
    ["clock-alert", "fg.info"],
    ["loader-circle", "fg.info"],
    ["circle-dot", "fg.warning"],
    ["circle-dashed", "fg.muted"],
  ]);
  expect(rows.every((row) => row.resource?.icon === row.icon)).toBe(true);
  const result = await search.query(ctx, {
    query: "",
    limit: 10,
    providerId: "sessions",
    renderer: { rendererId: "list" },
  });
  expect(result.items.map((item) => item.icon ?? "")).toEqual(rows.map((row) => row.icon ?? ""));
});

test("a session outside recent results is searchable by nickname and lists only its title", async () => {
  const nickname = sessionNickname("older");
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      sessions: {
        query: async (input = {}) => ({
          items: input.search
            ? []
            : ([
                {
                  id: input.cursor ? "older" : "new",
                  title: "Same title",
                  status: "completed",
                  updatedAt: "2026-11-06T00:00:00Z",
                },
              ] as never),
          nextCursor: input.cursor ? null : "older",
        }),
      },
    },
  });
  const lookup = (query: string) =>
    search.query(ctx, { query, limit: 1, providerId: "sessions", renderer: { rendererId: "list" } });
  expect((await lookup("")).items[0]?.label).toBe("Same title");
  for (const query of [nickname.slice(0, -2), nickname.toUpperCase()]) {
    const { items } = await lookup(query);
    expect(items).toMatchObject([
      {
        label: "Same title",
        target: { resource: { id: "older", label: "Same title" } },
      },
    ]);
    expect(items[0]?.target).not.toHaveProperty("resource.shorthand");
  }
});

test("pinned sessions reorder by drop position and unpin when dragged out of Pinned", async () => {
  const sessions = ["a", "b", "c", "d"].map((id) => ({
    id,
    title: id,
    status: "completed",
    updatedAt: new Date().toISOString(),
  }));
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      sessions: {
        get: async (id: string) => sessions.find((session) => session.id === id) as never,
        query: async () => ({ items: sessions as never, nextCursor: null }),
      },
    },
  });
  const renderer = { rendererId: "list" };
  const pinnedIds = async () =>
    (await browse(ctx, { renderer }))
      .find((section) => section.id === "pinned")!
      .nodes.filter((node) => node.resource)
      .map((node) => node.id);
  const row = async (id: string) =>
    (await browse(ctx, { renderer })).flatMap((section) => section.nodes).find((node) => node.id === id)!;
  // A legacy pin from before ordering existed has no order and still lists.
  const legacy = ctx.storage.scope({ type: "project" });
  await legacy.records.commit({
    operationId: legacy.ids.create(),
    edits: [{ recordId: legacy.records.id("pin:d"), replace: { pinnedSessionId: "d", pinned: true } }],
  });
  expect(await pinnedIds()).toEqual(["d"]);

  await setSessionPinned(ctx, { sessionId: "a", pinned: true });
  await setSessionPinned(ctx, { sessionId: "b", pinned: true });
  expect(await pinnedIds()).toEqual(["b", "a", "d"]);

  await pinDroppedSession(ctx, { renderer, source: await row("b"), target: await row("d"), position: "after" });
  expect(await pinnedIds()).toEqual(["a", "d", "b"]);
  await pinDroppedSession(ctx, { renderer, source: await row("b"), target: await row("a"), position: "before" });
  expect(await pinnedIds()).toEqual(["b", "a", "d"]);

  // An unpinned session dropped between pinned rows is pinned at that position.
  await pinDroppedSession(ctx, { renderer, source: await row("c"), target: await row("a"), position: "after" });
  expect(await pinnedIds()).toEqual(["b", "a", "c", "d"]);

  // Dropping on the empty tree background, a date heading or an unpinned row unpins.
  await pinDroppedSession(ctx, { renderer, source: await row("c"), position: "inside" });
  const history = (await browse(ctx, { renderer })).find((section) => section.id === "sessions")!.nodes;
  await pinDroppedSession(ctx, { renderer, source: await row("a"), target: history[0]!, position: "inside" });
  await pinDroppedSession(ctx, { renderer, source: await row("b"), target: await row("c"), position: "before" });
  expect(await pinnedIds()).toEqual(["d"]);
});

test("the widget reuses recent sessions and resolves older pins in one bounded query in saved order", async () => {
  const storage = createMemoryStorage({ indexes: [sessionPinsIndex] });
  const project = storage.scope({ type: "project" });
  await project.records.commit({
    operationId: project.ids.create(),
    edits: ["old", "recent", "older", "removed"].map((id, order) => ({
      recordId: project.records.id(`pin:${id}`),
      replace: { pinnedSessionId: id, order, pinned: true },
    })),
  });
  const session = (id: string) => ({ id, title: id, status: "completed", updatedAt: new Date().toISOString() });
  const queries: string[][] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      sessions: {
        query: async (input) => {
          if (!input?.ids) return { items: [session("new"), session("recent")] as never, nextCursor: "more" };
          queries.push(input.ids);
          return { items: [session("older"), session("old")] as never, nextCursor: null };
        },
        get: async () => {
          throw new Error("Opening the widget waited for a single session");
        },
      },
    },
  });
  const [pinned, history] = await browseWidget(ctx, { renderer: { rendererId: "widget-list" } });
  expect(queries).toEqual([["old", "older", "removed"]]);
  expect(pinned!.nodes.map((node) => node.id)).toEqual(["old", "recent", "older"]);
  expect(history!.nodes.filter((node) => node.resource).map((node) => node.id)).toEqual(["new"]);
  expect(history!.nextCursor).toBe("more");
});
