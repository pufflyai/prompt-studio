import {
  type ControlsQueryResult,
  type ExtensionContextBase,
  l10n,
  type ViewToolbarAction,
} from "@pstdio/sdk/extensions";
import { currentSource } from "./bindings";
import { cancelConnectionEdit, editConnection } from "./connection-edit";
import { type Binding, readBinding } from "./inbound-store";
import { type Connection, readDestination } from "./store";
import { channelInput, removeSource, saveSource, sourceInput, sourceSnapshot } from "./target-options";

export const settingsActions = [
  { id: "edit-connection", label: editConnection.title, command: editConnection.ref },
  { id: "cancel-connection-edit", label: cancelConnectionEdit.title, command: cancelConnectionEdit.ref },
  {
    id: "add-source",
    label: l10n("sources.add", "Add source"),
    command: saveSource.ref,
    input: { channel: channelInput, ...sourceInput },
    submitLabel: "Add source",
  },
  {
    id: "edit-source",
    label: l10n("sources.edit", "Edit source"),
    command: saveSource.ref,
    input: sourceInput,
    submitLabel: "Save changes",
  },
  { id: "remove-source", label: removeSource.title, command: removeSource.ref },
] satisfies ViewToolbarAction[];

type ActionBinding = { id: string; groupId?: string; params: Record<string, unknown> };
type Translate = (label: ReturnType<typeof l10n>) => string;
const targetFor = (source: Binding, t: Translate) => {
  if (source.agentTarget)
    return {
      target: `supervisor/${source.agentTarget.agentId}`,
      label:
        source.agentTarget.agentId === "project-agent" ? "Supervisor" : `Supervisor · ${source.agentTarget.agentId}`,
    };
  if (source.sessionId)
    return {
      target: `session/${source.sessionId}`,
      label: `${t(l10n("settings.existing", "Existing session"))} · ${source.sessionId.slice(0, 8)}`,
    };
  return {
    target: "new",
    label: [t(l10n("sources.new", "New session")), source.harness?.harnessId.split(".").at(-1), source.harness?.model]
      .filter(Boolean)
      .join(" · "),
  };
};

const responseLabel = (source: Binding, t: Translate) =>
  source.mentionsOnly
    ? t(l10n("settings.mentions", "Mentions only"))
    : t(l10n("settings.threads", "Mentions and follow-ups"));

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
export const sourceSettings = async (ctx: ExtensionContextBase, connection: Connection | undefined, t: Translate) => {
  const actionBindings: ActionBinding[] = [];
  const groups: NonNullable<ControlsQueryResult["groups"]> = [];
  if (!connection?.inboundAppId) return { groups, actionBindings };
  if (connection.health === "verified")
    actionBindings.push({ id: "add-source", params: { snapshot: sourceSnapshot(connection) } });
  const defaults = (await readDestination(ctx.storage, "default")).value;
  for (const source of await sourceList(ctx, connection)) {
    const { channelId, senderIds } = source;
    const name =
      source.channelName ??
      (defaults?.teamId === connection.teamId && defaults.channelId === channelId ? defaults.channelName : undefined);
    const title = name ? `#${name}` : channelId;
    const { target, label } = targetFor(source, t);
    const allowed = source.allowEveryone
      ? t(l10n("sources.everyone", "Everyone in the channel"))
      : senderIds.join(", ");
    const field = (key: string, name: string, value: string) => ({
      id: `${channelId}-${key}`,
      type: "readOnly" as const,
      name,
      value,
    });
    groups.push({
      id: channelId,
      title,
      description: label,
      collapsible: true,
      defaultCollapsed: false,
      params: [
        field("allow", t(l10n("sources.users", "Allowed users")), allowed),
        field("respond", t(l10n("settings.respond", "Respond to")), responseLabel(source, t)),
      ],
    });
    const base = { snapshot: sourceSnapshot(connection, source), channel: channelId };
    if (!source.pendingRetirement)
      actionBindings.push({
        id: "edit-source",
        groupId: channelId,
        params: {
          ...base,
          editing: true,
          allow: senderIds.join(", "),
          respond: source.mentionsOnly ? "mentions" : "threads",
          target,
          ...(source.harness ? { harness: source.harness } : {}),
        },
      });
    actionBindings.push({ id: "remove-source", groupId: channelId, params: base });
  }
  return { groups, actionBindings };
};
