import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  commandRef,
  defineSettingsPanel,
  defineView,
  eventRef,
  l10n,
  params,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";

const extensionId = "pstdio.channels";
const query = commandRef<{ input: unknown }, ControlsQueryResult>({ extensionId, id: "settings-query" });
const apply = commandRef<{ input: unknown }, void>({ extensionId, id: "settings-apply" });
const saveSource = commandRef({ extensionId, id: "save-source" });
const removeSource = commandRef({ extensionId, id: "remove-source" });
const targetOptions = commandRef({ extensionId, id: "target-options" });
export const sourceInput = {
  allow: params.text({
    label: l10n("sources.allow", "Allowed users"),
    description: l10n(
      "sources.allowHelp",
      "Paste Slack profile links or member IDs. Leave blank to allow everyone in this channel.",
    ),
  }),
  respond: params.select({
    label: l10n("settings.respond", "Respond to"),
    required: true,
    defaultValue: "threads",
    options: [
      { value: "mentions", label: "Mentions only", localizedLabel: l10n("settings.mentions", "Mentions only") },
      {
        value: "threads",
        label: "Mentions and follow-ups",
        localizedLabel: l10n("settings.threads", "Mentions and follow-ups"),
      },
    ],
  }),
  target: params.select({
    label: l10n("settings.target", "Target"),
    metadata: { confirmOnSubmit: true },
    required: true,
    options: { command: targetOptions, valueField: "id", labelField: "label" },
    description: l10n(
      "sources.targetHelp",
      "An existing session shares context across threads. Supervisor uses project instructions and memory and can send routine alerts here. Everyone in the channel can see replies.",
    ),
  }),
  harness: params.harness({
    label: l10n("sources.model", "Provider and model"),
    metadata: { visibleWhen: { key: "target", equals: "new" } },
  }),
};
export const channelInput = params.text({
  required: true,
  label: l10n("sources.channel", "Slack channel"),
  description: l10n("sources.link", "Paste the channel link or ID. Invite the Slack app to this channel."),
});

export const settingsActions = [
  {
    id: "edit-connection",
    icon: "Pencil",
    label: l10n("settings.editConnection", "Edit connection"),
    command: commandRef({ extensionId, id: "edit-connection" }),
  },
  {
    id: "cancel-connection-edit",
    label: l10n("settings.cancelEdit", "Cancel editing"),
    command: commandRef({ extensionId, id: "cancel-connection-edit" }),
  },
  {
    id: "add-source",
    icon: "Plus",
    label: l10n("sources.add", "Add source"),
    command: saveSource,
    input: { channel: channelInput, ...sourceInput },
    submitLabel: "Add source",
  },
  {
    id: "edit-source",
    label: l10n("sources.edit", "Edit source"),
    command: saveSource,
    input: {
      ...sourceInput,
      postTargets: params.multiSelect({
        label: l10n("sources.postTargets", "Post targets"),
        options: { command: commandRef({ extensionId, id: "post-options" }), valueField: "id", labelField: "label" },
      }),
    },
    submitLabel: "Save changes",
  },
  { id: "remove-source", icon: "Trash2", label: l10n("sources.remove", "Remove source"), command: removeSource },
] as const;

export const channelSettings = defineView({
  id: "settings",
  title: "Slack",
  icon: "Slack",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        refreshEvents={[
          eventRef({ extensionId, id: "changed" }),
          eventRef({ extensionId: "pstdio.agents", id: "changed" }),
        ]}
        actions={settingsActions}
        query={async (ctx, input?: ControlsQueryParams) => {
          const result = await ctx.commands.execute(query, { params: { input: input ?? {} } });
          if (!result.ok) throw new Error("Install and enable Channels to connect Slack.");
          return result.value;
        }}
        onApply={async (ctx, input: ControlsApplyInput) => {
          const result = await ctx.commands.execute(apply, { params: { input } });
          if (!result.ok) throw new Error(result.reason);
        }}
      />
    ),
  },
});
export const settingsPanel = defineSettingsPanel({
  id: "slack",
  view: channelSettings.ref,
  slot: workbenchSlots.projectSettings,
  section: { kind: "settings-section", extensionId, id: "channels" },
});
