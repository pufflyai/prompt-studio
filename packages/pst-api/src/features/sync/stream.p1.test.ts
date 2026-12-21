import { expect } from "bun:test";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import { SYNCED_TABLES } from "./synced-tables";

interface SSEEvent {
  event: string;
  data: unknown;
}

const parseSSEBlock = (block: string): SSEEvent | null => {
  if (!block.trim()) return null;

  let event = "message";
  let data = "";

  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data = line.slice(5).trim();
  }

  return data ? { event, data: JSON.parse(data) } : null;
};

const createSSEReader = (response: Response) => {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const readEvents = async (count: number) => {
    const events: SSEEvent[] = [];

    while (events.length < count) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Sync stream ended before the expected events");

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const parsed = parseSSEBlock(block);
        if (parsed) events.push(parsed);
      }
    }

    return events;
  };

  const close = () => reader.cancel();

  return { readEvents, close };
};

testProjectHome("GET /v1/sync/stream returns SSE init event with all tables", async ({ open }) => {
  const handle = await open();
  try {
    await handle.startupSettled;
    const { app } = handle;
    const res = await app.request("/v1/sync/stream");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const sse = createSSEReader(res);
    const events = await sse.readEvents(1);
    await sse.close();

    expect(events).toHaveLength(1);
    expect(events[0].event).toBe("init");

    const data = events[0].data as { tables: Record<string, unknown[]>; seq: number };
    expect(data).toHaveProperty("tables");
    expect(data).toHaveProperty("seq");
    expect(data.tables).toHaveProperty("projects");
    for (const table of SYNCED_TABLES) expect(Array.isArray(data.tables[table])).toBe(true);
  } finally {
    await handle.close();
  }
});

testProjectHome("GET /v1/sync/stream streams sync:set events when data changes", async ({ open }) => {
  const handle = await open();
  try {
    await handle.startupSettled;
    const { app } = handle;
    const res = await app.request("/v1/sync/stream");
    const sse = createSSEReader(res);

    // Create a project through the API.
    const create = await app.request("/v1/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "sync-test-project" })),
    });

    expect(create.status).toBe(201);
    const allEvents = await sse.readEvents(1);
    while (
      !allEvents.some((event) => event.event === "sync:set" && (event.data as { table?: string }).table === "projects")
    )
      allEvents.push(...(await sse.readEvents(1)));
    await sse.close();

    expect(allEvents[0].event).toBe("init");
    const initData = allEvents[0].data as { tables: { projects: Array<{ name: string }> } };
    const projectInSnapshot = initData.tables.projects.some((project) => project.name === "sync-test-project");
    const syncEvents = allEvents.filter((e) => e.event === "sync:set");
    const projectEvent = syncEvents.find((e) => (e.data as { table: string }).table === "projects");
    const projectInEvent = (projectEvent?.data as { data?: { name?: string } } | undefined)?.data?.name;

    expect(projectInSnapshot || projectInEvent === "sync-test-project").toBe(true);
  } finally {
    await handle.close();
  }
});

testProjectHome(
  "a stream reopened after a host restart receives the persisted project and later updates",
  async ({ open }) => {
    const first = await open();
    let projectId: string;
    let previous: { seq: number; streamId: string };
    try {
      await first.startupSettled;
      const project = await first.deps.projectService.create({ name: "Before restart" });
      projectId = project.id;
      const reader = createSSEReader(await first.app.request("/v1/sync/stream"));
      try {
        const [snapshot] = await reader.readEvents(1);
        expect(snapshot.event).toBe("init");
        previous = snapshot.data as typeof previous;
        expect(previous.streamId).toBeString();
      } finally {
        await reader.close();
      }
    } finally {
      await first.close();
    }

    const reopened = await open();
    try {
      await reopened.startupSettled;
      const { projectService, eventBus } = reopened.deps;
      await projectService.update(projectId, { name: "After restart" });
      // Ensure the two hosts overlap, so a sequence check alone could miss the rename.
      while (eventBus.seq <= previous.seq) eventBus.emit("notifications", "set", { id: "filler" });
      const reader = createSSEReader(
        await reopened.app.request(`/v1/sync/stream?since=${previous.seq}&streamId=${previous.streamId}`),
      );
      try {
        const [snapshot] = await reader.readEvents(1);
        expect(snapshot).toMatchObject({
          event: "init",
          data: {
            streamId: eventBus.streamId,
            tables: { projects: [expect.objectContaining({ id: projectId, name: "After restart" })] },
          },
        });
        expect(eventBus.streamId).not.toBe(previous.streamId);
        await projectService.update(projectId, { name: "Live" });
        const [live] = await reader.readEvents(1);
        expect(live).toMatchObject({
          event: "sync:set",
          data: { table: "projects", data: { id: projectId, name: "Live" } },
        });
      } finally {
        await reader.close();
      }
    } finally {
      await reopened.close();
    }
  },
);
