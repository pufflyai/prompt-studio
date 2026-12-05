import {
  type ControlParam,
  type ControlsQueryResult,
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
  SLACK_APP_MANIFEST,
  type SlackChannelState,
  saveSlackChannel,
  sendSlackMessage,
} from "./channels";
import { projectTarget } from "./instance";
import { startHermesProcess } from "./process";
import { hermesProfile } from "./profile";
import { readSupervision, saveSupervision } from "./supervision";

export const channelsChanged = eventRef({ extensionId: "pstdio.harness-hermes", id: "channels.changed" });

const profileOf = (ctx: ExtensionContextBase) => hermesProfile(ctx.projectId);

const hermesConfigSet = async (ctx: ExtensionContextBase, key: string, value: string) => {
  const child = startHermesProcess(["-p", profileOf(ctx), "config", "set", key, value]);
  child.child.stdin.end();
  child.child.stdout.resume();
  const { code } = await child.exited;
  if (code !== 0) ctx.logger.warn("Hermes did not save a setting", { key, diagnostics: child.diagnostics() });
};

/**
 * Slack conversations run in the gateway, outside any Prompt Studio workspace. Point their terminal at
 * the project's default workspace and tell them where they are. Prompt Studio's own turns go through
 * the API server, which ignores this prompt and names the session's workspace itself.
 */
async function prepareProfileForMessaging(ctx: ExtensionContextBase) {
  const workspace = await ctx.workspaces.getDefault().catch(() => null);
  const root = workspace?.rootPath;
  if (root) await hermesConfigSet(ctx, "terminal.cwd", root);
  await hermesConfigSet(
    ctx,
    "agent.system_prompt",
    [
      "People reach you from Slack, scheduled checks and Prompt Studio events about one Prompt Studio project.",
      root ? `The project is checked out at ${root}; run commands there.` : "",
      "Use `pst` and the project's skills (the pstdio category) to answer and act. When the supervise-project skill is installed, follow it: it covers status questions, decisions and starting work.",
      "Reply like a teammate in chat: lead with the answer, one to three short sentences, ticket numbers with their topic, no ids, hashes or commands.",
    ]
      .filter(Boolean)
      .join(" "),
  );
}

const statusText = (state: SlackChannelState) => {
  if (!state.configured) return "Not connected";
  const who = state.identity ? `${state.identity.team} as @${state.identity.bot}` : "Slack";
  switch (state.gateway?.state) {
    case "connected":
      return `Connected to ${who}`;
    case "connecting":
    case "reconnecting":
    case "retrying":
      return `Connecting to ${who}…`;
    case "fatal":
    case "error":
      return `Hermes could not connect to ${who}${state.gateway.error ? `: ${state.gateway.error}` : "."}`;
    default:
      return `Saved for ${who}. Hermes connects when its gateway starts.`;
  }
};

