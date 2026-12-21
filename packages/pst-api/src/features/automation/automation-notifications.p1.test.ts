import { expect } from "bun:test";
import { testLocalServices } from "../../services/local-services.test-fixture";
import { createAutomationRunExecutor } from "./automation-execution";
import { createMemoryAutomationRuns } from "./memory-automation-runs";

testLocalServices("notification lookup failures cannot prevent command execution", async (store) => {
  const db = "sqlite" in store ? { ...store.automation, ...createMemoryAutomationRuns() } : store.automation;
  const project = await store.projects.create({ name: "notification-failure" });
  const principal = await db.getExtensionPrincipal({ projectId: project.id, extensionId: "test.worker" });
  const { run } = await db.createRun({
    projectId: project.id,
    principalId: principal.id,
    tokenId: null,
    commandId: "test.worker.command.run",
    idempotencyKey: "run",
    inputHash: "hash",
    inputJson: { input: {} },
  });
  const executor = createAutomationRunExecutor({
    automationDBService: db,
    experimental: "sqlite" in store,
    getCommandDeps: () =>
      ({
        activityEventsService: { create: async () => {} },
        extensionRuntimeCatalog: {
          get: async () => {
            throw new Error("notification lookup unavailable");
          },
        },
      }) as never,
    executeCommand: async () => ({ outcome: { ok: true, value: "finished" } }) as never,
  });
  await executor.executeRun(run.id, new AbortController().signal);
  expect(await db.getRun(project.id, run.id)).toMatchObject({ status: "succeeded", result_json: "finished" });
});
