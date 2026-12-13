import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { readFailures } from "./failures";
import { readSnapshot } from "./source";

test("Relay observations and failure pages identify the selected deployment even while signed out", async () => {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), projectId: "project", params: {} });
  let origin = "https://first.example.test";
  const deployment = () => ({ id: "production", managerOrigin: `${origin}/accounts` });
  ctx.workspaces.getDefault = async () => ({ id: "local", executionKind: "local", rootPath: "/project" });
  ctx.account.deployment = async () => ({
    deploymentOrigin: origin,
    managerOrigin: deployment().managerOrigin,
    activeManagerOrigin: null,
  });
  ctx.settings.all = async () => ({ relayMonitoringDeployment: deployment().id });
  ctx.connections.request = async <T>(_id: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) => ({
    status: 200,
    headers: {
      "x-pstdio-monitoring-deployment": deployment().id,
      "x-pstdio-monitoring-manager-origin": deployment().managerOrigin,
    },
    body: (input.path === "/health"
      ? { status: "ok", schemaVersion: 1, environment: "prod", deployment: deployment() }
      : { status: "success", data: { result: [] } }) as T,
  });
  const first = await readSnapshot(ctx, { section: "Failures" });
  const page = await readFailures(ctx, "24h");
  expect(first.deployment).toEqual(deployment());
  expect(page.deployment).toEqual(deployment());
  origin = "https://second.example.test";
  const second = await readSnapshot(ctx, { section: "Failures" });
  expect(second.deployment).toEqual(deployment());
  expect(second.deployment).not.toEqual(page.deployment);
  ctx.settings.all = async () => ({ relayMonitoringDeployment: "other" });
  expect((await readSnapshot(ctx, {})).deployment).toBeUndefined();
});
