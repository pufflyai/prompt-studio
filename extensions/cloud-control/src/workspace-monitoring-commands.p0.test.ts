import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { deployedMachineLogs } from "./deployed-machine";
import type { ControllerMachine } from "./machines";
import { createRunStorage } from "./testing/run-storage-fixture";
import { monitoringCommands } from "./workspace-monitoring-commands";

const end = Date.parse("2026-11-26T12:00:00Z");
const hour = 3_600_000;
const machine = {
  id: "sample",
  external_id: "preview & test",
  state: "succeeded",
  template: { name: "preview", version: "1", digest: "digest" },
  created_at: new Date(end - 2 * hour).toISOString(),
  ready_at: new Date(end - hour).toISOString(),
  terminal_at: new Date(end - hour / 2).toISOString(),
} satisfies Partial<ControllerMachine>;

function fixture(respond: (path: string) => unknown) {
  const paths: string[] = [];
  const ctx = makeCommandContext({
    storage: createRunStorage(),
    projectId: "project",
    params: {},
    overrides: {
      extensionId: "pstdio.cloud-control",
      settings: {
        all: async () => ({ monitoringDefaultHourlyUsd: "0.5" }),
        get: async () => undefined,
        set: async () => {},
        delete: async () => {},
      },
      connections: {
        request: async <T>(
          _connection: Parameters<ExtensionConnectionsApi["request"]>[0],
          input: Parameters<ExtensionConnectionsApi["request"]>[1],
        ) => {
          paths.push(input.path);
          return { status: 200, headers: {}, body: respond(input.path) as T };
        },
      },
    },
  });
  Reflect.deleteProperty(ctx.account, "workspaceSession");
  return { paths, ctx };
}

test("monitoring requests one filtered cursor page and returns a routable workspace with the same estimate as detail", async () => {
  const { paths, ctx } = fixture((path) =>
    path.startsWith("/v1/workspaces?") ? { items: [machine], next_cursor: "more" } : machine,
  );
  const list = await monitoringCommands["deployed.monitoring-workspaces"].run(ctx, {
    name: machine.external_id,
    state: "succeeded",
    cursor: "cursor",
    range: "hour",
    asOf: end,
  });
  const detail = await monitoringCommands["deployed.monitoring-workspace"].run(ctx, {
    machineId: machine.id,
    range: "hour",
    asOf: end,
  });

  expect(paths).toEqual([
    "/v1/workspaces?limit=25&external_id=preview+%26+test&state=succeeded&cursor=cursor",
    "/v1/workspaces/sample",
  ]);
  expect(list.nextCursor).toBe("more");
  expect(list.rows[0]).toMatchObject({ runtimeMs: hour / 2, costUsd: 0.25, resource: { id: machine.id } });
  expect(detail).toMatchObject(list.rows[0]);
});

test("monitoring summary can price the legacy activity response without template groups", async () => {
  const { paths, ctx } = fixture(() => ({
    running: 1,
    peak: 1,
    points: [
      { count: 1, time: end - hour },
      { count: 1, time: end },
    ],
  }));
  const value = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "hour" });
  expect(paths).toEqual(["/v1/workspaces/activity?range=hour"]);
  expect(value.runningByTemplate).toBeNull();
  expect(value.templateHistory).toBeNull();
  expect(value.monthlyCostUsd).toBe(360);
  expect(value.usage).toMatchObject({ runtimeMs: hour, costUsd: 0.5, unpricedRuntimeMs: 0 });
});

