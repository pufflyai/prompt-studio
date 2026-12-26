import { expect } from "bun:test";
import { testLegacyProjectHome, testProjectHome } from "../../test-utils/test-project-home";
import {
  createAutomationProject,
  EXTENSION_ID,
  INSPECT_COMMAND_ID,
  PROVISION_COMMAND_ID,
  queueLegacyRuns,
} from "./automation-runs.fixture";

testLegacyProjectHome(
  "startup recovery runs queued work only for commands still exposed to automation",
  async ({ open, root, databasePath }) => {
    const setup = await open();
    let projectId: string;
    try {
      projectId = await createAutomationProject((path, init) => setup.app.request(path, init), root);
    } finally {
      await setup.close();
    }
    // Runs accepted before a shutdown stay queued in the database until the next startup recovers them.
    const queued = await queueLegacyRuns(databasePath, projectId);

    const recovered = await open();
    try {
      const owner = { projectId, extensionId: EXTENSION_ID };
      const settledRun = async (runId: string) => {
        let run = await recovered.deps.automationService.getForExtension(owner, runId);
        for (let attempt = 0; attempt < 200 && (run?.status === "queued" || run?.status === "running"); attempt += 1) {
          await Bun.sleep(25);
          run = await recovered.deps.automationService.getForExtension(owner, runId);
        }
        return run;
      };

      expect(await settledRun(queued.eligible.id)).toMatchObject({ status: "succeeded", result: { count: 2 } });
      expect(await settledRun(queued.disabled.id)).toMatchObject({
        status: "rejected",
        error: { code: "automation_scope_denied" },
      });
    } finally {
      await recovered.close();
    }
  },
);

testProjectHome(
  "cancelling an extension run cleans up provisioning before a session starts",
  async ({ open, root, mode }) => {
    const handle = await open();
    try {
      const projectId = await createAutomationProject((path, init) => handle.app.request(path, init), root, mode);
      const owner = { projectId, extensionId: EXTENSION_ID };
      const service = handle.deps.automationService;
      const run = await service.enqueueForExtension({
        ...owner,
        commandId: PROVISION_COMMAND_ID,
        input: { params: {} },
        key: "cancel-remote-provisioning",
      });
      const inspect = async () => {
        const response = await handle.app.request(
          `/v1/projects/${projectId}/extensions/commands/${INSPECT_COMMAND_ID}/execute`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ source: "api", params: {} }),
          },
        );
        return (await response.json()).outcome.value;
      };
      for (let i = 0; i < 100 && !(await inspect()).providerCreateStarted; i++) await Bun.sleep(20);
      expect((await inspect()).providerCreateStarted).toBe(true);
      expect(await service.cancelForExtension(owner, run.id)).toMatchObject({ status: "cancelled" });
      expect(await inspect()).toMatchObject({ providerCancelCount: 1, sessionCount: 0 });
    } finally {
      await handle.close();
    }
  },
  15000,
);
