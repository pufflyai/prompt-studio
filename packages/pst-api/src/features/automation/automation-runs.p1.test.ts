import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { prepareExtensionRevision } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import { createNativeStore } from "../../services/account/native-store";
import { convertSqliteHome } from "../../services/legacy-import/preferences";
import { openTestApp } from "../../test-utils/create-test-app";
import type { AppBindings } from "../../types";
import {
  BLOCKING_COMMAND_ID,
  COMMAND_ID,
  createAutomationProject,
  EXTENSION_ID,
  INSPECT_COMMAND_ID,
  issueAutomationToken,
  LARGE_ERROR_COMMAND_ID,
  LARGE_RESULT_COMMAND_ID,
  PRIVATE_COMMAND_ID,
  PROVISION_COMMAND_ID,
  queueLegacyRuns,
  RUNTIME_TOKEN,
  requestWithToken,
  writeAutomationExtension,
} from "./automation-runs.fixture";

let app: OpenAPIHono<AppBindings>;
let appDeps: Awaited<ReturnType<typeof openTestApp>>["deps"];
let closeApp: (() => Promise<void>) | undefined;
let accountRoot: string;
let projectId: string;
let tempRoot: string;
let previousPstdioHome: string | undefined;
let previousProvider: string | undefined;
let previousDefaultExtensions: string | undefined;

const runtimeRequest = (path: string, init: RequestInit = {}) => requestWithToken(app, RUNTIME_TOKEN, path, init);

const startRuntime = async (sqlite: boolean, persistent = sqlite) => {
  const home = join(tempRoot, "home");
  accountRoot = sqlite ? home : join(tempRoot, "storage");
  const created = await openTestApp({
    automationRunsPerMinute: 1,
    databasePath: persistent ? join(home, "pstdio.db") : ":memory:",
    storageRoot: persistent ? join(home, "storage") : accountRoot,
    host: { kind: "standalone", token: RUNTIME_TOKEN },
  });
  app = created.app;
  appDeps = created.deps;
  closeApp = created.close;

  expect(created.deps.extensionApiMode.storage).toBe(sqlite ? "records" : "legacy");
  expect("listByProject" in created.deps.activityEventsService).toBe(!sqlite);
  await created.extensionsReady;
};

const setup = async (mode: ExtensionApiMode, persistent = mode.storage === "records") => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-automation-runs-test-"));
  previousPstdioHome = process.env.PSTDIO_HOME;
  previousDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  mkdirSync(process.env.PSTDIO_HOME);
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";

  previousProvider = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  const sqlite = mode.storage === "records";
  process.env.PSTDIO_EXPERIMENTAL_SQLITE = sqlite ? "1" : "0";
  await startRuntime(sqlite, persistent);
  projectId = await createAutomationProject(runtimeRequest, tempRoot, mode);
};

const stopRuntime = async () => {
  await closeApp?.();
  closeApp = undefined;
};

