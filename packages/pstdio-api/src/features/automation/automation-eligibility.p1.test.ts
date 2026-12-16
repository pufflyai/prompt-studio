import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAutomationDBService, createDb } from "pstdio-db";
import { createTestApp } from "../../test-utils/create-test-app";
import {
  COMMAND_ID,
  createAutomationProject,
  EXTENSION_ID,
  INSPECT_COMMAND_ID,
  PRIVATE_COMMAND_ID,
  PROVISION_COMMAND_ID,
} from "./automation-runs.fixture";

let tempRoot: string;
let previousPstdioHome: string | undefined;
let previousDefaultExtensions: string | undefined;

beforeEach(() => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-automation-eligibility-test-"));
  previousPstdioHome = process.env.PSTDIO_HOME;
  previousDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
});

afterEach(() => {
  if (previousPstdioHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousPstdioHome;
  if (previousDefaultExtensions === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  else process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaultExtensions;
  rmSync(tempRoot, { recursive: true, force: true });
});

const queueRuns = async (databasePath: string, projectId: string) => {
  const database = await createDb({ path: databasePath });
  try {
    const db = createAutomationDBService(database.db);
    const principal = await db.getExtensionPrincipal({ projectId, extensionId: EXTENSION_ID });
    const queue = async (commandId: string, input: object) => {
      const { run } = await db.createRun({
        projectId,
        principalId: principal.id,
        commandId,
        idempotencyKey: commandId,
        inputHash: commandId,
        inputJson: { commandId, input },
      });
      return run;
    };
    return {
      eligible: await queue(COMMAND_ID, { params: { amount: 2 } }),
      disabled: await queue(PRIVATE_COMMAND_ID, {}),
    };
  } finally {
    await database.close();
  }
};

test("startup recovery runs queued work only for commands still exposed to automation", async () => {
  const appOptions = { databasePath: join(tempRoot, "db"), storageRoot: join(tempRoot, "storage") };
  const setup = await createTestApp(appOptions);
  let projectId: string;
  try {
    projectId = await createAutomationProject((path, init) => setup.app.request(path, init), tempRoot);
  } finally {
    await setup.close();
  }
  // Runs accepted before a shutdown stay queued in the database until the next startup recovers them.
  const queued = await queueRuns(appOptions.databasePath, projectId);

  const recovered = await createTestApp(appOptions);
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
});

test("cancelling an extension run cleans up provisioning before a session starts", async () => {
  const handle = await createTestApp({ databasePath: join(tempRoot, "db"), storageRoot: join(tempRoot, "storage") });
  try {
    const projectId = await createAutomationProject((path, init) => handle.app.request(path, init), tempRoot);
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
        "/v1/projects/" + projectId + "/extensions/commands/" + INSPECT_COMMAND_ID + "/execute",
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
}, 15000);
