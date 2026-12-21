import { expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import type { AppBindings } from "../../../types";

describeProjectApp("GET /v1/sessions", (setup) => {
  let app: OpenAPIHono<AppBindings>;
  let handle: EndpointApp;
  let projectId: string;

  setup(async (host) => {
    handle = host;
    app = handle.app;
    const project = await handle.deps.projectService.create({ name: "Sessions project" });
    projectId = project.id;
  });

  test("filters sessions by linked workspace", async () => {
    const firstWorkspace = await handle.deps.workspaceService.createStandalone({ project_id: projectId });
    const secondWorkspace = await handle.deps.workspaceService.createStandalone({ project_id: projectId });
    const firstSession = await handle.deps.sessionService.create({
      project_id: projectId,
      title: "First workspace session",
      agent: "test-agent",
    });
    const secondSession = await handle.deps.sessionService.create({
      project_id: projectId,
      title: "Second workspace session",
      agent: "test-agent",
    });
    await handle.deps.workspaceSessionService.link(firstWorkspace.id, firstSession.id);
    await handle.deps.workspaceSessionService.link(secondWorkspace.id, secondSession.id);

    const response = await app.request(`/v1/sessions?project_id=${projectId}&workspace_id=${firstWorkspace.id}`);

    expect(response.status).toBe(200);
    const sessions = (await response.json()) as Array<{ id: string }>;
    expect(sessions.map((session) => session.id)).toEqual([firstSession.id]);
  });

  test("HTTP time and anchor filters use the shared project query", async () => {
    const session = await handle.deps.sessionService.create({
      project_id: projectId,
      title: "anchored",
      agent: "codex",
      anchors: [{ type: "session", id: "query-ticket" }],
    });
    const query = new URLSearchParams({
      project_id: projectId,
      agent: "codex",
      anchor_type: "session",
      anchor_id: "query-ticket",
      created_from: session.created_at,
      created_to: session.created_at,
    });
    const response = await app.request(`/v1/sessions?${query}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([{ id: session.id, usage_json: null, workspace_id: null }]);
    expect((await app.request(`/v1/sessions?project_id=${projectId}&anchor_type=ticket`)).status).toBe(400);
  });

  test("workspace shorthand selects the same complete history as its ID", async () => {
    const workspace = await handle.deps.workspaceService.createStandalone({ project_id: projectId });
    const session = await handle.deps.sessionService.create({
      project_id: projectId,
      title: "Shorthand history",
      agent: "worker",
    });
    await handle.deps.workspaceSessionService.link(workspace.id, session.id);
    await handle.deps.sessionService.archive(session.id);
    const read = (id: string) =>
      app.request(`/v1/sessions?${new URLSearchParams({ project_id: projectId, workspace_id: id, archived: "true" })}`);
    const byId = await read(workspace.id);
    const byName = await read(workspace.workspace_shorthand);
    expect(byName.status).toBe(200);
    expect(await byName.json()).toEqual(await byId.json());
  });

  test("unknown and foreign workspace filters fail instead of returning an empty history", async () => {
    const foreign = await handle.deps.projectService.create({ name: "Foreign workspace owner" });
    const workspace = await handle.deps.workspaceService.createStandalone({ project_id: foreign.id });
    for (const id of ["WS-missing", workspace.id]) {
      const response = await app.request(
        `/v1/sessions?${new URLSearchParams({ project_id: projectId, workspace_id: id })}`,
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: `Workspace not found: ${id}` });
    }
  });
});