afterEach(async () => {
  try {
    await closeApp?.();
  } finally {
    if (previousProvider === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    else process.env.PSTDIO_EXPERIMENTAL_SQLITE = previousProvider;
    closeApp = undefined;
    if (previousPstdioHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousPstdioHome;
    if (previousDefaultExtensions === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaultExtensions;
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

const expectDenied = async (eventType: string, token: string, calls: unknown[][]) => {
  if ("listByProject" in appDeps.activityEventsService) {
    const activity = await appDeps.activityEventsService.listByProject({
      projectId,
      resourceType: "automation_principal",
      eventType,
      limit: 10,
    });
    expect(activity.events).toHaveLength(1);
    expect(JSON.stringify(activity.events)).not.toContain(token);
    return;
  }
  const logs = calls.filter(
    ([entry]) => entry && typeof entry === "object" && "event" in entry && entry.event === eventType,
  );
  expect(logs).toHaveLength(1);
  expect(logs[0][0]).toMatchObject({ project_id: projectId });
  expect(JSON.stringify(logs)).not.toContain(token);
};
const testBoth = (name: string, run: () => Promise<void>, timeout?: number) => {
  for (const mode of [legacyExtensionApi, recordsExtensionApi]) {
    test(
      mode.storage === "records" ? `SQLite – ${name}` : name,
      async () => {
        await setup(mode);
        await run();
      },
      timeout,
    );
  }
};

const issueToken = (commandScopes = [COMMAND_ID]) => issueAutomationToken(runtimeRequest, projectId, commandScopes);

const machineRequest = (token: string, path: string, init: RequestInit = {}) =>
  requestWithToken(app, token, path, init);

describe("automation runs", () => {
  testBoth("stores one run for idempotent retries and executes the opted-in command once", async () => {
    const { token } = await issueToken();
    const path = `/v1/projects/${projectId}/automation-runs`;
    const request = (amount: number) =>
      machineRequest(token, path, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": "notion-page-1" },
        body: JSON.stringify({ commandId: COMMAND_ID, input: { params: { amount } } }),
      });

    const first = await request(2);
    expect(first.status).toBe(202);
    const firstRun = await first.json();

    const retry = await request(2);
    expect(retry.status).toBe(202);
    expect((await retry.json()).id).toBe(firstRun.id);

    const conflict = await request(3);
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe("idempotency_conflict");

    let completed: { status: string; result?: unknown } = firstRun;
    for (let attempt = 0; attempt < 50 && completed.status !== "succeeded"; attempt += 1) {
      await Bun.sleep(10);
      const response = await machineRequest(token, `${path}/${firstRun.id}`);
      completed = await response.json();
    }
    expect(completed).toMatchObject({ status: "succeeded", result: { count: 2 } });
    if (!("listByProject" in appDeps.activityEventsService)) {
      const response = await machineRequest(token, `${path}/${firstRun.id}/events`);
      expect(response.status).toBe(200);
      const { events } = await response.json();
      expect(events.map((event: { type: string }) => event.type)).toEqual(["queued", "running", "succeeded"]);
      expect(JSON.stringify(events)).not.toContain("notion-page-1");
      expect(completed).toMatchObject({ result: { runId: firstRun.id, effects: 1 } });
      return;
    }
    const activity = await appDeps.activityEventsService.listByProject({
      projectId,
      resourceType: "automation_run",
      limit: 10,
    });
    expect(activity.events.map((event) => event.event_type)).toEqual(
      expect.arrayContaining(["automation.queued", "automation.running", "automation.succeeded"]),
    );
    expect(JSON.stringify(activity.events)).not.toContain("notion-page-1");
  });

  testBoth("rejects machine credentials on unrelated routes", async () => {
    const { token } = await issueToken();

    using warnings = spyOn(apiLogger, "warn");
    const response = await machineRequest(token, `/v1/projects/${projectId}`);

    expect(response.status).toBe(401);
    await expectDenied("automation.route_denied", token, warnings.mock.calls);
  });

  testBoth("limits new runs without blocking an idempotent retry", async () => {
    const { token } = await issueToken();
    const path = `/v1/projects/${projectId}/automation-runs`;
    const request = (key: string) =>
      machineRequest(token, path, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ commandId: COMMAND_ID, input: { params: { amount: 1 } } }),
      });

    const first = await request("rate-limit-1");
    expect(first.status).toBe(202);
    const retry = await request("rate-limit-1");
    expect(retry.status).toBe(202);

    const limited = await request("rate-limit-2");
    expect(limited.status).toBe(429);
    expect((await limited.json()).code).toBe("automation_rate_limited");
  });

  testBoth("admits only one concurrent run at the rate boundary", async () => {
    const { token } = await issueToken();
    const path = `/v1/projects/${projectId}/automation-runs`;
    const request = (key: string) =>
      machineRequest(token, path, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ commandId: COMMAND_ID, input: { params: { amount: 1 } } }),
      });

    const responses = await Promise.all([request("concurrent-rate-1"), request("concurrent-rate-2")]);

    expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
  });

  testBoth("rejects automation input above the UTF-8 byte limit", async () => {
    const { token } = await issueToken();
    const response = await machineRequest(token, `/v1/projects/${projectId}/automation-runs`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "oversized-input" },
      body: JSON.stringify({
        commandId: COMMAND_ID,
        input: { params: { amount: 1 }, metadata: { payload: "å".repeat(33_000) } },
      }),
    });

    expect(response.status).toBe(413);
    expect((await response.json()).code).toBe("invalid_automation_input");
  });

  testBoth("fails a command result above the UTF-8 byte limit without storing it", async () => {
    const { token } = await issueToken([LARGE_RESULT_COMMAND_ID]);
    const path = `/v1/projects/${projectId}/automation-runs`;
    const createdResponse = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "oversized-result" },
      body: JSON.stringify({ commandId: LARGE_RESULT_COMMAND_ID, input: { params: {} } }),
    });
    const created = await createdResponse.json();

    let completed = created;
    for (let attempt = 0; attempt < 50 && completed.status !== "failed"; attempt += 1) {
      await Bun.sleep(10);
      completed = await (await machineRequest(token, `${path}/${created.id}`)).json();
    }

    expect(completed).toMatchObject({ status: "failed", result: null });
    expect(JSON.stringify(completed).length).toBeLessThan(2_000);
  });

  testBoth("replaces an oversized command error with a bounded public error", async () => {
    const { token } = await issueToken([LARGE_ERROR_COMMAND_ID]);
    const path = `/v1/projects/${projectId}/automation-runs`;
    const createdResponse = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "oversized-error" },
      body: JSON.stringify({ commandId: LARGE_ERROR_COMMAND_ID, input: { params: {} } }),
    });
    const created = await createdResponse.json();

    let completed = created;
    for (let attempt = 0; attempt < 50 && completed.status !== "failed"; attempt += 1) {
      await Bun.sleep(10);
      completed = await (await machineRequest(token, `${path}/${created.id}`)).json();
    }

    expect(completed).toMatchObject({
      status: "failed",
      error: { code: "command_error_too_large", retryable: false },
    });
    expect(JSON.stringify(completed).length).toBeLessThan(2_000);
  });
});

