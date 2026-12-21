import { expect } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { sessionEvents } from "./session-events.fixture";

testProjectHome("archiving a session records one archive event", async ({ open, storageRoot }) => {
  const handle = await open({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("fake")]) });
  try {
    await handle.startupSettled;
    const { app } = handle;
    const projectRes = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "archive-session-project" })),
    });
    const project = await projectRes.json();
    const projectId = project.id;
    const createRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project_id: projectId,
        title: "archive me",
        prompt: "archive me",
        agent: testHarnessId("fake"),
      }),
    });
    expect(createRes.status).toBe(201);
    const session = await createRes.json();

    const archiveRes = await app.request(`/v1/sessions/${session.id}/archive`, { method: "POST" });
    expect(archiveRes.status).toBe(200);

    const events = await sessionEvents(handle, storageRoot, projectId, session.id);
    expect(events[0]?.event_type).toBe("session_archived");
    expect(events.filter((e) => e.event_type === "session_archived")).toHaveLength(1);
  } finally {
    await handle.close();
  }
});
