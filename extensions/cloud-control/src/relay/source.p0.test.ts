import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { createRunStorage } from "../testing/run-storage-fixture";
import { monitoringCommands } from "../workspace-monitoring-commands";
import { checkConnection } from "./connection";
import { readFailures, readLogPage } from "./failures";
import { readGcpComputeCost, readSnapshot } from "./source";

function fixture() {
  const ctx = makeCommandContext({ storage: createRunStorage(), projectId: "project", params: {} });
  ctx.workspaces.getDefault = async () => ({ id: "local", executionKind: "local", rootPath: "/project" });
  let session = {
    accountId: "operator",
    deviceId: "local-device",
    managerOrigin: "https://first.example.test/accounts",
    generation: "first-sign-in",
  };
  let signedIn = true;
  const deployment = () => ({ id: "production", managerOrigin: session.managerOrigin });
  ctx.account.workspaceSession = async () => (signedIn ? session : null);
  const health = () => ({ status: "ok", schemaVersion: 1, environment: "prod", deployment: deployment() });
  const address = (path: string) => {
    const prefix = "/v1/workspaces/monitoring";
    expect(path.startsWith(`${prefix}/`)).toBe(true);
    const url = new URL(path.slice(prefix.length), session.managerOrigin);
    if (url.pathname !== "/health") {
      expect(url.searchParams.get("deployment")).toBe(deployment().id);
      expect(url.searchParams.get("environment")).toBe("prod");
    }
    return url;
  };
  const requests: URL[] = [];
  ctx.account.workspaceRequest = async ({ expected, method, path }) => {
    expect(method).toBe("GET");
    expect(expected).toEqual(session);
    const url = address(path);
    requests.push(url);
    if (url.pathname === "/failures") return { status: 200, body: [] };
    return { status: 200, body: url.pathname === "/health" ? health() : { status: "success", data: { result: [] } } };
  };
  const select = (origin: string) => {
    session = { ...session, managerOrigin: `${origin}/accounts`, generation: `session:${origin}` };
  };
  return {
    ctx,
    health,
    deployment,
    address,
    requests,
    select,
    signOut: () => {
      signedIn = false;
    },
  };
}

test("Relay observations and failure pages follow the selected Cloud sign-in without a reader connection", async () => {
  const { ctx, deployment, requests, select, signOut } = fixture();
  const first = await readSnapshot(ctx, { section: "Failures" });
  const page = await readFailures(ctx, "24h");
  expect(first.deployment).toEqual(deployment());
  expect(page.deployment).toEqual(deployment());
  select("https://second.example.test");
  expect((await readSnapshot(ctx, { section: "Failures" })).deployment).toEqual(deployment());
  expect((await checkConnection(ctx)).deployment).not.toEqual(page.deployment);
  expect(await checkConnection(ctx)).not.toHaveProperty("session");
  signOut();
  const requestCount = requests.length;
  expect((await readSnapshot(ctx, {})).deployment).toBeUndefined();
  expect(requests).toHaveLength(requestCount);
});

test("Cloud monitoring rejects mismatched or changed sign-ins", async () => {
  const { ctx, health, select } = fixture();
  const read = () => monitoringCommands["deployed.monitoring-counts"].run(ctx, {});
  ctx.account.workspaceRequest = async () => ({
    status: 200,
    body: { ...health(), deployment: { id: "production", managerOrigin: "https://other.example.test/accounts" } },
  });
  expect(await read()).toEqual({ extensions: null, accounts: null });
  ctx.account.workspaceRequest = async () => {
    select("https://second.example.test");
    return { status: 200, body: health() };
  };
  expect(await read()).toEqual({ extensions: null, accounts: null });
});

test("the log query distinguishes a backend outage from revoked access", async () => {
  const { ctx, health } = fixture();
  let status = 503;
  ctx.account.workspaceRequest = async ({ path }) =>
    path.endsWith("/health") ? { status: 200, body: health() } : { status };

  expect(await readLogPage(ctx, "24h")).toEqual({ status: "unavailable" });
  status = 403;
  expect(await readLogPage(ctx, "24h")).toEqual({
    status: "access",
    message: "Cloud monitoring is restricted to deployment operators.",
  });
});

test("failure pages continue after a full batch at one timestamp", async () => {
  const { ctx, health, address } = fixture();
  const timestamp = BigInt(Date.now() - 60_000) * 1_000_000n;
  const tied = { timestamp: String(timestamp), service: "relay", code: "request_failed" };
  const older = { ...tied, timestamp: String(timestamp - 1n) };
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    const end = BigInt(url.searchParams.get("end")!);
    return { status: 200, body: end > timestamp ? Array.from({ length: 200 }, () => tied) : [older] };
  };
  const first = await readFailures(ctx, "24h");
  expect(first.boundaryLimited).toBe(true);
  expect(typeof first.next).toBe("string");
  const second = await readFailures(ctx, "24h", first.next!);
  expect(second).toMatchObject({ rows: [older], next: null });
});

