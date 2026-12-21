import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testSqliteProjectHome } from "../../../test-utils/test-project-home";
import type { AppBindings } from "../../../types";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { sessionEvents, sessionLogPath } from "./session-events.fixture";

let app: OpenAPIHono<AppBindings>;
let closeApp: () => Promise<void>;
let tempRoot: string;
let projectId: string;

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-list-session-activity-test-"));
  ({ app, close: closeApp } = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
    harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("fake")]),
  }));

  const projectRes = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "session-activity-project" })),
  });
  expect(projectRes.status).toBe(201);
  const project = await projectRes.json();
  projectId = project.id;
});

afterAll(async () => {
  await closeApp();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("GET /v1/sessions/:id/activity", () => {
  test("supports pagination and filters", async () => {
    const createRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project_id: projectId,
        title: "activity session",
        prompt: "activity session",
        agent: testHarnessId("fake"),
      }),
    });
    expect(createRes.status).toBe(201);
    const session = await createRes.json();

    const statusRes = await app.request(`/v1/sessions/${session.id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "cancelled" }),
    });
    expect(statusRes.status).toBe(200);

    const archiveRes = await app.request(`/v1/sessions/${session.id}/archive`, { method: "POST" });
    expect(archiveRes.status).toBe(200);

    const firstPageRes = await app.request(`/v1/sessions/${session.id}/activity?limit=1`);
    expect(firstPageRes.status).toBe(200);
    const firstPage = (await firstPageRes.json()) as {
      events: Array<{ event_type: string }>;
      next_cursor: string | null;
    };
    expect(firstPage.events).toHaveLength(1);
    expect(firstPage.next_cursor).toBeTruthy();

    const secondPageRes = await app.request(
      `/v1/sessions/${session.id}/activity?limit=1&cursor=${encodeURIComponent(firstPage.next_cursor!)}`,
    );
    expect(secondPageRes.status).toBe(200);
    const secondPage = (await secondPageRes.json()) as { events: Array<{ event_type: string }> };
    expect(secondPage.events).toHaveLength(1);

    const filteredRes = await app.request(`/v1/sessions/${session.id}/activity?event_type=session_archived`);
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as {
      events: Array<{ event_type: string; created_at: string }>;
    };
    expect(filtered.events).toHaveLength(1);
    expect(filtered.events[0].event_type).toBe("session_archived");

    const fromRes = await app.request(
      `/v1/sessions/${session.id}/activity?from=${encodeURIComponent(filtered.events[0].created_at)}`,
    );
    expect(fromRes.status).toBe(200);
    const fromFiltered = (await fromRes.json()) as { events: Array<{ event_type: string }> };
    expect(fromFiltered.events.length).toBeGreaterThanOrEqual(1);
  });
});

testSqliteProjectHome(
  "SQLite keeps session events through restart and removes only the deleted session's log",
  async ({ open, storageRoot }) => {
    const options = () => ({ harnessRegistry: createTestHarnessRegistry([]) });
    let host = await open(options());
    try {
      await host.startupSettled;
      const project = await host.deps.projectService.create({ name: "Archived sessions" });
      const create = async (title: string) => {
        const session = await host.deps.sessionService.create({
          project_id: project.id,
          title,
          agent: testHarnessId("fake"),
          status: "completed",
        });
        const response = await host.app.request(`/v1/sessions/${session.id}/archive`, { method: "POST" });
        expect(response.status).toBe(200);
        return session.id;
      };
      const first = await create("First");
      const second = await create("Second");
      const file = Bun.file(sessionLogPath(storageRoot, project.id, first));
      const previous = await file.text();
      await host.close();
      host = await open(options());
      await host.startupSettled;
      expect((await host.app.request(`/v1/sessions/${first}`)).status).toBe(200);
      expect(await file.text()).toBe(previous);
      expect(await sessionEvents(host, storageRoot, project.id, first)).toMatchObject([
        { event_type: "session_archived", resource_id: first },
      ]);
      expect((await host.app.request(`/v1/sessions/${first}`, { method: "DELETE" })).status).toBe(204);
      expect(await Bun.file(sessionLogPath(storageRoot, project.id, first)).exists()).toBe(false);
      expect(await sessionEvents(host, storageRoot, project.id, second)).toMatchObject([
        { event_type: "session_archived", resource_id: second },
      ]);
    } finally {
      await host.close();
    }
  },
);