async function queryChannels(ctx: ExtensionContextBase): Promise<ControlsQueryResult> {
  const supervision = await readSupervision(ctx);
  const supervisionParams: ControlParam[] = [
    {
      id: "supervise",
      name: "Supervise this project",
      description:
        "Hermes checks the project regularly and reacts to ticket and session changes as they happen, using its project context and standing instructions.",
      type: "boolean",
      defaultValue: supervision.enabled,
    },
    {
      id: "instructions",
      name: "Standing instructions",
      description: "What Hermes should do and what it must ask you about.",
      type: "text",
      singleLine: false,
      defaultValue: supervision.instructions,
    },
    {
      id: "projectNotes",
      name: "Project memory",
      description: "Facts to retain across conversations and Hermes instances.",
      type: "text",
      singleLine: false,
      defaultValue: supervision.projectNotes,
    },
    {
      id: "intervalMinutes",
      name: "Check every (minutes)",
      type: "number",
      min: 5,
      step: 5,
      defaultValue: supervision.intervalMinutes,
    },
  ];
  if ((await projectTarget(ctx)) !== "local")
    return {
      groups: [{ id: "supervision", title: "Supervision", params: supervisionParams }],
      values: {
        supervise: supervision.enabled,
        instructions: supervision.instructions,
        projectNotes: supervision.projectNotes,
        intervalMinutes: supervision.intervalMinutes,
      },
    };
  const state = await readSlackChannel(profileOf(ctx));
  const params: ControlParam[] = [
    { id: "status", name: "Status", type: "readOnly", value: statusText(state) },
    {
      id: "allowedUsers",
      name: "Who can talk to it",
      description:
        "Slack member IDs, separated by commas. Find yours in Slack: your profile → ⋯ → Copy member ID. Hermes ignores everyone else.",
      type: "text",
      singleLine: true,

      defaultValue: state.allowedUsers,
    },
    {
      id: "homeChannel",
      name: "Channel for updates",
      description:
        "Optional channel ID (C…) for decisions and updates. Without one, the first person above gets a direct message.",
      type: "text",
      singleLine: true,

      defaultValue: state.homeChannel,
    },
  ];
  // Settings controls save together, so disconnecting is a switch that takes effect on Save.
  if (state.configured)
    params.push({
      id: "connected",
      name: "Keep Slack connected",
      description: "Turn off and save to disconnect. Hermes forgets the tokens.",
      type: "boolean",
      defaultValue: true,
    });
  return {
    groups: [
      {
        id: "supervision",
        title: "Supervision",
        description: supervision.enabled
          ? `On. Prompt Studio events ${supervision.eventsConnected ? "reach" : "do not reach"} Hermes.`
          : "Off. Hermes only answers when someone talks to it.",
        params: supervisionParams,
      },
      {
        id: "slack",
        title: "Slack",
        description:
          "Talk to this project's Hermes agent from Slack. Hermes connects to Slack itself and keeps the tokens in this project's Hermes profile, not in Prompt Studio.",
        params,
      },
      ...(state.configured
        ? []
        : [
            {
              id: "manifest",
              title: "Create the Slack app",
              description: `Create and install a Slack app from this manifest. Configure its bot and app-level tokens with Hermes in the ${profileOf(ctx)} profile on this device. Then set the allowed Slack users here.`,
              collapsible: true,
              params: [
                {
                  id: "manifest",
                  name: "App manifest",
                  type: "text",
                  readOnly: true,
                  singleLine: false,
                  defaultValue: SLACK_APP_MANIFEST,
                } satisfies ControlParam,
              ],
            },
          ]),
    ],
    values: {
      supervise: supervision.enabled,
      instructions: supervision.instructions,
      projectNotes: supervision.projectNotes,
      intervalMinutes: supervision.intervalMinutes,
      allowedUsers: state.allowedUsers,
      homeChannel: state.homeChannel,
      manifest: SLACK_APP_MANIFEST,
      ...(state.configured ? { connected: true } : {}),
    },
  };
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

async function connectSlack(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  const profile = profileOf(ctx);
  const saved = await saveSlackChannel(profile, {
    allowedUsers: text(values.allowedUsers),
    homeChannel: text(values.homeChannel),
  });
  await prepareProfileForMessaging(ctx);
  await applyGatewayChannels(profile);
  await ctx.events.emit(channelsChanged, {});
  // Last: a channel the bot cannot join is reported, but everything else is already in place.
  if (saved.channel) await joinSlackChannel(saved.botToken, saved.channel);
}

async function disconnectSlack(ctx: ExtensionContextBase) {
  const profile = profileOf(ctx);
  await removeSlackChannel(profile);
  await applyGatewayChannels(profile).catch((error: unknown) => {
    ctx.logger.warn("Hermes did not restart after Slack was removed", { error: String(error) });
  });
  await ctx.events.emit(channelsChanged, {});
}

/** Slack changes only when its fields were touched; a Supervision-only save leaves Slack alone. */
async function applySlack(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  const state = await readSlackChannel(profileOf(ctx));
  if (state.configured && values.connected === false) return disconnectSlack(ctx);
  const touched = text(values.allowedUsers) !== state.allowedUsers || text(values.homeChannel) !== state.homeChannel;
  if (touched) await connectSlack(ctx, values);
}

async function applySupervision(ctx: ExtensionContextBase, values: Record<string, unknown>) {
  const current = await readSupervision(ctx);
  const next = {
    enabled: values.supervise === true,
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
  title: l10n("views.channels", "Hermes"),
  icon: "feather",
  body: {
    kind: "controls",
    query: (ctx) => queryChannels(ctx),
    onApply: async (ctx, input) => {
      await applySupervision(ctx, input.values);
      if ((await projectTarget(ctx)) === "local") await applySlack(ctx, input.values);
    },
    refreshEvents: [channelsChanged],
  },
});

const channelsPanel = defineSettingsPanel({
  id: "channels",
  view: channelsView.ref,
  slot: workbenchSlots.projectSettings,
});

export const channelCommands = {
  read: defineCommand({
    id: "channels.read",
    title: "Read Hermes channels",
    cli: { description: "Show whether this project's Hermes agent is connected to Slack. Never prints tokens." },
    async run(ctx) {
      if ((await projectTarget(ctx)) !== "local")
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
      if ((await projectTarget(ctx)) !== "local") throw new Error("Manage channels on the connected Hermes gateway.");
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
    if ((await projectTarget(ctx)) !== "local") return;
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
