import { defineCommand, type ExtensionContextBase, l10n } from "@pstdio/sdk/extensions";
import { supportsTaskAuthority } from "./authorization";
import { readBinding } from "./inbound-store";
import { type Connection, readConnection, readDestination } from "./store";
import { alertRoute } from "./supervisor-alerts";

// A worker can exit before it has a chance to replace its last verified status.
export const isSlackConnected = async (ctx: ExtensionContextBase, connection: Connection) => {
  if (!connection.desired || connection.health !== "verified" || !connection.runId) return false;
  const run = await ctx.automation.get(connection.runId);
  return run?.status === "running";
};

export const readConnectionStatus = async (ctx: ExtensionContextBase) => {
  const saved = await readConnection(ctx.storage);
  const { value } = saved;
  if (!value?.inboundAppId || value.health !== "verified") return saved;
  if (await isSlackConnected(ctx, value).catch(() => false)) return saved;
  return { record: saved.record, value: { ...value, health: "offline" as const } };
};

async function defaultReplyStatus(ctx: ExtensionContextBase, connection: Connection) {
  if (!connection.inboundAppId) return "send_only";
  const { value: destination } = await readDestination(ctx.storage, "default");
  if (destination?.teamId !== connection.teamId) return "no_default";
  const { value: binding } = await readBinding(ctx.storage, destination.channelId);
  if (
    !binding?.enabled ||
    binding.teamId !== connection.teamId ||
    binding.appId !== connection.inboundAppId ||
    binding.channelId !== destination.channelId ||
    binding.workspaceId !== connection.workspaceId
  )
    return "needs_binding";
  return "bound";
}

export const alertStatus = (ctx: ExtensionContextBase, connection: Connection) =>
  alertRoute(ctx, connection)
    .then((route) => {
      if (!route) return "off" as const;
      return typeof route === "string" ? route : ("active" as const);
    })
    .catch(() => "unavailable" as const);

async function setupStatus(ctx: ExtensionContextBase, connection: Connection) {
  const [defaultReplies, supervisorAlerts] = await Promise.all([
    defaultReplyStatus(ctx, connection).catch(() => "unavailable" as const),
    alertStatus(ctx, connection),
  ]);
  return { defaultReplies, supervisorAlerts };
}

export const status = defineCommand({
  id: "status",
  title: l10n("connections.status", "Show Slack connection status"),
  cli: true,
  async run(ctx) {
    const { record, value } = await readConnectionStatus(ctx);
    return value
      ? {
          ...value,
          ...(await setupStatus(ctx, value)),
          revision: record.revision,
          productionSendsAvailable: supportsTaskAuthority(ctx),
        }
      : null;
  },
});
