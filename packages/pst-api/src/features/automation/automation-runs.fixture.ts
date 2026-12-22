import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createAutomationDBService, createDb } from "pst-db";
import { prepareExtensionRevision, stopExtensionPreparation } from "pst-extensions";
import { convertSqliteHome } from "../../services/legacy-import/preferences";
import type { AppBindings } from "../../types";

export const RUNTIME_TOKEN = "runtime-test-token";
export const EXTENSION_ID = "pstdio.automation-test";
export const COMMAND_ID = "pstdio.automation-test.command.launch";
export const BLOCKING_COMMAND_ID = "pstdio.automation-test.command.blocking";
export const INSPECT_COMMAND_ID = "pstdio.automation-test.command.inspect";
export const LARGE_RESULT_COMMAND_ID = "pstdio.automation-test.command.large-result";
export const LARGE_ERROR_COMMAND_ID = "pstdio.automation-test.command.large-error";
export const PROVISION_COMMAND_ID = "pstdio.automation-test.command.provision";
export const PRIVATE_COMMAND_ID = "pstdio.automation-test.command.private";

type AppRequest = (path: string, init?: RequestInit) => Response | Promise<Response>;

export const requestWithToken = (app: OpenAPIHono<AppBindings>, token: string, path: string, init: RequestInit = {}) =>
  app.request(path, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...Object.fromEntries(new Headers(init.headers).entries()) },
  });

export const issueAutomationToken = async (request: AppRequest, projectId: string, commandScopes = [COMMAND_ID]) => {
  const response = await request("/v1/auth/tokens", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "notion-launcher", projectId, commandScopes, expiresInSeconds: 3600 }),
  });
  if (response.status !== 201) throw new Error(`Machine token issue failed with HTTP ${response.status}.`);
  return response.json() as Promise<{ token: string }>;
};

