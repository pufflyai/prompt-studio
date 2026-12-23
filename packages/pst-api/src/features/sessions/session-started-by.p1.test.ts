import { expect, test } from "bun:test";
import { createDeviceCommandExecutor } from "../../services/relay/device-command-executor";
import { createTestApp } from "../../test-utils/create-test-app";
import { createScopedSession } from "../extensions/command-environment/session-create";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";
import { queryExtensionSessions } from "./query-sessions";
import { createSessionSubmissionsApi } from "./session-submissions";

test("session queries preserve agent and automation origins without labelling manual sessions", async () => {
  const app = await createTestApp({
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("sender", { provider: { cwdRequirement: "optional" } }),
    ]),
  });
  try {
    const { deps } = app;
    const project = await deps.projectService.create({ name: "Origins" });
    const workspace = await deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
    const harness = { harnessId: testHarnessId("sender") };
    const scope = { projectId: project.id, extensionId: "test.origins" };
    const manual = await createScopedSession(deps, scope, { harness, title: "Manual", prompt: "" });
    const child = await createScopedSession(deps, scope, {
      harness,
      title: "Child",
      prompt: "",
      source: { type: "session", id: manual.id },
    });
    const automated = await createSessionSubmissionsApi(deps, { ...scope, startedBy: "automation" }).submit({
      key: "scheduled",
      prompt: "Review",
      target: { kind: "new", workspaceId: workspace!.id, title: "Scheduled", harness },
    });
    const execute = createDeviceCommandExecutor(deps, project.id);
    const remote = await execute(
      {
        type: "session.create",
        startedBy: "agent",
        input: { projectId: project.id, title: "Remote", agent: harness.harnessId, workspaceId: workspace!.id },
      },
      { signal: new AbortController().signal },
    );
    expect(remote).toMatchObject({ status: 201, body: { startedBy: "agent" } });
    const page = await queryExtensionSessions(deps, project.id);
    const origins = new Map(page.items.map((row) => [row.id, row.startedBy]));
    expect(origins.get(manual.id)).toBeUndefined();
    expect(origins.get(child.id)).toBe("agent");
    expect(origins.get(automated.sessionId)).toBe("automation");
  } finally {
    await app.close();
  }
});
