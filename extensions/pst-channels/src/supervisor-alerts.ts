import {
  type CommandContext,
  commandRef,
  type ExtensionContextBase,
  type ExtensionStorageApi,
} from "@pstdio/sdk/extensions";
import { lookupSupervisor } from "./agent-target";
import type { Delivery } from "./delivery";
import { type Binding, readBinding } from "./inbound-store";
import { type Connection, connectionDeliveryGeneration, readConnection, readDestination } from "./store";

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

// Drain receipts queued before the routine JSON contract was removed.
const showRoutine = commandRef<
  { routineId: string },
  { id: string; agentId: string; revision: string; deviceId: string; enabled: boolean; agentEnabled: boolean }
>({ extensionId: "pstdio.agents", id: "routines.show" });

async function currentRoute(ctx: CommandContext, routineId: string, revision: string) {
  const { value: connection } = await readConnection(ctx.storage);
  if (!connection?.desired || !connection.runId || !connection.inboundAppId) return;
  const result = await ctx.commands.execute(showRoutine, { params: { routineId } }).catch(() => null);
  if (!result?.ok) return "pending" as const;
  const routine = result.value;
  if (
    !routine?.enabled ||
    !routine.agentEnabled ||
    routine.id !== routineId ||
    !routine.agentId ||
    routine.revision !== revision ||
    routine.deviceId !== connection.deviceId
  )
    return;
  const route = await alertRoute(ctx, connection, routine.agentId).catch(() => "pending" as const);
  if (route === "pending") return route;
  if (!route || typeof route === "string") return;
  return { ...route, deviceId: connection.deviceId, generation: connectionDeliveryGeneration(connection) };
}

export async function legacyAlertAllowed(ctx: CommandContext, delivery: Delivery) {
  if (!delivery.grantRevision || delivery.grantSubject?.kind !== "automation") return false;
  const current = await currentRoute(ctx, delivery.grantId, delivery.grantRevision);
  if (current === "pending") return current;
  return (
    !!current &&
    current.deviceId === delivery.grantSubject.deviceId &&
    current.revision === delivery.sourceRevision &&
    current.source.teamId === delivery.target.teamId &&
    current.source.channelId === delivery.target.channelId &&
    current.generation === delivery.target.generation
  );
}