export const writeAutomationExtension = (root: string, mode: ExtensionApiMode) => {
  const launch =
    mode.storage === "records"
      ? `const records = ctx.storage.records;
       const id = records.ids.derive("launch");
       await records.commit({
         operationId: records.ids.create(),
         edits: [{ id, kind: "effect", replace: { count: params.amount, runId: ctx.run.id } }],
       });
       const { rows } = await records.query({ kind: "effect", limit: 10 });
       const count = rows.reduce((total, row) => total + row.value.count, 0);
       return { count, effectId: id, runId: ctx.run.id, effects: rows.length };`
      : `const count = (await ctx.storage.get("count") ?? 0) + params.amount;
       await ctx.storage.set("count", count);
       return { count };`;
  const extensionRoot = join(root, "extensions", "automation-test");
  mkdirSync(extensionRoot, { recursive: true });
  writeFileSync(
    join(extensionRoot, "package.json"),
    JSON.stringify({
      name: "automation-test",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${mode.apiVersion}` },
    }),
  );
  writeFileSync(
    join(extensionRoot, "extension.ts"),
    `let cancelledSideEffect = false;
    let providerCreateStarted = false;
    let providerCancelCount = 0;
    export default {
      ${mode.storage === "records" ? "storage: { kinds: { effect: {} } }," : ""}
      workspaceTypes: [
        {
          id: "remote",
          ref: { kind: "workspace-type", id: "remote" },
          label: "Remote",
          async create(_ctx, input) {
            providerCreateStarted = true;
            // Provisioning must stay pending until the test requests cancellation.
            if (!input.signal.aborted) {
              await new Promise((resolve) => input.signal.addEventListener("abort", resolve, { once: true }));
            }
            return {
              providerRef: { version: 1, data: { remoteId: input.workspaceId } },
              state: "ready",
              executionKind: "remote",
              executionTarget: {
                kind: "remote",
                providerId: "pstdio.automation-test.workspace-type.remote",
                providerRef: { version: 1, data: { remoteId: input.workspaceId } },
              },
              capabilities: { files: "none", diff: false, merge: false, rebase: false, delete: true },
            };
          },
          async resolve(_ctx, input) {
            return {
              providerRef: input.providerRef,
              state: "ready",
              executionKind: "remote",
              executionTarget: {
                kind: "remote",
                providerId: "pstdio.automation-test.workspace-type.remote",
                providerRef: input.providerRef,
              },
              capabilities: { files: "none", diff: false, merge: false, rebase: false, delete: true },
            };
          },
          async cancel(_ctx, input) {
            // A remote provider takes time to cancel. Cancelling the run must wait for it.
            await new Promise((resolve) => setTimeout(resolve, 100));
            providerCancelCount += 1;
            return {
              providerRef: input.providerRef,
              state: "cancelled",
              executionKind: "remote",
              capabilities: { files: "none", diff: false, merge: false, rebase: false, delete: true },
            };
          },
        },
      ],
      harnesses: [
        {
          id: "remote-agent",
          ref: { kind: "harness", id: "remote-agent" },
          label: "Remote agent",
          cwdRequirement: "optional",
          capabilities: () => [],
          detect: () => ({ available: true }),
          start: () => ({
            agentSessionId: crypto.randomUUID(),
            done: Promise.resolve({ status: "completed" }),
            stop: () => {},
          }),
          resume: () => ({
            done: Promise.resolve({ status: "completed" }),
            stop: () => {},
          }),
        },
      ],
      commands: [
        { id: "authority", ref: {kind:"command",id:"authority"}, title:"Authority", automation:true,
          run: (ctx) => ctx.commands.execute({kind:"command",id:"authority-subject"}) },
        { id:"authority-subject", ref:{kind:"command",id:"authority-subject"}, title:"Subject",
          run: (ctx) => ctx.invocation.authority },
        {
          id: "launch",
          ref: { kind: "command", id: "launch" },
          title: "Launch",
          automation: true,
          params: { amount: { type: "number", required: true } },
          async run(ctx, params) {
            ${launch}
          },
        },
        {
          id: "blocking",
          ref: { kind: "command", id: "blocking" },
          title: "Blocking",
          automation: true,
          async run(ctx) {
            await new Promise((resolve, reject) => {
              if (ctx.signal.aborted) return reject(ctx.signal.reason);
              ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true });
            });
            cancelledSideEffect = true;
          },
        },
        {
          id: "provision",
          ref: { kind: "command", id: "provision" },
          title: "Provision",
          automation: true,
          async run(ctx) {
            const workspace = await ctx.workspaces.create({
              project_id: ctx.projectId,
              shorthand_base: "remote",
              provider_id: "pstdio.automation-test.workspace-type.remote",
            });
            await ctx.sessions.create({
              title: "Remote automation session",
              prompt: "Run remotely",
              workspaceId: workspace.id,
              harness: { harnessId: "pstdio.automation-test.harness.remote-agent" },
            });
          },
        },
        {
          id: "inspect",
          ref: { kind: "command", id: "inspect" },
          title: "Inspect",
          async run(ctx) {
            return {
              cancelledSideEffect,
              providerCreateStarted,
              providerCancelCount,
              sessionCount: (await ctx.sessions.query()).items.length,
            };
          },
        },
        {
          id: "large-result",
          ref: { kind: "command", id: "large-result" },
          title: "Large result",
          automation: true,
          async run() { return { payload: "å".repeat(33_000) }; },
        },
        {
          id: "large-error",
          ref: { kind: "command", id: "large-error" },
          title: "Large error",
          automation: true,
          async run() { throw new Error("å".repeat(5_000)); },
        },
        {
          id: "private",
          ref: { kind: "command", id: "private" },
          title: "Private",
          async run() { return { private: true }; },
        },
      ],
    };`,
  );
  return extensionRoot;
};

export const createAutomationProject = async (
  request: AppRequest,
  root: string,
  mode: ExtensionApiMode = legacyExtensionApi,
) => {
  const projectResponse = await request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Automation Project",
      initial_workspace: { provider_id: "pstdio.root", params: { path: root } },
    }),
  });
  if (projectResponse.status !== 201) throw new Error(`Project creation failed with HTTP ${projectResponse.status}.`);
  const projectId = ((await projectResponse.json()) as { id: string }).id;
  const enableResponse = await request(`/v1/projects/${projectId}/extensions/installed/automation-test/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Automation Test",
      extensionId: EXTENSION_ID,
      manifest: { id: EXTENSION_ID, name: "automation-test" },
      name: "automation-test",
      sourceHash: null,
      sourceKind: "local_path",
      sourcePath: writeAutomationExtension(root, mode),
      sourceRef: null,
      version: null,
    }),
  });
  if (enableResponse.status !== 200) throw new Error(`Extension enable failed with HTTP ${enableResponse.status}.`);
  return projectId;
};

export const queueLegacyRuns = async (databasePath: string, projectId: string) => {
  const database = await createDb({ path: databasePath });
  try {
    const db = createAutomationDBService(database.db);
    const principal = await db.getExtensionPrincipal({ projectId, extensionId: EXTENSION_ID });
    const queue = async (commandId: string, input: object) => {
      const { run } = await db.createRun({
        projectId,
        principalId: principal.id,
        tokenId: null,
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

export const convertAutomationHome = async (root: string, deviceId: string) => {
  const home = join(root, "home");
  const startedAt = Date.now();
  const installedSourcePath = writeAutomationExtension(root, recordsExtensionApi);
  try {
    const preparedRevision = await prepareExtensionRevision(installedSourcePath, {
      extensionApiMode: recordsExtensionApi,
    });
    await convertSqliteHome({
      home,
      startedAt,
      deviceId,
      projects: [],
      release: "0.53.0",
      extensionUpgrades: [{ installedSourcePath, preparedRevision }],
    });
    return join(home, "backups", `sqlite-upgrade-${startedAt}`, "automation-runs.jsonl");
  } finally {
    await stopExtensionPreparation();
  }
};