test("health refresh fetches only health observations while a separate snapshot fetches the four main Relay charts", async () => {
  const { ctx, requests } = fixture();
  const health = await readSnapshot(ctx, { section: "Health" });
  expect(health.panels).toHaveLength(0);
  expect(
    requests
      .map((url) => url.searchParams.get("view"))
      .filter(Boolean)
      .sort(),
  ).toEqual(["health", "observed", "status"]);
  requests.length = 0;
  const snapshot = await readSnapshot(ctx, { section: "Charts" });
  expect(snapshot.health).toHaveLength(0);
  expect(snapshot.panels.map(({ id }) => id)).toEqual(["latency", "errors", "cpu", "memory"]);
  expect(requests.filter(({ pathname }) => pathname === "/health")).toHaveLength(1);
  expect(requests).toHaveLength(snapshot.panels.length + 1);
});

test("the GCP estimate distinguishes a disabled monitoring gateway from an empty VM inventory", async () => {
  const { ctx, health } = fixture();
  const read = () => monitoringCommands["deployed.monitoring-compute-cost"].run(ctx, {});
  expect(await read()).toMatchObject({ monthlyUsd: null, reason: "empty-inventory" });
  ctx.account.workspaceRequest = async () => ({ status: 404 });
  expect(await read()).toMatchObject({ monthlyUsd: null, reason: "monitoring-disabled" });
  ctx.account.workspaceRequest = async ({ path }) =>
    path.endsWith("/health") ? { status: 200, body: health() } : { status: 400 };
  expect(await read()).toMatchObject({ monthlyUsd: null, reason: "inventory-unavailable" });
});

test("the GCP estimate prices observed instances by shape and region and estimates gaps and excludes Spot VMs", async () => {
  const { ctx, health, address } = fixture();
  let extraInstance: "e2-medium" | "spot" | "invalid" | undefined;
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    expect(url.searchParams.get("view")).toBe("gke-instances");
    const end = Number(url.searchParams.get("end"));
    const result: { metric: Record<string, string>; values: [number, string][] }[] = [
      {
        metric: {
          label_topology_kubernetes_io_region: "us-central1",
          label_node_kubernetes_io_instance_type: "e2-standard-2",
        },
        values: [[end, "1"]],
      },
      {
        metric: {
          label_topology_kubernetes_io_region: "europe-west3",
          label_node_kubernetes_io_instance_type: "e2-custom-6-12288",
        },
        values: [[end, "2"]],
      },
    ];
    if (extraInstance) {
      result.push({
        metric: {
          label_topology_kubernetes_io_region: "us-central1",
          label_node_kubernetes_io_instance_type: "e2-medium",
          ...(extraInstance === "spot" && { label_cloud_google_com_gke_spot: "true" }),
        },
        values: [[end, extraInstance === "invalid" ? "NaN" : "1"]],
      });
    }
    return { status: 200, body: { status: "success", data: { result } } };
  };
  const read = () => readGcpComputeCost(ctx, new Date("2026-12-15T00:00:00Z"));
  const cost = await read();
  const frankfurtCustom = 6 * 0.02950888 + 12 * 0.003954321;
  const history = cost.history!;
  const hours = (history.end - history.start) / 3600;
  expect(history.partial).toBe(true);
  expect(cost.monthlyUsd).toBeGreaterThan(0);
  expect(cost.monthlyUsd).toBeCloseTo((0.06701142 + 2 * frankfurtCustom) * hours);
  expect(cost.instances).toBe(3);
  expect(history.points[0]?.costUsd).toBe(0);
  extraInstance = "e2-medium";
  expect((await read()).monthlyUsd).toBeGreaterThan(cost.monthlyUsd!);
  extraInstance = "invalid";
  expect(await read()).toMatchObject({ monthlyUsd: null, instances: null });
  extraInstance = "spot";
  expect(await read()).toMatchObject({ monthlyUsd: null, unpricedInstances: 1, instances: 4 });
});

test("active node count uses the selected deployment's Ready telemetry and distinguishes zero from missing data", async () => {
  const { ctx, health, address, requests } = fixture();
  let count: string | undefined = "3";
  let responseStatus = 200;
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    requests.push(url);
    expect(url.searchParams.get("view")).toBe("nodes");
    const start = Number(url.searchParams.get("start"));
    const end = Number(url.searchParams.get("end"));
    const step = Number(url.searchParams.get("step"));
    return {
      status: responseStatus,
      body: {
        status: "success",
        data: {
          result:
            count === undefined
              ? []
              : [
                  url.searchParams.has("start")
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
      },
    };
  };
  const read = () => monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, {});
  expect(await read()).toEqual({ activeNodes: 3 });
  const history = await monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, { range: "week" });
  const request = requests.at(-1)!;
  const start = Number(request.searchParams.get("start"));
  const end = Number(request.searchParams.get("end"));
  const step = Number(request.searchParams.get("step"));
  expect(request.pathname).toBe("/metrics");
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
  responseStatus = 502;
  expect(await read()).toEqual({ activeNodes: null });
  expect(await monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, { range: "hour" })).toEqual({
    activeNodes: null,
  });
});