describe("automation run cancellation and credentials", () => {
  testBoth("waits for a running command to acknowledge cancellation before marking it cancelled", async () => {
    const { token } = await issueToken([BLOCKING_COMMAND_ID]);
    const path = `/v1/projects/${projectId}/automation-runs`;
    const createdResponse = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "cancel-blocked-command" },
      body: JSON.stringify({ commandId: BLOCKING_COMMAND_ID, input: { params: {} } }),
    });
    const created = await createdResponse.json();

    for (let attempt = 0; attempt < 50; attempt += 1) {
      const statusResponse = await machineRequest(token, `${path}/${created.id}`);
      if ((await statusResponse.json()).status === "running") break;
      await Bun.sleep(10);
    }

    const cancelledResponse = await machineRequest(token, `${path}/${created.id}/cancel`, { method: "POST" });
    expect(cancelledResponse.status).toBe(200);
    expect(await cancelledResponse.json()).toMatchObject({ status: "cancelled" });

    const inspectedResponse = await runtimeRequest(
      `/v1/projects/${projectId}/extensions/commands/${INSPECT_COMMAND_ID}/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "api", params: {} }),
      },
    );
    expect(await inspectedResponse.json()).toMatchObject({ outcome: { value: { cancelledSideEffect: false } } });
  });

  testBoth("cancels remote provisioning before a session is created and cleans up an accepted workspace", async () => {
    const { token } = await issueToken([PROVISION_COMMAND_ID]);
    const path = `/v1/projects/${projectId}/automation-runs`;
    const createdResponse = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "cancel-remote-provisioning" },
      body: JSON.stringify({ commandId: PROVISION_COMMAND_ID, input: { params: {} } }),
    });
    const created = await createdResponse.json();

    let providerCreateStarted = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const inspected = await runtimeRequest(
        `/v1/projects/${projectId}/extensions/commands/${INSPECT_COMMAND_ID}/execute`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ source: "api", params: {} }),
        },
      );
      const body = await inspected.json();
      providerCreateStarted = body.outcome?.value?.providerCreateStarted === true;
      if (providerCreateStarted) break;
      await Bun.sleep(10);
    }
    expect(providerCreateStarted).toBe(true);

    const cancelledResponse = await machineRequest(token, `${path}/${created.id}/cancel`, { method: "POST" });
    expect(cancelledResponse.status).toBe(200);
    expect(await cancelledResponse.json()).toMatchObject({ status: "cancelled" });

    const inspectedResponse = await runtimeRequest(
      `/v1/projects/${projectId}/extensions/commands/${INSPECT_COMMAND_ID}/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "api", params: {} }),
      },
    );
    expect(await inspectedResponse.json()).toMatchObject({
      outcome: { value: { providerCancelCount: 1, sessionCount: 0 } },
    });
  });

  testBoth("never lists raw credentials and rejects revoked or out-of-scope use", async () => {
    const { token } = await issueToken();
    const listedResponse = await runtimeRequest(`/v1/auth/tokens?projectId=${projectId}`);
    const listed = await listedResponse.json();
    expect(listedResponse.status).toBe(200);
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(listed.tokens[0]).not.toHaveProperty("token");

    const path = `/v1/projects/${projectId}/automation-runs`;
    using warnings = spyOn(apiLogger, "warn");
    const denied = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "private-command" },
      body: JSON.stringify({
        commandId: PRIVATE_COMMAND_ID,
        input: { params: {} },
      }),
    });
    expect(denied.status).toBe(403);
    expect((await denied.json()).code).toBe("automation_scope_denied");
    await expectDenied("automation.scope_denied", token, warnings.mock.calls);

    const tokenId = listed.tokens[0].id;
    expect((await runtimeRequest(`/v1/auth/tokens/${tokenId}`, { method: "DELETE" })).status).toBe(204);
    const revoked = await machineRequest(token, path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "revoked-token" },
      body: JSON.stringify({ commandId: COMMAND_ID, input: { params: { amount: 1 } } }),
    });
    expect(revoked.status).toBe(401);
  });
});

