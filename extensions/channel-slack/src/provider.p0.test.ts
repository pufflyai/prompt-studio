import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { deliverSlack, describeSlack, gateway } from "./provider";

const context = (runId: string, commandRef = "pstdio.channels.command.supervise") => {
  const ctx = makeCommandContext({
    // The 0.6 test harness uses the query function as the key for its resources, even for stateless commands.
    storage: new Proxy({} as Parameters<typeof makeCommandContext>[0]["storage"], {
      get(_, name) {
        if (name === "records") {
          return {
            query: () => {
              throw new Error("Unexpected Slack provider query");
            },
          };
        }
        throw new Error(`Unexpected Slack provider storage access: ${String(name)}`);
      },
    }),
    params: {},
    overrides: {
      projectId: "project",
      invocation: {
        authority: {
          projectId: "project",
          deviceId: "device",
          version: 1,
          subject: { kind: "automation", deviceId: "device", commandRef, runId },
        },
      },
    },
  });
  ctx.source = "automation";
  return ctx;
};

test.each(["queued", "enqueuing"])("stop retires the %s Slack child before it can register", async (phase) => {
  const ctx = context("old");
  const request = { account: "T123", generation: 1, workspaceId: "workspace" };
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const cancelled: string[] = [];
  ctx.automation.enqueue = async () => {
    entered.resolve();
    if (phase === "enqueuing") await resume.promise;
    return { id: "child", status: "queued" } as never;
  };
  ctx.automation.get = async () => ({ status: "queued" }) as never;
  ctx.automation.cancel = async (id) => {
    cancelled.push(id);
    return undefined as never;
  };
  const start = describeSlack.run(ctx, { request: { ...request, operation: "start" } });
  await entered.promise;
  if (phase === "queued") await start;
  await describeSlack.run(ctx, { request: { ...request, operation: "stop" } });
  resume.resolve();
  await start;
  expect(cancelled).toEqual(["child"]);
  const child = context("child", "pstdio.channel-slack.command.gateway");
  child.workspaces.getDefault = async () => ({ id: "workspace", rootPath: "/test" }) as never;
  let discoveries = 0;
  child.process.run = async () => {
    discoveries++;
    throw new Error("unexpected lookup");
  };
  const outcome = await gateway.run(child, {
    request: { teamId: "T123", generation: 1, workspaceId: "workspace", router: "old" },
  });
  expect(outcome).toEqual({ health: "offline" });
  expect(discoveries).toBe(0);
});

test("a stopped child finishing Slack discovery cannot displace the replacement", async () => {
  const old = context("old");
  const next = context("next");
  const request = { account: "T123", generation: 1, workspaceId: "workspace" };
  const cancellations: string[] = [];
  for (const ctx of [old, next]) {
    ctx.automation.enqueue = async ({ key }) => ({ id: `${key}-child`, status: "queued" }) as never;
    ctx.automation.get = async () => ({ status: "queued" }) as never;
    ctx.automation.cancel = async (id) => {
      cancellations.push(id);
      return undefined as never;
    };
  }
  await describeSlack.run(old, { request: { ...request, operation: "start" } });
  const child = context("old-child", "pstdio.channel-slack.command.gateway");
  child.workspaces.getDefault = async () => ({ id: "workspace", rootPath: "/test" }) as never;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  child.process.run = async () => {
    entered.resolve();
    await resume.promise;
    return { exitCode: 0, stdout: '{"teamId":"T123"}' } as never;
  };
  const work = gateway.run(child, {
    request: { teamId: "T123", generation: 1, workspaceId: "workspace", router: "old" },
  });
  await entered.promise;
  await describeSlack.run(old, { request: { ...request, operation: "stop" } });
  const replacement = await describeSlack.run(next, { request: { ...request, generation: 2, operation: "start" } });
  expect(replacement).toMatchObject({ workerId: "next-child", health: "starting" });
  resume.resolve();
  expect(await work).toEqual({ health: "offline" });
  expect(cancellations).toEqual(["old-child"]);
  await describeSlack.run(next, { request: { ...request, generation: 2, operation: "stop" } });
});

test.each([
  "missing_scope",
  "process_environment_not_granted",
  "process_environment_unavailable",
])("an inbound restart reports %s without falling back to sending only", async (code) => {
  const ctx = context("router");
  const request = { account: "T123", generation: 1, workspaceId: "workspace", appId: "A123" };
  ctx.automation.enqueue = async () => ({ id: "worker", status: "queued" }) as never;
  ctx.automation.get = async () => ({ status: "queued" }) as never;
  ctx.automation.cancel = async () => undefined as never;
  await describeSlack.run(ctx, { request: { ...request, operation: "start" } });
  const child = context("worker", "pstdio.channel-slack.command.gateway");
  child.workspaces.getDefault = async () => ({ id: "workspace", rootPath: "/test" }) as never;
  child.process.run = async ({ envFromHost }) => {
    if (code === "missing_scope") return { exitCode: 2, stdout: '{"error":"app"}' } as never;
    if (envFromHost?.length === 1) return { exitCode: 0, stdout: '{"teamId":"T123"}' } as never;
    throw Object.assign(new Error("Missing grant"), { code });
  };
  const result = await gateway.run(child, {
    request: { teamId: "T123", generation: 1, workspaceId: "workspace", inboundAppId: "A123", router: "router" },
  });
  await describeSlack.run(ctx, { request: { ...request, operation: "stop" } });
  expect(result).toEqual({ health: "credential_unavailable" });
});

test("a gateway lost after the router check defers a reply before any Slack request", async () => {
  const request = {
    address: { account: "T123", conversation: "C123", thread: "1710000000.000001" },
    generation: 1,
    operation: "post",
    id: "request",
    text: "reply",
  };
  expect(await deliverSlack.run(context("worker"), { request })).toEqual({ kind: "authorizationPending" });
});
