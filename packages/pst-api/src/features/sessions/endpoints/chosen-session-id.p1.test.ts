import { expect } from "bun:test";
import { testWithApp } from "../../../test-utils/test-with-app";
import { createIsolatedApp, createProject, FAKE_ID } from "./session-attachments.test-utils";

testWithApp("refuses an invalid chosen session UUID before creating a session", async (open) => {
  const isolated = await createIsolatedApp(open);
  try {
    const project = await createProject(isolated.app, "Invalid automation identity");
    const response = await isolated.app.request("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "not-a-uuid", project_id: project.id, title: "One session", agent: FAKE_ID }),
    });
    expect(response.status).toBe(400);
    expect(await isolated.deps.sessionService.list(project.id)).toEqual([]);
    expect(isolated.harness.start).not.toHaveBeenCalled();
  } finally {
    await isolated.close();
  }
});

testWithApp("keeps a chosen session ID and refuses a repeated create without new effects", async (open) => {
  const isolated = await createIsolatedApp(open);
  try {
    const project = await createProject(isolated.app, "Stable automation sessions");
    const id = crypto.randomUUID();
    const create = () =>
      isolated.app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, project_id: project.id, title: "One session", agent: FAKE_ID }),
      });
    const first = await create();
    expect(first.status).toBe(201);
    expect((await first.json()).id).toBe(id);
    const retry = await create();
    expect(retry.status).toBe(409);
    expect(await retry.json()).toMatchObject({ code: "id_already_exists" });
    expect((await isolated.deps.sessionService.list(project.id)).map((row) => row.id)).toEqual([id]);
    expect(await isolated.deps.sessionQueueEntriesService.listPending()).toEqual([]);
    expect(isolated.harness.start).not.toHaveBeenCalled();
  } finally {
    await isolated.close();
  }
});

testWithApp("admits only one of concurrent creates using the same chosen session ID", async (open) => {
  const isolated = await createIsolatedApp(open);
  try {
    const project = await createProject(isolated.app, "Concurrent automation sessions");
    const id = crypto.randomUUID();
    const responses = await Promise.all(
      [0, 1].map(() =>
        isolated.app.request("/v1/sessions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, project_id: project.id, title: "One session", agent: FAKE_ID }),
        }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await isolated.deps.sessionService.list(project.id)).map((row) => row.id)).toEqual([id]);
    expect(isolated.harness.start).not.toHaveBeenCalled();
  } finally {
    await isolated.close();
  }
});

testWithApp("keeps a chosen active session ID without starting a second turn on retry", async (open) => {
  const started = Promise.withResolvers<void>();
  const isolated = await createIsolatedApp(open, { deferExit: true, onStart: () => started.resolve() });
  try {
    const project = await createProject(isolated.app, "Active automation sessions");
    const headers = { "content-type": "application/json" };
    const id = crypto.randomUUID();
    const create = () =>
      isolated.app.request("/v1/sessions", {
        method: "POST",
        headers,
        body: JSON.stringify({ id, project_id: project.id, title: "Active", agent: FAKE_ID, prompt: "Next" }),
      });
    const first = await create();
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ id, status: "in_progress" });
    await started.promise;
    const retry = await create();
    expect(retry.status).toBe(409);
    expect(await isolated.deps.sessionQueueEntriesService.listPending()).toEqual([]);
    expect(isolated.harness.start).toHaveBeenCalledTimes(1);
  } finally {
    isolated.harness.completeAll();
    await isolated.close();
  }
});