testBoth(
  "removing a Cloud copy cancels a blocking automation before draining finite command work",
  async () => {
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/v1/account") return Response.json({ features: { relay: true } });
        if (path === "/v1/workbenches") return Response.json([{ workbenchId: projectId }]);
        return Response.json({ ok: true });
      },
    });
    const work = appDeps.projectService.work;
    const original = work.run;
    const entered = Promise.withResolvers<void>();
    let pending: Promise<Response> | undefined;
    let runId: string | undefined;
    try {
      const { environmentId } = await appDeps.environmentService.get();
      await createNativeStore(join(accountRoot, "native-account.json")).save({
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        deviceId: environmentId,
        accountId: "account",
        token: "device-credential",
      });
      await appDeps.accountService.refresh();
      work.run = (id, task, signal, options) =>
        original(
          id,
          async (admitted) => {
            if (signal) entered.resolve();
            return task(admitted);
          },
          signal,
          options,
        );
      const { token } = await issueToken([BLOCKING_COMMAND_ID]);
      const created = await machineRequest(token, `/v1/projects/${projectId}/automation-runs`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": "remove-blocking" },
        body: JSON.stringify({ commandId: BLOCKING_COMMAND_ID, input: { params: {} } }),
      });
      expect(created.status).toBe(202);
      runId = (await created.json()).id;
      await entered.promise;
      pending = Promise.resolve(
        runtimeRequest(`/v1/account/projects/${projectId}/remove-local`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ discardUnsynced: true }),
        }),
      );
      // The blocking command only ends when cancelled, so any finite bound tells removal apart from waiting on it.
      // Loaded Windows runners have needed more than 500 ms to finish the removal itself.
      expect(
        await Promise.race([pending.then((response) => response.status), Bun.sleep(5_000).then(() => "blocked")]),
      ).toBe(200);
      expect(await appDeps.projectService.get(projectId)).toBeNull();
    } finally {
      // Cancel even when removal already hid the project, so a regression reports "blocked" instead of hanging here.
      if (runId) await appDeps.automationService.cancelProjectRuns(projectId);
      await pending;
      work.run = original;
      await manager.stop(true);
    }
  },
  15_000,
);

testBoth("a nested command keeps the authenticated automation run subject", async () => {
  const commandId = "pstdio.automation-test.command.authority";
  const { token } = await issueToken([commandId]);
  const response = await machineRequest(token, `/v1/projects/${projectId}/automation-runs`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "authority" },
    body: JSON.stringify({ commandId, input: { metadata: { subject: { kind: "human", principalId: "forged" } } } }),
  });
  expect(response.status).toBe(202);
  let run = await response.json();
  for (let attempt = 0; attempt < 50 && run.status !== "succeeded"; attempt++) {
    await Bun.sleep(10);
    run = await (await machineRequest(token, `/v1/projects/${projectId}/automation-runs/${run.id}`)).json();
  }
  expect(run).toMatchObject({
    status: "succeeded",
    result: {
      ok: true,
      value: { version: 1, projectId, subject: { kind: "automation", runId: run.id, commandRef: commandId } },
    },
  });
});

