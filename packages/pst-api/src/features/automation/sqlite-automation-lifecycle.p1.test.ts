import { expect } from "bun:test";
import { openTestApp } from "../../test-utils/create-test-app";
import { testLegacyProjectHome, testSqliteProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createMemoryConnectionSecretStore } from "../extensions/connection-secret-store";
import {
  COMMAND_ID,
  convertAutomationHome,
  createAutomationProject,
  EXTENSION_ID,
  queueLegacyRuns,
} from "./automation-runs.fixture";

const launch = async (app: EndpointApp, projectId: string) => {
  const service = app.deps.automationService;
  const owner = { projectId, extensionId: EXTENSION_ID };
  const admitted = await service.enqueueForExtension({
    ...owner,
    commandId: COMMAND_ID,
    key: "restart-retry",
    input: { params: { amount: 4 } },
  });
  let run = await service.getForExtension(owner, admitted.id);
  for (let i = 0; i < 100 && (run?.status === "queued" || run?.status === "running"); i++) {
    await Bun.sleep(10);
    run = await service.getForExtension(owner, admitted.id);
  }
  expect(run).toMatchObject({
    status: "succeeded",
    result: { count: 4, effects: 1, runId: admitted.id },
  });
  expect((run?.result as { effectId?: unknown }).effectId).toBeString();
  return { id: admitted.id, result: run?.result };
};

testSqliteProjectHome(
  "forgets automation status at restart but a retry addresses the same durable effect",
  async ({ open, root, mode }) => {
    const setup = await open();
    let projectId: string;
    let first: Awaited<ReturnType<typeof launch>>;
    try {
      projectId = await createAutomationProject((path, init) => setup.app.request(path, init), root, mode);
      first = await launch(setup, projectId);
    } finally {
      await setup.close();
    }
    const recovered = await open();
    try {
      const owner = { projectId, extensionId: EXTENSION_ID };
      expect(await recovered.deps.automationService.getForExtension(owner, first.id)).toBeUndefined();
      await expect(recovered.deps.automationService.cancelForExtension(owner, first.id)).rejects.toMatchObject({
        status: 404,
        code: "run_unknown",
      });
      expect(await launch(recovered, projectId)).toEqual(first);
    } finally {
      await recovered.close();
    }
  },
  15000,
);

testLegacyProjectHome(
  "SQLite archives queued extension runs at conversion without resuming them",
  async ({ open, root, databasePath, storageRoot }) => {
    const setup = await open();
    const { deviceId } = setup.deps.localDevice;
    let projectId: string;
    try {
      projectId = await createAutomationProject((path, init) => setup.app.request(path, init), root);
    } finally {
      await setup.close();
    }
    const queued = await queueLegacyRuns(databasePath, projectId);
    const archive = await convertAutomationHome(root, deviceId);
    const rows = (await Bun.file(archive).text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(rows).toHaveLength(2);
    for (const id of [queued.eligible.id, queued.disabled.id])
      expect(rows).toContainEqual(expect.objectContaining({ id, status: "queued" }));
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
    const converted = await openTestApp({
      databasePath,
      storageRoot,
      connectionSecretStore: createMemoryConnectionSecretStore(),
    });
    try {
      await converted.startupSettled;
      expect(converted.deps.extensionApiMode.storage).toBe("records");
      expect(await converted.deps.automationService.listForExtension({ projectId, extensionId: EXTENSION_ID })).toEqual(
        [],
      );
      await launch(converted, projectId);
    } finally {
      await converted.close();
    }
  },
  30000,
);
