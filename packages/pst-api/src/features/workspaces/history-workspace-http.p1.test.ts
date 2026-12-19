import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { workspaceReadsFixture } from "../../services/core-records/history/workspace-reads.fixture";
import type { AppBindings } from "../../types";
import { resolveSessionQueryWorkspaceId } from "../sessions/query-sessions";
import { getWorkspaceHandler, getWorkspaceRoute } from "./endpoints/get-workspace";

test("workspace HTTP and session queries use the real SQLite/Core history reader with local precedence", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("remote", { shorthand: "WS9", name: "Remote workspace" });
    const workspaceService = f.state.app.workspacesDBService;
    const personalHistoryService = f.reader();
    const deps = { workspaceService, personalHistoryService };
    const app = new OpenAPIHono<AppBindings>();
    app.openapi(getWorkspaceRoute, getWorkspaceHandler(deps));
    const read = () => app.request("/workspaces/by-shorthand?projectId=p&shorthand=WS9");
    const remote = await read();
    expect(remote.status).toBe(200);
    expect(await remote.json()).toMatchObject({
      id: "remote",
      name: "Remote workspace",
      shorthand: "WS9",
      workspace_shorthand: "WS9",
      device: { ownerId: "alice", id: "sender", name: "sender" },
    });
    expect(await resolveSessionQueryWorkspaceId(deps, "p", "WS9")).toBe("remote");

    f.state.local.workspaces.create({
      id: "local",
      project_id: "p",
      name: "Local workspace",
      workspace_shorthand: "WS9",
    });
    const local = await read();
    expect(local.status).toBe(200);
    expect(await local.json()).toMatchObject({ id: "local", name: "Local workspace", shorthand: "WS9" });
    expect(await resolveSessionQueryWorkspaceId(deps, "p", "WS9")).toBe("local");
    expect(f.runtimeReads).toBe(0);
    expect(f.nativeWatches).toBe(1);
  } finally {
    await f.close();
  }
});
