import { expect } from "bun:test";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { normalizeExtensionSources } from "pst-extensions";
import { testLocalServices } from "../../services/local-services.test-fixture";
import { expectRejection } from "../../test-utils/expect-rejection";
import { digestTokenSecret, inputHash } from "./automation-policy";
import { createAutomationService } from "./automation-service";

const historical = "pstdio.pstdio-notes.command.notes.create";
const canonical = "pstdio.notes.command.notes.create";

testLocalServices("historical grants authorize the canonical command and preserve retry identity", async (store) => {
  const db = store.automation;
  const mode = "sqlite" in store ? recordsExtensionApi : legacyExtensionApi;
  const runtime = normalizeExtensionSources([
    {
      packagePath: "/notes",
      sourcePath: "/notes/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "pstdio.notes",
        publisher: "pstdio",
        name: "notes",
        version: "1.0.0",
        main: "extension.ts",
        enginesPstdio: `^${mode.apiVersion}`,
      },
      definition: {
        commands: [
          {
            id: "notes.create",
            ref: { kind: "command", id: "notes.create" },
            title: "Create",
            automation: true,
            run() {},
          },
        ],
      },
    },
  ]);
  const service = createAutomationService({
    automationDBService: db,
    experimental: "sqlite" in store,
    executeCommand: async () => ({ outcome: { ok: true, value: "executed" } }) as never,
    getCommandDeps: () =>
      ({
        extensionRuntimeCatalog: { get: async () => ({ runtime }) },
        activityEventsService: { create: async () => {} },
      }) as never,
  });
  try {
    const project = await store.projects.create({ name: "Upgrade" });
    const tokenId = crypto.randomUUID();
    const digest = digestTokenSecret("retained-secret", "retained-salt");
    const granted = await db.createToken({
      name: "Original",
      createdBy: "local-user",
      tokenId,
      tokenPrefix: `pst_at_${tokenId}`,
      tokenDigest: digest,
      projectId: project.id,
      commandScopes: [historical],
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const body = { commandId: historical, input: { params: {} } };
    const storedHash = inputHash(body);
    const rawToken = `pst_at_${tokenId}_retained-secret`;
    const request = (commandId: string) =>
      service.createRun({ rawToken, projectId: project.id, idempotencyKey: "retained", body: { ...body, commandId } });
    let runId: string;
    if ("createRun" in db) {
      const { run } = await db.createRun({
        projectId: project.id,
        principalId: granted!.principal.id,
        tokenId,
        commandId: historical,
        idempotencyKey: "retained",
        inputHash: storedHash,
        inputJson: body,
      });
      await db.transitionRun(run.id, { status: "succeeded", result: { value: "original" } });
      expect(await request(canonical)).toMatchObject({ id: run.id, commandId: canonical, status: "succeeded" });
      runId = run.id;
      expect(await db.getRun(project.id, run.id)).toMatchObject({ input_hash: storedHash, command_id: historical });
    } else {
      const first = await request(historical);
      runId = first.id;
      expect(first.commandId).toBe(canonical);
      expect(await request(canonical)).toMatchObject({ id: runId, commandId: canonical });
    }
    await expectRejection(request("alice.pstdio-notes.command.notes.create")).toMatchObject({ status: 403 });
    expect((await db.getToken(tokenId))!.token).toMatchObject({
      token_digest: digest,
      command_scopes_json: [historical],
    });
    expect(await service.getRun(rawToken, project.id, runId)).toMatchObject({ id: runId, commandId: canonical });
    expect((await service.listTokens(project.id))[0]?.commandScopes).toEqual([canonical]);
  } finally {
    await service.close();
  }
});