test("monitoring detail and logs accept an account-scoped ID returned by monitoring", async () => {
  const { paths, ctx } = fixture(() => null);
  const session = {
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "session-a",
  };
  ctx.account.workspaceSession = async () => session;
  ctx.account.workspaceRequest = async ({ path }) => {
    paths.push(path);
    if (path === "/v1/workspaces?limit=25") return { status: 200, body: { items: [machine], next_cursor: null } };
    if (path.endsWith("/conversation/open")) return { status: 200, body: { turns: [] } };
    if (path.includes("?")) return { status: 200, body: { items: [], next_cursor: null } };
    if (path === "/v1/workspaces/sample") return { status: 200, body: machine };
    return { status: 404, body: null };
  };
  const list = await monitoringCommands["deployed.monitoring-workspaces"].run(ctx, { asOf: end });
  const id = list.rows[0]!.resource.id;
  expect(id).toStartWith("cloud.");
  const detail = await monitoringCommands["deployed.monitoring-workspace"].run(ctx, { machineId: id, asOf: end });
  expect(detail.resource.id).toBe(id);
  expect(await deployedMachineLogs.run(ctx, { machineId: id })).toMatchObject({ machineId: machine.id });
  expect(paths.sort()).toEqual([
    "/v1/workspaces/sample",
    "/v1/workspaces/sample", // The output reader chooses the log source from the workspace purpose.
    "/v1/workspaces/sample/conversation/open",
    "/v1/workspaces/sample/conversation?limit=100",
    "/v1/workspaces/sample/logs?limit=100",
    "/v1/workspaces?limit=25",
  ]);
  ctx.account.workspaceSession = async () => ({ ...session, accountId: "account-b" });
  await expect(deployedMachineLogs.run(ctx, { machineId: id })).rejects.toThrow("Cloud sign-in changed");
});

test("monitoring includes historical counts for templates that have stopped running", async () => {
  const count = (start: number, current: number) => [
    { time: end - hour, count: start },
    { time: end, count: current },
  ];
  const { ctx } = fixture(() => ({
    running: 5,
    peak: 12,
    points: count(12, 5),
    byTemplate: [
      { template: "finished", points: count(8, 0) },
      { template: "web-preview", points: count(4, 2) },
      { template: "test-runner", points: count(0, 3) },
    ],
  }));
  const summary = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "hour" });
  expect(summary.templateHistory).toEqual([
    { template: "finished", points: count(8, 0) },
    { template: "web-preview", points: count(4, 2) },
    { template: "test-runner", points: count(0, 3) },
  ]);
  expect(summary.runningByTemplate).toEqual([
    { template: "test-runner", count: 3 },
    { template: "web-preview", count: 2 },
  ]);
});

test("monitoring splits shared jobs across pages by their project template, including completed runs", async () => {
  const job = (project_template: string) => ({
    ...machine,
    template: { name: "workspace-job" },
    metadata: { project_template },
  });
  const { ctx } = fixture((path) => {
    if (path.includes("activity"))
      return {
        running: 1,
        peak: 2,
        points: [
          { time: end - hour, count: 2 },
          { time: end - hour / 2, count: 1 },
          { time: end, count: 1 },
        ],
        byTemplate: [
          {
            template: "workspace-job",
            points: [
              { time: end - hour, count: 2 },
              { time: end - hour / 2, count: 1 },
              { time: end, count: 1 },
            ],
          },
        ],
      };
    if (path.includes("cursor=next")) return { items: [job("pst-test")], next_cursor: null };
    return { items: [{ ...job("pst-previews"), state: "ready", terminal_at: null }], next_cursor: "next" };
  });
  const result = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "hour" });
  expect(result.runningByTemplate).toEqual([{ template: "pst-previews", count: 1 }]);
  expect(result.templateHistory?.find((row) => row.template === "pst-test")?.points).toEqual([
    { time: end - hour, count: 1 },
    { time: end - hour / 2, count: 0 },
    { time: end, count: 0 },
  ]);
});

test("template breakdown preserves aggregate activity without visible machine metadata", async () => {
  const points = [
    { time: end - hour, count: 3 },
    { time: end, count: 3 },
  ];
  const { ctx } = fixture((path) =>
    path.includes("activity")
      ? { running: 3, peak: 3, points, byTemplate: [{ template: "workspace-job", points }] }
      : {
          items: [
            {
              ...machine,
              template: { name: "workspace-job" },
              terminal_at: null,
              metadata: { project_template: "pst-test" },
            },
          ],
          next_cursor: null,
        },
  );
  ctx.settings.all = async () => ({ monitoringHourlyUsd: { "workspace-job": 0.5, "pst-test": 1 } });
  const summary = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "hour" });
  expect(summary.runningByTemplate).toEqual([
    { template: "workspace-job", count: 2 },
    { template: "pst-test", count: 1 },
  ]);
  expect(summary.usage).toMatchObject({ runtimeMs: 3 * hour, unpricedRuntimeMs: 0 });
  expect(summary.usage.costUsd).toBeCloseTo(2);
});

