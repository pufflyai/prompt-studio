import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { monitoringCommands } from "../workspace-monitoring-commands";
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

test("active node count uses the selected deployment's Ready telemetry and distinguishes zero from missing data", async () => {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), projectId: "project", params: {} });
  const deployment = { id: "production", managerOrigin: "https://cloud.example.test/accounts" };
  ctx.workspaces.getDefault = async () => ({ id: "local", executionKind: "local", rootPath: "/project" });
  ctx.account.deployment = async () => ({
    deploymentOrigin: "https://cloud.example.test",
    managerOrigin: deployment.managerOrigin,
    activeManagerOrigin: null,
  });
  ctx.settings.all = async () => ({ relayMonitoringDeployment: deployment.id });
  let count: string | undefined = "3";
  let query = "";
  let responseDeployment = deployment.id;
  ctx.connections.request = async <T>(_id: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    if (input.path === "/health") {
      return {
        status: 200,
        headers: {} as Record<string, string>,
        body: { status: "ok", schemaVersion: 1, environment: "prod", deployment } as T,
      };
    }
    query = new URL(input.path, "https://metrics.example.test").searchParams.get("query") ?? "";
    expect(input.headers?.["x-pstdio-monitoring-deployment"]).toBe(deployment.id);
    return {
      status: 200,
      headers: {
        "x-pstdio-monitoring-deployment": responseDeployment,
        "x-pstdio-monitoring-manager-origin": deployment.managerOrigin,
      },
      body: {
        status: "success",
        data: { result: count === undefined ? [] : [{ metric: {}, value: [1, count] }] },
      } as T,
    };
  };
  const read = () => monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, {});
  expect(await read()).toEqual({ activeNodes: 3 });
  expect(query).toContain('kube_node_status_condition{environment="prod",condition="Ready",status="true"}');
  count = "0";
  expect(await read()).toEqual({ activeNodes: 0 });
  count = undefined;
  expect(await read()).toEqual({ activeNodes: null });
  count = "5";
  responseDeployment = "other";
  expect(await read()).toEqual({ activeNodes: null });
});
