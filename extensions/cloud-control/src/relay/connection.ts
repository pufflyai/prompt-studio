import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { acquireQuery } from "./limits";

export const localOnly = async (ctx: CommandContext) => {
  const workspace = ctx.workspaceId ? await ctx.workspaces.get(ctx.workspaceId) : await ctx.workspaces.getDefault();
  const source = ctx.invocation.source ?? ctx.source;
  const mode = ctx.invocation.attachment?.mode;
  if (
    workspace?.executionKind !== "local" ||
    ["automation", "schedule", "event"].includes(source ?? "") ||
    (mode !== undefined && mode !== "project")
  )
    throw new Error("Relay monitoring requires a local workspace in LOCAL mode");
};
const deploymentSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  managerOrigin: z.url(),
});
export class MonitoringAccessError extends Error {}
export class MonitoringNotConfiguredError extends MonitoringAccessError {}
export class MonitoringUnavailableError extends Error {}

export const openMonitoring = async (ctx: CommandContext) => {
  await localOnly(ctx);
  const session = await ctx.account.workspaceSession?.();
  if (!session) throw new MonitoringAccessError("Sign in to the selected Cloud deployment to view monitoring.");
  const assertCurrent = async () => {
    ctx.signal.throwIfAborted();
    const current = await ctx.account.workspaceSession();
    if (
      current?.generation !== session.generation ||
      current.managerOrigin !== session.managerOrigin ||
      current.accountId !== session.accountId ||
      current.deviceId !== session.deviceId
    )
      throw new MonitoringAccessError("The Cloud sign-in changed. Refresh monitoring and try again.");
  };
  const read = async (path: string) => {
    const release = await acquireQuery(ctx.signal);
    try {
      const { status, body } = await ctx.account.workspaceRequest({
        expected: session,
        method: "GET",
        path: `/v1/workspaces/monitoring${path}`,
      });
      await assertCurrent();
      if (status === 401)
        throw new MonitoringAccessError("Sign in to the selected Cloud deployment to view monitoring.");
      if (status === 403) throw new MonitoringAccessError("Cloud monitoring is restricted to deployment operators.");
      if (status === 404 && path === "/health")
        throw new MonitoringNotConfiguredError("Monitoring is unavailable on the selected Cloud deployment.");
      if (status >= 500) throw new MonitoringUnavailableError("Monitoring query unavailable");
      if (status !== 200 || body === undefined) throw new Error("Monitoring query unavailable");
      return body;
    } finally {
      release();
    }
  };
  const body = z
    .object({
      status: z.literal("ok"),
      environment: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),
      deployment: deploymentSchema,
      schemaVersion: z.literal(1),
      backends: z.object({ metrics: z.boolean(), logs: z.boolean(), alerts: z.boolean() }).optional(),
    })
    .parse(await read("/health"));
  if (body.deployment.managerOrigin !== session.managerOrigin)
    throw new MonitoringAccessError("Monitoring belongs to a different Cloud deployment.");
  return {
    status: "connected" as const,
    queriedAt: Date.now() / 1000,
    backends: body.backends,
    deployment: body.deployment,
    environment: body.environment,
    assertCurrent,
    async query(path: "/metrics" | "/failures", search: URLSearchParams) {
      search.set("deployment", body.deployment.id);
      search.set("environment", body.environment);
      return read(`${path}?${search}`);
    },
  };
};

export const checkConnection = async (ctx: CommandContext) => {
  const { status, queriedAt, backends, deployment, environment } = await openMonitoring(ctx);
  return { status, queriedAt, backends, deployment, environment };
};
