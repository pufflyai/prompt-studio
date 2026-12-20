import { type ControlsQueryResult, type ExtensionContextBase, l10n } from "@pstdio/sdk/extensions";
import { currentSource } from "./bindings";
import { type Binding, readBinding } from "./inbound-store";
import { type Connection, readDestination } from "./store";
import { sourceSnapshot } from "./target-options";

type ActionBinding = { id: string; groupId?: string; params: Record<string, unknown> };
type Translate = (label: ReturnType<typeof l10n>) => string;
const sourceList = async (ctx: ExtensionContextBase, connection: Connection) => {
  const sources: Binding[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: "slack-bindings",
      where: {
        any: [
          { field: "enabled", op: "eq", value: true },
          { field: "pendingActivation", op: "eq", value: true },
        ],
      },
      fields: ["channelId"],
      limit: 50,
      cursor,
    });
    const records = await Promise.all(
      page.records.map((row) => readBinding(ctx.storage, String(row.fields.channelId))),
    );
    for (const { value } of records) {
      const source = currentSource(connection, value);
      if (source) sources.push(source);
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return sources;
};
const targetFor = (source: Binding) => {
  if (source.agentTarget) return `supervisor/${source.agentTarget.agentId}`;
  if (source.sessionId) return `session/${source.sessionId}`;
  return "new";
};

export const sourceSettings = async (ctx: ExtensionContextBase, connection: Connection | undefined, t: Translate) => {
  const actionBindings: ActionBinding[] = [];
  const groups: NonNullable<ControlsQueryResult["groups"]> = [];
  if (!connection?.inboundAppId) return { groups, actionBindings };
  groups.push({ id: "sources", title: t(l10n("sources.title", "Sources")), params: [] });
  if (connection.health === "verified")
    actionBindings.push({ id: "add-source", groupId: "sources", params: { snapshot: sourceSnapshot(connection) } });
  const defaults = (await readDestination(ctx.storage, "default")).value;
  for (const source of await sourceList(ctx, connection)) {
    const { channelId, senderIds } = source;
    const name =
      source.channelName ??
      (defaults?.teamId === connection.teamId && defaults.channelId === channelId ? defaults.channelName : undefined);
    groups.push({
      id: channelId,
      title: `${t(l10n("sources.row", "Channel"))} ${name ? `#${name}` : channelId}`,
      collapsible: !source.pendingRetirement,
      defaultCollapsed: true,
      params: [],
    });
    const base = { snapshot: sourceSnapshot(connection, source), channel: channelId };
    if (!source.pendingRetirement)
      actionBindings.push({
        id: "edit-source",
        groupId: channelId,
        params: {
          ...base,
          editing: true,
          postTargets: source.postTargets ?? [],
          allow: senderIds.join(", "),
          respond: source.mentionsOnly ? "mentions" : "threads",
          target: targetFor(source),
          ...(source.harness ? { harness: source.harness } : {}),
        },
      });
    actionBindings.push({ id: "remove-source", groupId: channelId, params: base });
  }
  return { groups, actionBindings };
};