test("deployment counts use signed-in Cloud monitoring and distinguish an absent count from zero", async () => {
  const { ctx, health, address } = fixture();
  let samples = [
    { metric: { __name__: "pstdio_manager_user_accounts" }, value: [1, "0"] },
    { metric: { __name__: "pstdio_psx_available_extensions" }, value: [1, "12"] },
  ];
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    expect(url.pathname).toBe("/metrics");
    expect(url.searchParams.get("view")).toBe("counts");
    return { status: 200, body: { status: "success", data: { result: samples } } };
  };
  const read = () => monitoringCommands["deployed.monitoring-counts"].run(ctx, {});
  expect(await read()).toEqual({ extensions: 12, accounts: 0 });
  samples = samples.slice(1);
  expect(await read()).toEqual({ extensions: 12, accounts: null });
  ctx.account.workspaceRequest = async () => ({ status: 403 });
  expect(await read()).toEqual({ extensions: null, accounts: null });
});

test("health includes the deployment checks even without optional canaries", async () => {
  const { ctx, health, address } = fixture();
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    const end = Number(url.searchParams.get("end"));
    const result = end
      ? [
          { metric: { check: "dns_tls" }, values: [[end - 60, "1"]] },
          { metric: { check: "dns_tls", job: "probe" }, values: [[end, "0"]] },
          { metric: { check: "monitoring" }, values: [[end, "3"]] },
        ]
      : [];
    return { status: 200, body: { status: "success", data: { result } } };
  };
  const snapshot = await readSnapshot(ctx, { section: "Health", range: "1h" });
  expect(snapshot.health).toContainEqual(expect.objectContaining({ check: "DNS and TLS", state: "Healthy" }));
  expect(snapshot.health).toContainEqual(expect.objectContaining({ check: "Monitoring", state: "Failing" }));
});

test("monthly history keeps completed hours fixed across refreshes and prices the partial hour", async () => {
  const { ctx, address, health } = fixture();
  const start = Date.UTC(2026, 11, 1) / 1000;
  const metric = {
    label_topology_kubernetes_io_region: "us-central1",
    label_node_kubernetes_io_instance_type: "e2-standard-2",
  };
  ctx.account.workspaceRequest = async ({ path }) => {
    const url = address(path);
    if (url.pathname === "/health") return { status: 200, body: health() };
    const params = url.searchParams;
    const series = params.has("time")
      ? { metric, value: [Number(params.get("time")), "4"] }
      : {
          metric,
          values: [
            [start, "2"],
            [Number(params.get("end")), "1"],
          ],
        };
    return { status: 200, body: { status: "success", data: { result: [series] } } };
  };
  const read = (offset: number) => readGcpComputeCost(ctx, new Date((start + 5400 + offset) * 1000));
  const first = await read(0);
  const next = await read(30);
  expect(first.instances).toBe(4);
  expect(first.history?.partial).toBe(false);
  expect(first.history?.points[1]).toEqual(next.history?.points[1]);
  expect(first.history?.points.at(-1)?.costUsd).toBeCloseTo(2.5 * 0.06701142);
  expect(next.history?.points.at(-1)?.costUsd).toBeGreaterThan(first.history!.points.at(-1)!.costUsd);
});

test("fixed UTC ranges stay aligned across Relay and node queries", async () => {
  const { ctx, requests } = fixture();
  const to = Math.floor(Date.now() / 60000) * 60000 - 3600000;
  const from = to - 121 * 60000;
  const timeRange = `${from}:${to}`;
  const snapshot = await readSnapshot(ctx, { section: "Charts", timeRange });
  expect(snapshot).toMatchObject({ start: from / 1000, end: to / 1000 });
  await monitoringCommands["deployed.monitoring-active-nodes"].run(ctx, { range: timeRange });
  const metrics = requests.filter((u) => u.pathname === "/metrics");
  expect(metrics).toHaveLength(5);
  for (const url of metrics) {
    expect(Number(url.searchParams.get("start"))).toBe(from / 1000);
    expect(Number(url.searchParams.get("end"))).toBe(to / 1000);
    expect(Number.isInteger(Number(url.searchParams.get("step")))).toBe(true);
  }
});

test("historical capacity uses the selected end while the status badge stays current", async () => {
  const { ctx, requests } = fixture();
  const to = Math.floor(Date.now() / 60000) * 60000 - 3600000;
  await readSnapshot(ctx, { section: "Infrastructure", timeRange: `${to - 3600000}:${to}` });
  const instant = (view: string) =>
    Number(requests.find((url) => url.searchParams.get("view") === view)?.searchParams.get("time"));
  expect(instant("capacity")).toBe(to / 1000);
  expect(instant("status")).toBeGreaterThan(to / 1000);
});

test("Relay reports the effective period and rejects fixed windows beyond retention", async () => {
  const { ctx } = fixture();
  const snapshot = await readSnapshot(ctx, { section: "Charts", timeRange: "15m" });
  expect(snapshot.range).toBe("15m");
  expect(snapshot.end - snapshot.start).toBe(900);
  const from = Math.floor(Date.now() / 60000) * 60000 - 7 * 86400000 - 60000;
  await expect(readSnapshot(ctx, { section: "Charts", timeRange: `${from}:${from + 60000}` })).rejects.toThrow("range");
});
