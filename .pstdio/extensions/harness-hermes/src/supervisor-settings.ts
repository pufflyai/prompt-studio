import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ControlGroup, ControlParam, ControlsQueryResult, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { profileHome, readSlackChannel, SLACK_APP_MANIFEST, type SlackChannelState } from "./channels";
import { type HermesTarget, projectTarget, targets, usesLocalProfile } from "./instance";
import { hermesProfile } from "./profile";
import { readSupervision } from "./supervision";

async function readProfileModel(profile: string) {
  try {
    const config = Bun.YAML.parse(await readFile(join(profileHome(profile), "config.yaml"), "utf8")) as {
      model?: string | { default?: string; provider?: string };
    } | null;
    const model = config?.model;
    return typeof model === "string" ? model : [model?.provider, model?.default].filter(Boolean).join(" · ");
  } catch {
    return "";
  }
}

async function hermesSettings(target: HermesTarget, profile?: string): Promise<ControlGroup> {
  let setup =
    "Configure the gateway URL and API key in Project Settings → Connections. Choose its provider, model and messaging channels on that gateway.";
  if (target === "cloud")
    setup =
      "Configure the PocketCoder controller in Project Settings → Connections. The Cloud template defines the model endpoint.";
  if (profile)
    setup = `Use an existing Hermes installation on the API host. Enable its API server with API_SERVER_ENABLED=true in the host Hermes .env file. Use hermes -p ${profile} model to choose the project provider and model after creating the profile.`;
  const model = profile ? await readProfileModel(profile) : undefined;
  return {
    id: "hermes",
    title: "Hermes",
    params: [
      {
        id: "target",
        name: "Hermes instance",
        type: "selection",
        defaultValue: target,
        options: targets.map(({ value, label }) => ({ id: value, name: label })),
        description: "Sets the gateway for Activity, supervision and new Hermes sessions.",
      },
      ...(profile
        ? [
            { id: "profile", name: "Local profile", type: "readOnly", value: profile } as const,
            { id: "model", name: "Provider and model", type: "readOnly", value: model || "Choose in Hermes" } as const,
          ]
        : []),
      {
        id: "hermesSetup",
        name: "How to connect",
        type: "text",
        readOnly: true,
        singleLine: false,
        defaultValue: setup,
      },
    ],
  };
}

export const statusText = (state: SlackChannelState) => {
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

export async function querySupervisorSettings(ctx: ExtensionContextBase): Promise<ControlsQueryResult> {
  const [supervision, target] = await Promise.all([readSupervision(ctx), projectTarget(ctx)]);
  const localProfile = await usesLocalProfile(ctx, target);
  const profile = hermesProfile(ctx.projectId);
  const hermes = await hermesSettings(target, localProfile ? profile : undefined);
  const values = {
    target,
    supervise: supervision.enabled,
    instructions: supervision.instructions,
    projectNotes: supervision.projectNotes,
    intervalMinutes: supervision.intervalMinutes,
  };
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
      description: "What Supervisor should do during project checks and Activity conversations.",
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
  const groups: ControlGroup[] = [hermes, { id: "supervision", title: "Supervision", params: supervisionParams }];
  if (!localProfile) return { groups, values };
  const state = await readSlackChannel(profile);
  const params: ControlParam[] = [
    { id: "status", name: "Status", type: "readOnly", value: statusText(state) },
    {
      id: "allowedUsers",
      name: "Allowed Slack members",
      description: "Slack member IDs, separated by commas. Find yours in Slack: your profile → ⋯ → Copy member ID.",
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
  params.push({
    id: "verifySlack",
    name: "Connect Slack on save",
    description: "Validate the tokens already saved in Hermes and start the Slack gateway.",
    type: "boolean",
    defaultValue: false,
  });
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
      ...groups,
      {
        id: "slack",
        title: "Slack",
        description:
          "Talk to this project’s Supervisor from Slack. Replies appear in Activity. The local Hermes profile stores the tokens.",
        params,
      },
      ...(state.configured
        ? []
        : [
            {
              id: "manifest",
              title: "Create the Slack app",
              collapsible: true,
              defaultCollapsed: true,
              params: [
                {
                  id: "slackSetup",
                  name: "Setup steps",
                  type: "text",
                  readOnly: true,
                  singleLine: false,
                  defaultValue: [
                    "1. Create a Slack app from the manifest at https://api.slack.com/apps and install it. Generate an app-level token with connections:write.",
                    `2. Run pst pstdio.harness-hermes channels prepare, then hermes -p ${profile} gateway setup. Enter the bot token (xoxb-) and app token (xapp-) in Hermes.`,
                    "3. Enter at least one member ID, turn on Connect Slack on save, and save. Invite the app to any private channel you use.",
                  ].join("\n\n"),
                } satisfies ControlParam,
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
      ...values,
      allowedUsers: state.allowedUsers,
      homeChannel: state.homeChannel,
      manifest: SLACK_APP_MANIFEST,
      ...(state.configured ? { connected: true } : {}),
    },
  };
}
