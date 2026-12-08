import {
  defineCommand,
  defineHook,
  defineSettingsPanel,
  defineView,
  type ExtensionContextBase,
  eventRef,
  l10n,
  params,
  projectEvents,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import {
  applyGatewayChannels,
  ensureChannelGateway,
  joinSlackChannel,
  readSlackChannel,
  removeSlackChannel,
  saveSlackChannel,
  sendSlackMessage,
} from "./channels";
import { connectInstance, parseTarget, projectTarget, usesLocalProfile } from "./instance";
import { startHermesProcess } from "./process";
import { ensureProfile, hermesProfile } from "./profile";
import { readSupervision, saveSupervision } from "./supervision";
import { querySupervisorSettings, statusText } from "./supervisor-settings";

export const channelsChanged = eventRef({ extensionId: "pstdio.harness-hermes", id: "channels.changed" });

const profileOf = (ctx: ExtensionContextBase) => hermesProfile(ctx.projectId);

const hermesConfigSet = async (ctx: ExtensionContextBase, key: string, value: string) => {
  const child = startHermesProcess(["-p", profileOf(ctx), "config", "set", key, value]);
  child.child.stdin.end();
  child.child.stdout.resume();
  const { code } = await child.exited;
  if (code !== 0) throw new Error(`Hermes could not save ${key} for the local project profile.`);
};

/**
 * Slack conversations run in the gateway, outside any Prompt Studio workspace. Point their terminal at
 * the project's default workspace and tell them where they are. Prompt Studio's own turns go through
 * the API server, which ignores this prompt and names the session's workspace itself.
 */
async function prepareProfileForMessaging(ctx: ExtensionContextBase) {
  const workspace = await ctx.workspaces.getDefault();
  const root = workspace?.rootPath;
  if (!root || workspace?.executionKind === "remote") {
    throw new Error("Open this project in a local workspace before connecting Slack.");
  }
  await hermesConfigSet(ctx, "terminal.cwd", root);
  await hermesConfigSet(
    ctx,
    "agent.system_prompt",
    [
      "People reach you from Slack, scheduled checks and Prompt Studio events about one Prompt Studio project.",
      `The project is checked out at ${root}; run commands there.`,
      "Use `pst` and the project's skills (the pstdio category) to answer and act. When the supervise-project skill is installed, follow it: it covers status questions, decisions and starting work.",
      "Reply like a teammate in chat: lead with the answer, one to three short sentences, ticket numbers with their topic, no ids, hashes or commands.",
    ]
      .filter(Boolean)
      .join(" "),
  );
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

async function connectSlack(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  if (!(await usesLocalProfile(ctx))) throw new Error("Configure Slack on the selected Hermes gateway.");
  const profile = profileOf(ctx);
  const saved = await saveSlackChannel(
    profile,
    { allowedUsers: text(values.allowedUsers), homeChannel: text(values.homeChannel) },
    { beforeSave: () => prepareProfileForMessaging(ctx) },
  );
  await applyGatewayChannels(profile);
  await ctx.events.emit(channelsChanged, {});
  // Last: a channel the bot cannot join is reported, but everything else is already in place.
  if (saved.channel) await joinSlackChannel(saved.botToken, saved.channel);
}

async function disconnectSlack(ctx: ExtensionContextBase) {
  const profile = profileOf(ctx);
  await removeSlackChannel(profile);
  await applyGatewayChannels(profile);
  await ctx.events.emit(channelsChanged, {});
}

/** Slack changes only when its fields were touched; a Supervision-only save leaves Slack alone. */
async function applySlack(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  if (values.connected === false) return disconnectSlack(ctx);
  const state = await readSlackChannel(profileOf(ctx));
  const touched =
    typeof values.allowedUsers === "string" &&
    (values.allowedUsers !== state.allowedUsers || text(values.homeChannel) !== state.homeChannel);
  if (touched || values.verifySlack === true) await connectSlack(ctx, values);
}

async function applySupervision(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  const current = await readSupervision(ctx);
  const next = {
    enabled: typeof values.supervise === "boolean" ? values.supervise : current.enabled,
    projectNotes: typeof values.projectNotes === "string" ? values.projectNotes : current.projectNotes,
    instructions: typeof values.instructions === "string" ? values.instructions : current.instructions,
    intervalMinutes: typeof values.intervalMinutes === "number" ? values.intervalMinutes : current.intervalMinutes,
  };
  if (
    next.enabled === current.enabled &&
    next.projectNotes === current.projectNotes &&
    next.instructions === current.instructions &&
    next.intervalMinutes === current.intervalMinutes
  )
    return;
  await saveSupervision(ctx, next);
  await ctx.events.emit(channelsChanged, {});
}

const channelsView = defineView({
  id: "channels",
  title: l10n("hermes.title", "Supervisor"),
  icon: "feather",
  body: {
    kind: "controls",
    query: querySupervisorSettings,
    onApply: async (ctx, { values }) => {
      const previous = await projectTarget(ctx);
      const target = parseTarget(values.target ?? previous);
      if (target !== previous) await connectInstance(ctx, target);
      if (await usesLocalProfile(ctx, target)) await applySlack(ctx, values);
      await applySupervision(ctx, values);
    },
    refreshEvents: [channelsChanged, eventRef({ extensionId: "pstdio.harness-hermes", id: "changed" })],
  },
});

const channelsPanel = defineSettingsPanel({
  id: "channels",
  view: channelsView.ref,
  slot: workbenchSlots.projectSettings,
});

export const channelCommands = {
  prepare: defineCommand({
    id: "channels.prepare",
    title: "Prepare the local Hermes profile",
    cli: { description: "Create the project's profile using the existing local Hermes installation." },
    mutating: true,
    async run(ctx) {
      if (!(await usesLocalProfile(ctx))) throw new Error("Configure Slack on the selected Hermes gateway.");
      const profile = profileOf(ctx);
      await ensureProfile(profile, (args) => {
        const child = startHermesProcess(args, { signal: ctx.signal });
        child.child.stdin.end();
        child.child.stdout.resume();
        return child;
      });
      await prepareProfileForMessaging(ctx);
      return { profile };
    },
  }),
  connect: defineCommand({
    id: "channels.connect",
    title: "Connect Slack to Supervisor",
    cli: { description: "Connect Slack using tokens already configured in the project's Hermes profile." },
    mutating: true,
    params: {
      allowedUsers: params.text({ required: true, label: "Allowed Slack member IDs" }),
      homeChannel: params.text({ label: "Channel for updates" }),
    },
    async run(ctx, values) {
      await connectSlack(ctx, values);
      return { configured: true };
    },
  }),
  read: defineCommand({
    id: "channels.read",
    title: "Read Hermes channels",
    cli: { description: "Show whether this project's Hermes agent is connected to Slack. Never prints tokens." },
    async run(ctx) {
      if (!(await usesLocalProfile(ctx)))
        return { slack: { configured: false, status: "Manage channels on the connected Hermes gateway." } };
      const state = await readSlackChannel(profileOf(ctx));
      return { slack: { ...state, status: statusText(state) } };
    },
  }),
  send: defineCommand({
    id: "channels.send",
    title: "Send a Slack message",
    cli: {
      description:
        "Post a short message to the project's Slack channel for updates, or to a person by member ID. Use it for decisions and failures people should see.",
      examples: ['pst pstdio.harness-hermes channels send --text "PS-12 needs your answer: ship today or Friday?"'],
    },
    mutating: true,
    params: {
      text: params.text({ required: true, label: "Message" }),
      to: params.text({ label: "Member or channel ID" }),
    },
    run: async (ctx, input) => {
      if (!(await usesLocalProfile(ctx))) throw new Error("Manage channels on the connected Hermes gateway.");
      return sendSlackMessage(profileOf(ctx), input.text, input.to);
    },
  }),
};

/**
 * A project with Slack or supervision brings Hermes's gateway back after a restart: Slack answers and
 * scheduled checks run without waiting for a Prompt Studio turn.
 */
const projectOpenedHook = defineHook({
  id: "channels-project-opened",
  event: projectEvents.opened,
  async run(ctx) {
    if (!(await usesLocalProfile(ctx))) return;
    await ensureChannelGateway(profileOf(ctx), { force: false }).catch((error: unknown) => {
      ctx.logger.warn("Could not start the Hermes gateway for Slack", { error: String(error) });
    });
  },
});

export const channelContributions = {
  views: [channelsView],
  settingsPanels: [channelsPanel],
  commands: Object.values(channelCommands),
  hooks: [projectOpenedHook],
};