const launch = async (token: string) => {
  const path = `/v1/projects/${projectId}/automation-runs`;
  const response = await machineRequest(token, path, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "restart-retry" },
    body: JSON.stringify({ commandId: COMMAND_ID, input: { params: { amount: 4 } } }),
  });
  expect(response.status).toBe(202);
  let run = await response.json();
  for (let i = 0; i < 100 && ["queued", "running"].includes(run.status); i++) {
    await Bun.sleep(10);
    run = await (await machineRequest(token, `${path}/${run.id}`)).json();
  }
  expect(run).toMatchObject({
    status: "succeeded",
    result: { count: 4, effects: 1, runId: run.id },
  });
  expect(run.result.effectId).toBeString();
  return run;
};
test("SQLite forgets automation status at restart but a retry addresses the same durable effect", async () => {
  await setup(recordsExtensionApi);
  const { token } = await issueToken();
  const path = `/v1/projects/${projectId}/automation-runs`;
  const first = await launch(token);
  await stopRuntime();
  await startRuntime(true);
  for (const suffix of ["", "/events", "/cancel"]) {
    const response = await machineRequest(
      token,
      `${path}/${first.id}${suffix}`,
      suffix === "/cancel" ? { method: "POST" } : {},
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "run_unknown" });
  }
  const retried = await launch(token);
  expect(retried.id).toBe(first.id);
  expect(retried.result).toEqual(first.result);
}, 15000);

test("upgraded machine credentials retain their scope and revocations, and queued commands require a retry", async () => {
  await setup(legacyExtensionApi, true);
  const deviceId = (await appDeps.environmentService.get()).environmentId;
  const { token: revoked } = await issueToken();
  const listed = await (await runtimeRequest(`/v1/auth/tokens?projectId=${projectId}`)).json();
  expect((await runtimeRequest(`/v1/auth/tokens/${listed.tokens[0].id}`, { method: "DELETE" })).status).toBe(204);
  const { token } = await issueToken();
  await stopRuntime();
  await queueLegacyRuns(join(tempRoot, "home", "pstdio.db"), projectId);
  const installedSourcePath = writeAutomationExtension(tempRoot, recordsExtensionApi);
  const preparedRevision = await prepareExtensionRevision(installedSourcePath, {
    extensionApiMode: recordsExtensionApi,
  });
  await convertSqliteHome({
    home: join(tempRoot, "home"),
    release: "0.53.0",
    deviceId,
    projects: [],
    extensionUpgrades: [{ installedSourcePath, preparedRevision }],
  });
  process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
  await startRuntime(true);
  const checkUpgradeNotice = async () => {
    expect(await appDeps.automationService.listForExtension({ projectId, extensionId: EXTENSION_ID })).toEqual([]);
    const notices = await runtimeRequest(`/v1/projects/${projectId}/notifications`);
    expect(notices.status).toBe(200);
    const { items } = await notices.json();
    const interrupted = items.filter((item: { source: string }) => item.source === "automation");
    expect(interrupted).toHaveLength(1);
    expect(interrupted[0]).toMatchObject({
      source: "automation",
      title: "2 automation runs did not resume after the upgrade",
    });
    expect(interrupted[0].id).toBeString();
    return interrupted[0].id;
  };
  const notice = await checkUpgradeNotice();
  await stopRuntime();
  await startRuntime(true);
  expect(await checkUpgradeNotice()).toBe(notice);
  const attempt = (credential: string, commandId: string) =>
    machineRequest(credential, `/v1/projects/${projectId}/automation-runs`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "refused" },
      body: JSON.stringify({ commandId, input: { params: {} } }),
    });
  expect((await attempt(revoked, COMMAND_ID)).status).toBe(401);
  const denied = await attempt(token, LARGE_RESULT_COMMAND_ID);
  expect(denied.status).toBe(403);
  expect((await denied.json()).code).toBe("automation_scope_denied");
  await launch(token);
}, 30000);
