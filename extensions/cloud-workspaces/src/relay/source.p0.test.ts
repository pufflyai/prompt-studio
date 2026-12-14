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
  const requests: URL[] = [];
  let responseDeployment = deployment.id;
  ctx.connections.request = async <T>(_id: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    if (input.path === "/health") {
      return {
        status: 200,
        headers: {} as Record<string, string>,
        body: { status: "ok", schemaVersion: 1, environment: "prod", deployment } as T,
      };
    }
    const url = new URL(input.path, "https://metrics.example.test");
    requests.push(url);
    query = url.searchParams.get("query") ?? "";
    const start = Number(url.searchParams.get("start"));
    const end = Number(url.searchParams.get("end"));
    const step = Number(url.searchParams.get("step"));
    expect(input.headers?.["x-pstdio-monitoring-deployment"]).toBe(deployment.id);
    return {
      status: 200,
      headers: {
        "x-pstdio-monitoring-deployment": responseDeployment,
        "x-pstdio-monitoring-manager-origin": deployment.managerOrigin,
      },
      body: {
        status: "success",
        data: {
          result:
            count === undefined
              ? []
              : [
                  url.pathname.endsWith("/query_range")
                    ? {
                        metric: {},
                        values: [
                          [start, count],
                          [start + 2 * step, "0"],
                          [end - step, "2"],
                        ],
                      }
                    : { metric: {}, value: [1, count] },
                ],
        },
      } as T,
    };
  };
  const read = () => monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, {});
  expect(await read()).toEqual({ activeNodes: 3 });
  expect(query).toContain('kube_node_status_condition{environment="prod",condition="Ready",status="true"}');
  const history = await monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, { range: "week" });
  const request = requests.at(-1)!;
  const start = Number(request.searchParams.get("start"));
  const end = Number(request.searchParams.get("end"));
  const step = Number(request.searchParams.get("step"));
  expect(request.pathname).toBe("/prometheus/api/v1/query_range");
  expect(end - start).toBe(7 * 24 * 3600);
  expect(history.activeNodes).toBeNull();
  expect(history.nodeHistory).toMatchObject({ start, end });
  expect(history.nodeHistory?.points).toHaveLength(121);
  expect(history.nodeHistory?.points.slice(0, 3)).toEqual([
    { time: start, value: 3 },
    { time: start + step, value: null },
    { time: start + 2 * step, value: 0 },
  ]);
  expect(history.nodeHistory?.points.at(-1)).toEqual({ time: end, value: null });

  count = "0";
  expect(await read()).toEqual({ activeNodes: 0 });
  count = undefined;
  expect(await read()).toEqual({ activeNodes: null });
  count = "5";
  responseDeployment = "other";
  expect(await read()).toEqual({ activeNodes: null });
  expect(await monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, { range: "hour" })).toEqual({
    activeNodes: null,
  });
});

test("deployment counts use the selected reader and distinguish an absent count from zero", async () => {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), projectId: "project", params: {} });
  const deployment = { id: "production", managerOrigin: "https://cloud.example.test/accounts" };
  ctx.workspaces.getDefault = async () => ({ id: "local", executionKind: "local", rootPath: "/project" });
  ctx.account.deployment = async () => ({
    deploymentOrigin: "https://cloud.example.test",
    managerOrigin: deployment.managerOrigin,
    activeManagerOrigin: null,
  });
  let monitoringDeployment = deployment.id;
  ctx.settings.all = async () => ({ relayMonitoringDeployment: monitoringDeployment });
  let samples = [
    { metric: { __name__: "pstdio_manager_user_accounts" }, value: [1, "0"] },
    { metric: { __name__: "pstdio_psx_available_extensions" }, value: [1, "12"] },
  ];
  ctx.connections.request = async <T>(_id: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    if (input.path !== "/health") {
      const url = new URL(input.path, "https://metrics.example.test");
      expect(url.pathname).toBe("/prometheus/api/v1/query");
      expect(url.searchParams.get("query")).toContain('environment="prod"');
      expect(input.headers?.["x-pstdio-monitoring-deployment"]).toBe(deployment.id);
    }
    return {
      status: 200,
      headers: {
        "x-pstdio-monitoring-deployment": deployment.id,
        "x-pstdio-monitoring-manager-origin": deployment.managerOrigin,
      },
      body: (input.path === "/health"
        ? { status: "ok", schemaVersion: 1, environment: "prod", deployment }
        : { status: "success", data: { result: samples } }) as T,
    };
  };
  const read = () => monitoringCommands["deployed.monitoring-counts"].run(ctx, {});
  expect(await read()).toEqual({ extensions: 12, accounts: 0 });
  samples = samples.slice(1);
  expect(await read()).toEqual({ extensions: 12, accounts: null });
  monitoringDeployment = "other";
  expect(await read()).toEqual({ extensions: null, accounts: null });
});
