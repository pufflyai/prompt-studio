import type { ExtensionContextBase, ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { lookupSupervisor } from "./agent-target";
import { type Binding, readBinding } from "./inbound-store";
import { type Connection, readDestination } from "./store";

// Legacy inbound-only approvals did not enable routine alerts.
function matchingSource(source: Binding | undefined, connection: Connection, agentId?: string): source is Binding {
  return (
    !!(source?.enabled || source?.pendingRetirement?.enableAfterRetirement) &&
    !!source.agentTarget?.revision.startsWith("source:") &&
    (!agentId || source.agentTarget.agentId === agentId) &&
    source.teamId === connection.teamId &&
    source.appId === connection.inboundAppId &&
    source.workspaceId === connection.workspaceId
  );
}

// Never broadcast. If multiple sources match, only the saved default breaks the tie.
async function selectedSource(storage: ExtensionStorageApi, connection: Connection, agentId?: string) {
  if (!connection.inboundAppId) return;
  const { value: preferred } = await readDestination(storage, "default");
  let selected: { source: Binding; revision: string } | "ambiguous" | undefined;
  let cursor: string | undefined;
  do {
    const page = await storage.records.query({
      index: "slack-bindings",
      where: agentId ? { field: "agentId", op: "eq", value: agentId } : { field: "agentId", op: "exists" },
      fields: ["channelId"],
      limit: 50,
      cursor,
    });
    for (const { fields } of page.records) {
      if (typeof fields.channelId !== "string") continue;
      const { value: source, record } = await readBinding(storage, fields.channelId);
      if (!matchingSource(source, connection, agentId)) continue;
      const route = { source, revision: record.revision };
      if (preferred?.teamId === source.teamId && preferred.channelId === source.channelId) return route;
      selected = selected ? "ambiguous" : route;
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return selected;
}

export async function alertRoute(ctx: ExtensionContextBase, connection: Connection, agentId?: string) {
  const route = await selectedSource(ctx.storage, connection, agentId);
  if (!route || route === "ambiguous") return route;
  const { enabled, appId, teamId, channelId, agentTarget } = route.source;
  if (!enabled) return "pending" as const;
  if (!agentTarget) return;
  const target = await lookupSupervisor(ctx, { agentId: agentTarget.agentId, appId, teamId, channelId });
  if (target.revision !== agentTarget.revision) return "stale" as const;
  if (target.enabled === false) return "paused" as const;
  return route;
}
