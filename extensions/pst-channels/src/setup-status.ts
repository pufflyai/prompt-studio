import { defineCommand, type ExtensionContextBase, l10n } from "@pstdio/sdk/extensions";
import { supportsTaskAuthority } from "./authorization";
import { readBinding } from "./inbound-store";
import { type Connection, readConnection, readDestination } from "./store";
import { supervisorAlertStatus } from "./supervisor-alerts";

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

// Only status reads may degrade. Approval and delivery still require a verified route.
export const alertStatus = (ctx: ExtensionContextBase, connection: Connection) =>
  supervisorAlertStatus(ctx, connection).catch(() => "unavailable" as const);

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
    const { record, value } = await readConnection(ctx.storage);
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
