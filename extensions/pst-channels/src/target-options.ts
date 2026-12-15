import { type CommandContext, commandRef, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { inboundCommands } from "./bindings";
import { newSlackConnection } from "./connection";
import { readBinding } from "./inbound-store";
import { canReceive } from "./session-target";
import { readConnection, readDestination } from "./store";

const supervisors = commandRef<Record<string, never>, { items: { id: string; enabled: boolean }[] }>({
  extensionId: "pstdio.agents",
  id: "list",
});
const providers = [
  ["pstdio.harness-copilot", "copilot", "GitHub Copilot"],
  ["pstdio.harness-pi", "pi", "Pi"],
  ["pstdio.harness-codex", "codex", "Codex"],
  ["pstdio.harness-claude-code", "claude-code", "Claude Code"],
  ["pstdio.harness-open-code", "opencode", "OpenCode"],
] as const;
type Selection = { agentId: string } | { harnessId: string } | { sessionId: string } | { off: true };

const choices = async (ctx: CommandContext) => {
  const { value: connection, record } = await readConnection(ctx.storage);
  const destination = await readDestination(ctx.storage, "default");
  const channel = destination.value;
  const binding = channel ? (await readBinding(ctx.storage, channel.channelId)).value : undefined;
  const available = await ctx.extensions?.list();
  const installed = new Set(
    available?.extensions.filter((e) => e.enabled && e.status === "loaded").map((e) => e.extensionId),
  );
  const options: { id: string; label: string; selection: Selection }[] = [];
  const add = (label: string, selection: Selection) => {
    // The owner confirms one specific installation, channel, and target.
    const id = Bun.CryptoHasher.hash(
      "sha256",
      JSON.stringify([
        connection?.teamId,
        connection?.inboundAppId,
        connection?.workspaceId,
        connection?.deviceId,
        connection?.generation,
        destination.record.revision,
        binding?.generation,
        selection,
      ]),
      "hex",
    );
    options.push({ id, label, selection });
  };
  if (installed.has("pstdio.agents")) {
    const profiles = await ctx.commands.execute(supervisors, { params: {} }).catch(() => null);
    if (profiles?.ok)
      for (const profile of profiles.value.items.filter((p) => p.enabled))
        add(profile.id === "project-agent" ? "Supervisor" : `Supervisor · ${profile.id}`, { agentId: profile.id });
  }
  for (const [extension, id, name] of providers) {
    if (installed.has(extension)) add(`New session · ${name}`, { harnessId: `${extension}.harness.${id}` });
  }
  const local = connection ?? (await newSlackConnection(ctx, "").catch(() => undefined));
  if (local) {
    const sessions = await ctx.sessions
      .query({ workspaceId: local.workspaceId, limit: 100, orderBy: "lastActivity" })
      .catch(() => null);
    for (const session of sessions?.items.filter((s) => canReceive(s, local)) ?? [])
      add(`Existing session · ${session.title || "Untitled"} (${session.id.slice(0, 8)})`, { sessionId: session.id });
  }
  add("Off", { off: true });
  return { options, connection, channel, binding, revision: record.revision };
};

export const targetOptions = defineCommand({
  id: "target-options",
  title: l10n("settings.targets", "Message targets"),
  params: {},
  async run(ctx) {
    return (await choices(ctx)).options.map(({ id, label }) => ({ id, label }));
  },
});

const memberIds = (input: string) =>
  input
    .trim()
    .split(/[\s,]+/)
    .map((value) => {
      const link = /^https:\/\/[a-z0-9-]+\.slack\.com\/team\/([UW][A-Z0-9]+)\/?(?:\?.*)?$/.exec(value);
      return link?.[1] ?? value;
    })
    .join(",");

export const chooseTarget = defineCommand({
  id: "choose-target",
  title: l10n("settings.chooseTarget", "Choose target"),
  requiresOwnerConfirmation: true,
  params: {
    target: params.select({
      label: l10n("settings.target", "Target"),
      required: true,
      description: l10n(
        "settings.targetHint",
        "New sessions start per thread. An existing session shares its context across threads. Replies are visible to everyone in the channel.",
      ),
      options: { command: targetOptions.ref, valueField: "id", labelField: "label" },
    }),
    respond: params.select({
      label: l10n("settings.respond", "Respond to"),
      description: l10n("settings.respondHint", "Defaults to mentions only. Leave blank to keep your current setting."),
      options: [
        { value: "mentions", label: "Mentions only", localizedLabel: l10n("settings.mentions", "Mentions only") },
        {
          value: "threads",
          label: "Mentions and follow-ups",
          localizedLabel: l10n("settings.threads", "Mentions and follow-ups"),
        },
      ],
    }),
    allow: params.text({
      label: l10n("settings.allow", "Allow"),
      description: l10n(
        "settings.allowHint",
        "For only you, paste your Slack profile link or member ID. Separate people with commas. Leave blank to keep current access.",
      ),
    }),
  },
  async run(ctx, { target, respond, allow }) {
    const { options, connection, channel, binding, revision } = await choices(ctx);
    const selection = options.find((o) => o.id === target)?.selection;
    if (!selection) throw new Error("Slack or the selected target changed. Choose a target again.");
    if (!connection || !channel || connection.teamId !== channel.teamId)
      throw new Error("Connect Slack and save a channel first.");
    const common = { channelId: channel.channelId, generation: binding?.generation, connectionRevision: revision };
    if ("off" in selection) {
      if (binding) await inboundCommands.disableBinding.run(ctx, common);
      return;
    }
    if (!connection.inboundAppId) throw new Error("Reconnect Slack with an app token to receive messages.");
    const current =
      binding?.enabled &&
      binding.teamId === connection.teamId &&
      binding.appId === connection.inboundAppId &&
      binding.workspaceId === connection.workspaceId
        ? binding
        : undefined;
    const senderIds = allow?.trim() ? memberIds(allow) : current?.senderIds.join(",");
    if (!senderIds) throw new Error("Paste your Slack profile link or member ID to allow messages.");
    await inboundCommands.configureBinding.run(ctx, {
      ...common,
      ...selection,
      senderIds,
      mentionsOnly: respond ? respond === "mentions" : !current || Boolean(current.mentionsOnly),
      replyMode: current?.replyMode,
    });
  },
});