test("same-named templates keep their controller and job rates when combined for display", async () => {
  const counts = (count: number) => [
    { time: end - hour, count },
    { time: end, count },
  ];
  const { ctx } = fixture((path) =>
    path.includes("/activity")
      ? {
          running: 2,
          peak: 2,
          points: counts(2),
          byTemplate: [
            { template: "workspace-job", points: counts(1) },
            { template: "web", points: counts(1) },
          ],
        }
      : {
          items: [
            {
              ...machine,
              template: { name: "workspace-job" },
              metadata: { project_template: "web" },
              terminal_at: null,
            },
          ],
          next_cursor: null,
        },
  );
  ctx.settings.all = async () => ({ monitoringDefaultHourlyUsd: "0.5", monitoringHourlyUsd: { "workspace-job": 2 } });
  const result = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "hour" });
  expect(result.runningByTemplate).toEqual([{ template: "web", count: 2 }]);
  expect(result.usage.costUsd).toBeCloseTo(2.5);
});

test("compacted weekly history keeps project names, time-weighted runtime and exact running counts", async () => {
  const points = Array.from({ length: 169 }, (_, i) => ({
    time: end - (168 - i) * hour,
    count: Math.max(0, (i - 166) / 2),
  }));
  const { ctx } = fixture((path) =>
    path.includes("/activity")
      ? {
          running: 1,
          peak: 1,
          points,
          byTemplate: [{ template: "workspace-job", points }],
        }
      : {
          items: [
            {
              ...machine,
              template: { name: "workspace-job" },
              metadata: { project_template: "pst-test" },
              ready_at: new Date(end - hour / 2).toISOString(),
              terminal_at: null,
            },
          ],
          next_cursor: null,
        },
  );
  const result = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "week" });
  expect(result.runningByTemplate).toEqual([{ template: "pst-test", count: 1 }]);
  expect(result.templateHistory?.[0]?.points.slice(-2)).toEqual(points.slice(-2));
  expect(result.usage.runtimeMs).toBe(hour / 2);
});

test("a custom interval clips totals, activity and project counts at both boundaries", async () => {
  const to = Math.floor(Date.now() / 60000) * 60000;
  const from = to - 3 * hour;
  const points = [
    { time: to - 24 * hour, count: 2 },
    { time: from + hour, count: 1 },
    { time: to, count: 7 },
  ];
  const { ctx, paths } = fixture(() => ({
    running: 7,
    peak: 7,
    points,
    byTemplate: [{ template: "preview", points }],
  }));
  const result = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: `${from}:${to - hour}` });
  expect(paths).toEqual(["/v1/workspaces/activity?range=day"]);
  expect(result).toMatchObject({ from, to: to - hour, running: 1, peak: 2, usage: { runtimeMs: 3 * hour } });
  expect(result.points).toEqual([{ time: from, count: 2 }, points[1], { time: to - hour, count: 1 }]);
  expect(result.templateHistory?.[0]?.points).toEqual(result.points);
});

test("short rolling periods use the most recent part of the controller history", async () => {
  const { ctx, paths } = fixture(() => ({
    running: 2,
    peak: 2,
    points: [
      { time: end - hour, count: 2 },
      { time: end, count: 2 },
    ],
  }));
  const summary = await monitoringCommands["deployed.monitoring-summary"].run(ctx, { range: "15m" });
  expect(paths).toEqual(["/v1/workspaces/activity?range=hour"]);
  expect(summary.usage.runtimeMs).toBe(hour / 2);
});
