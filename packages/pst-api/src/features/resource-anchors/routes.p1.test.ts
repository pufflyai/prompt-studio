import { expect, spyOn } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testWithApp } from "../../test-utils/test-with-app";

testWithApp("HTTP links host resources with project scope and preserves links in sync snapshots", async (open) => {
  const app = await open();
  try {
    const project = await app.deps.projectService.create({ name: "Links" });
    const other = await app.deps.projectService.create({ name: "Other" });
    const first = await app.deps.workspaceService.createStandalone({ project_id: project.id });
    const second = await app.deps.workspaceService.createStandalone({ project_id: project.id });
    const foreign = await app.deps.workspaceService.createStandalone({ project_id: other.id });
    const request = async (operation: string, body: unknown) => {
      const response = await app.app.request(`/v1/projects/${project.id}/resource-anchors/${operation}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(result));
      return result;
    };
    const source = { type: "workspace", id: first.id };
    const target = { type: "workspace", id: second.id, role: "result" as const };
    await request("add", { resource: source, anchors: [target] });
    expect((await request("query", { resource: target, direction: "incoming" })).items).toHaveLength(1);
    await request("add", { resource: target, anchors: [source] });
    const related = await request("related", {
      resources: [source],
      direction: "both",
      kind: "workspace",
      owner: "pstdio",
      limit: 1,
    });
    if (app.deps.extensionApiMode.storage === "records") {
      // Shared project queries exclude private workspace history, even for reciprocal links.
      expect(related.items).toEqual([]);
      const page = await app.deps.workspaceService.query(project.id, {
        anchors: [{ ...source, projectId: project.id, extensionId: "pstdio" }],
      });
      expect(page.rows.map((row) => row.id)).toEqual([second.id]);
    } else {
      expect(related.items).toHaveLength(1);
    }
    const state = await app.deps.syncService.getFullState();
    expect(state.workspaces).toContainEqual(
      expect.objectContaining({ id: first.id, anchors_json: [expect.objectContaining(target)] }),
    );
    await expectRejection(request("add", { resource: source, anchors: [{ ...target, id: foreign.id }] })).toThrow(
      "another project",
    );
    await expectRejection(request("query", { resource: source, limit: 101 })).toThrow();
    await request("remove", { resource: source, refs: [target] });
    expect((await request("query", { resource: source })).items).toEqual([]);
    await request("remove", { resource: target, refs: [source] });
  } finally {
    await app.close();
  }
});

testWithApp("canonical link pages use a terminal null and retain the deprecated cursor shape", async (open) => {
  const handle = await open();
  try {
    const project = await handle.deps.projectService.create({ name: "Link pages" });
    const workspace = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
    const path = `/v1/projects/${project.id}/resource-anchors`;
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ resource: { type: "workspace", id: workspace.id } }),
    };
    const response = await handle.app.request(`${path}/query-page`, init);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [], nextCursor: null });
    expect(await (await handle.app.request(`${path}/query`, init)).json()).toEqual({ items: [] });
    const notifications = await (await handle.app.request(`/v1/projects/${project.id}/notifications`)).json();
    expect(notifications).toEqual({ items: [], nextCursor: null });
  } finally {
    await handle.close();
  }
});

testWithApp("reverse anchor changes notify personal history of both host endpoints", async (open) => {
  const handle = await open();
  let stop: (() => void | Promise<void>) | undefined;
  try {
    const project = await handle.deps.projectService.create({ name: "Remote link updates" });
    const workspace = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
    const session = await handle.deps.sessionService.create({
      project_id: project.id,
      title: "Linked",
      agent: "unavailable",
    });
    const { watchPersonalHistory } = await import("../../services/relay/personal-watches");
    const changed: (string | undefined)[] = [];
    stop =
      handle.deps.extensionApiMode.storage === "records"
        ? handle.deps.eventBus.subscribe((event) => {
            if (event.op !== "set") return;
            const row = event.data as { id?: string };
            if (event.table === "workspaces" && row.id === workspace.id) changed.push(undefined);
            if (event.table === "sessions" && row.id === session.id) changed.push(session.id);
          })
        : watchPersonalHistory({
            deps: handle.deps,
            owner: { workbenchId: project.id, extensionId: "private" },
            announcing: () => false,
            ownsSession: () => true,
            preview() {},
            indexChanged: (id) => {
              changed.push(id);
            },
            conversationChanged() {},
          });
    const resource = { type: "project", id: project.id, extensionId: "pstdio" };
    const anchors = [
      { type: "workspace", id: workspace.id, extensionId: "pstdio" },
      { type: "session", id: session.id, extensionId: "pstdio" },
    ];
    for (const operation of ["add", "remove"]) {
      changed.length = 0;
      const response = await handle.app.request(`/v1/projects/${project.id}/resource-anchors/${operation}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resource, ...(operation === "add" ? { anchors } : { refs: anchors }) }),
      });
      expect(response.status).toBe(200);
      expect(changed).toContain(undefined);
      expect(changed).toContain(session.id);
      if (handle.deps.extensionApiMode.storage === "records") {
        const anchor = { ...resource, projectId: project.id };
        const page = await handle.deps.workspaceService.query(project.id, { anchors: [anchor] });
        expect(page.rows.map((row) => row.id)).toEqual(operation === "add" ? [workspace.id] : []);
        const query = new URLSearchParams({
          includeWorkspaceAnchors: "true",
          anchorType: anchor.type,
          anchorId: anchor.id,
          anchorExtensionId: anchor.extensionId,
          anchorProjectId: anchor.projectId,
        });
        const sessions = await handle.app.request(`/v1/projects/${project.id}/sessions?${query}`);
        expect(sessions.status).toBe(200);
        const result = await sessions.json();
        expect(result.items.map((row: { id: string }) => row.id)).toEqual(operation === "add" ? [session.id] : []);
      }
    }
  } finally {
    await stop?.();
    await handle.close();
  }
});

testWithApp("an endpoint refresh failure preserves the committed link outcome", async (open) => {
  const handle = await open();
  const originalGet = handle.deps.workspaceService.get;
  let failRefresh = false;
  let emitted = false;
  const stop = handle.deps.eventBus.subscribe((event) => {
    if (event.table === "resource_anchor_events") failRefresh = true;
    if (event.table === "workspaces" && failRefresh) emitted = true;
  });
  const get = spyOn(handle.deps.workspaceService, "get");
  try {
    const project = await handle.deps.projectService.create({ name: "Link refresh" });
    const first = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
    const second = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
    get.mockImplementation((id) => {
      if (failRefresh && id === first.id) return Promise.reject(new Error("Endpoint read failed"));
      return originalGet(id);
    });
    const resource = { type: "workspace", id: first.id };
    const anchor = { type: "workspace", id: second.id, role: "result" };
    const write = (operation: string, body: unknown) =>
      handle.app.request(`/v1/projects/${project.id}/resource-anchors/${operation}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    for (const [operation, body, count] of [
      ["add", { resource, anchors: [anchor] }, 1],
      ["remove", { resource, refs: [anchor] }, 0],
    ] as const) {
      const result = await write(operation, body);
      expect(result.status).toBe(200);
      expect(emitted).toBe(true);
      failRefresh = false;
      emitted = false;
      const links = await write("query-page", { resource, direction: "outgoing" });
      expect((await links.json()).items).toHaveLength(count);
    }
  } finally {
    get.mockRestore();
    stop();
    await handle.close();
  }
});
