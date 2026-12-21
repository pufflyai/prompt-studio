import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testSqliteProjectHome } from "../../../test-utils/test-project-home";
import type { AppBindings } from "../../../types";

let app: OpenAPIHono<AppBindings>;
let appHandle: Awaited<ReturnType<typeof createTestApp>>;
let tempRoot: string;
let projectId: string;

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-list-workspace-activity-test-"));
  appHandle = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
  });
  app = appHandle.app;

  const projectRes = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "workspace-activity-project" })),
  });
  expect(projectRes.status).toBe(201);
  const project = await projectRes.json();
  projectId = project.id;
});

afterAll(async () => {
  await appHandle.close();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("GET /v1/workspaces/:id/activity", () => {
  test("supports pagination and filters", async () => {
    const workspace = await appHandle.deps.workspaceService.createStandalone({ project_id: projectId });

    await appHandle.deps.activityEventsService.create({
      projectId,
      resourceType: "workspace",
      resourceId: workspace.id,
      eventType: "workspace_note",
      actorType: "system",
      source: "api",
      summary: "Added workspace note",
      payloadJson: {},
    });

    await appHandle.deps.activityEventsService.create({
      projectId,
      resourceType: "workspace",
      resourceId: workspace.id,
      eventType: "workspace_created",
      actorType: "system",
      source: "api",
      summary: "Archived workspace",
      payloadJson: {},
    });

    const firstPageRes = await app.request(`/v1/workspaces/${workspace.id}/activity?limit=1`);
    expect(firstPageRes.status).toBe(200);
    const firstPage = (await firstPageRes.json()) as {
      events: Array<{ event_type: string }>;
      next_cursor: string | null;
    };
    expect(firstPage.events).toHaveLength(1);
    expect(firstPage.next_cursor).toBeTruthy();

    const secondPageRes = await app.request(
      `/v1/workspaces/${workspace.id}/activity?limit=1&cursor=${encodeURIComponent(firstPage.next_cursor!)}`,
    );
    expect(secondPageRes.status).toBe(200);
    const secondPage = (await secondPageRes.json()) as { events: Array<{ event_type: string }> };
    expect(secondPage.events).toHaveLength(1);

    const filteredRes = await app.request(`/v1/workspaces/${workspace.id}/activity?event_type=workspace_created`);
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as {
      events: Array<{ event_type: string; created_at: string }>;
    };
    expect(filtered.events).toHaveLength(1);
    expect(filtered.events[0].event_type).toBe("workspace_created");

    const toRes = await app.request(
      `/v1/workspaces/${workspace.id}/activity?to=${encodeURIComponent(filtered.events[0].created_at)}`,
    );
    expect(toRes.status).toBe(200);
    const toFiltered = (await toRes.json()) as { events: Array<{ event_type: string }> };
    expect(toFiltered.events.length).toBeGreaterThanOrEqual(1);
  });
});

testSqliteProjectHome("omits the retired activity list for an existing workspace", async ({ open }) => {
  const handle = await open();
  try {
    await handle.startupSettled;
    const project = await handle.deps.projectService.create({ name: "Activity boundary" });
    const workspace = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
    const path = `/v1/workspaces/${workspace.id}`;
    const query = new URLSearchParams({ project_id: project.id, shorthand: workspace.workspace_shorthand });
    const response = await handle.app.request(`/v1/workspaces/by-shorthand?${query}`);
    expect(response.status).toBe(200);
    expect((await response.json()).id).toBe(workspace.id);
    expect((await handle.app.request(`${path}/activity`)).status).toBe(404);
  } finally {
    await handle.close();
  }
});
