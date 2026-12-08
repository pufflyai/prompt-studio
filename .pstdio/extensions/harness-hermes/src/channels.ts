import { access, chmod, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type HermesProcessOptions, startHermesProcess } from "./process";
import { hermesHome, readEnvFile } from "./profile";

/**
 * Messaging channels for a project's Hermes profile. Hermes connects to Slack itself (Socket Mode)
 * and owns the tokens: they live in the profile's own `.env`, never in Prompt Studio settings, the
 * repository or a conversation. Prompt Studio only writes them there and reads back what is set.
 */
export const SLACK_KEYS = {
  botToken: "SLACK_BOT_TOKEN",
  appToken: "SLACK_APP_TOKEN",
  allowedUsers: "SLACK_ALLOWED_USERS",
  homeChannel: "SLACK_HOME_CHANNEL",
} as const;

export const profileHome = (profile: string, home = hermesHome()) => join(home, "profiles", profile);
const envPath = (profile: string, home?: string) => join(profileHome(profile, home), ".env");
const MIRROR_HOOK = "pstdio-channel-mirror";
const inboxPath = (profile: string, home?: string) => join(profileHome(profile, home), "pstdio", "channel-inbox.jsonl");

/** Replace or remove `KEY=value` lines; other lines, comments and order stay as they are. */
export async function updateEnvFile(path: string, changes: Record<string, string | undefined>) {
  const text = await readFile(path, "utf8").catch(() => "");
  const pending = new Map(Object.entries(changes));
  const lines = text.split("\n").flatMap((line) => {
    const key = /^\s*([A-Z0-9_]+)\s*=/.exec(line)?.[1];
    if (!key || !Object.hasOwn(changes, key)) return [line];
    if (!pending.has(key)) return [];
    const value = pending.get(key);
    pending.delete(key);
    return value === undefined ? [] : [`${key}=${value}`];
  });
  for (const [key, value] of pending) if (value !== undefined) lines.push(`${key}=${value}`);
  const next = `${lines.join("\n").replace(/\n*$/, "")}\n`;
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, next, { mode: 0o600 });
  await rename(temporary, path);
  await chmod(path, 0o600);
}

export interface SlackIdentity {
  team: string;
  bot: string;
  botUserId?: string;
}

const slackCall = async (method: string, token: string, body?: Record<string, string>) => {
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body ?? {}).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  return (await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }))) as Record<
    string,
    unknown
  > & { ok: boolean; error?: string };
};

const slackError = (token: "bot" | "app", error?: string) => {
  const which = token === "bot" ? "bot token (xoxb-…)" : "app-level token (xapp-…)";
  if (error === "invalid_auth" || error === "not_authed" || error === "account_inactive" || error === "token_revoked")
    return `Slack rejected the ${which}. Copy it again from your Slack app.`;
  if (error === "missing_scope")
    return token === "app"
      ? "The app-level token needs the connections:write scope."
      : "The bot token is missing a scope. Reinstall the app from the manifest.";
  if (error === "not_allowed_token_type") return `That is not a ${which}.`;
  return `Slack did not accept the ${which}${error ? ` (${error})` : ""}.`;
};

/** Check both tokens with Slack before Hermes uses them, so mistakes show up here and not in a log. */
export async function verifySlackTokens(botToken: string, appToken: string): Promise<SlackIdentity> {
  if (!botToken.startsWith("xoxb-")) throw new Error("The bot token starts with xoxb-.");
  if (!appToken.startsWith("xapp-")) throw new Error("The app-level token starts with xapp-.");
  const auth = await slackCall("auth.test", botToken);
  if (!auth.ok) throw new Error(slackError("bot", auth.error));
  const socket = await slackCall("apps.connections.open", appToken);
  if (!socket.ok) throw new Error(slackError("app", socket.error));
  return { team: String(auth.team ?? "Slack"), bot: String(auth.user ?? "hermes"), botUserId: auth.user_id as string };
}

export interface SlackChannelState {
  configured: boolean;
  allowedUsers: string;
  homeChannel: string;
  identity?: SlackIdentity;
  /** Hermes's own view of the adapter: connected, connecting, disconnected or an error. */
  gateway?: { state: string; error?: string };
}

/**
 * Hermes's view of the adapter. A multiplexing gateway records every served profile's adapters in the
 * host's `gateway_state.json` as `<profile>:<platform>`; a standalone one writes its own file.
 */
const gatewayPlatformState = async (profile: string, home = hermesHome()) => {
  type Platforms = Record<string, { state?: string; error_message?: string | null }>;
  const read = async (path: string) =>
    JSON.parse(await readFile(path, "utf8").catch(() => "{}")) as { gateway_state?: string; platforms?: Platforms };
  const host = await read(join(home, "gateway_state.json"));
  const own = await read(join(profileHome(profile, home), "gateway_state.json"));
  const slack = host.platforms?.[`${profile}:slack`] ?? own.platforms?.slack;
  if (slack?.state) return { state: slack.state, ...(slack.error_message ? { error: slack.error_message } : {}) };
  if (host.gateway_state !== "running") return { state: "stopped" };
  return (await slackStateFromLog(profile, home)) ?? { state: "not started" };
};

/**
 * Hermes 0.23 records a multiplexed profile's adapters only in its gateway log, as
 * "✓ slack connected (profile: <name>)" or "✗ slack failed to connect (profile: <name>)". The last line wins.
 */
const slackStateFromLog = async (profile: string, home: string) => {
  const text = await readFile(join(home, "logs", "gateway.log"), "utf8").catch(() => "");
  const escaped = profile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `slack (connected|reconnected|failed to connect|disconnected)[^\\n]*\\(profile: ${escaped}\\)`,
    "g",
  );
  let last: string | undefined;
  for (const match of text.slice(-500_000).matchAll(pattern)) last = match[1];
  if (!last) return undefined;
  if (last === "failed to connect")
    return { state: "error", error: "Slack refused the connection. Check the app-level token." };
  return { state: last === "disconnected" ? "disconnected" : "connected" };
};

export async function readSlackChannel(profile: string, home = hermesHome()): Promise<SlackChannelState> {
  const env = await readEnvFile(envPath(profile, home));
  const botToken = env.get(SLACK_KEYS.botToken) ?? "";
  const appToken = env.get(SLACK_KEYS.appToken) ?? "";
  const configured = Boolean(botToken && appToken);
  const identity = configured ? await slackCall("auth.test", botToken).catch(() => undefined) : undefined;
  return {
    configured,
    allowedUsers: env.get(SLACK_KEYS.allowedUsers) ?? "",
    homeChannel: env.get(SLACK_KEYS.homeChannel) ?? "",
    ...(identity?.ok
      ? { identity: { team: String(identity.team ?? "Slack"), bot: String(identity.user ?? "hermes") } }
      : {}),
    ...(configured ? { gateway: await gatewayPlatformState(profile, home) } : {}),
  };
}

export interface SlackChannelInput {
  botToken?: string;
  appToken?: string;
  allowedUsers: string;
  homeChannel: string;
}

const memberIds = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);

/** Validate, then write the profile's Slack keys. Empty token fields keep the saved tokens. */
export async function saveSlackChannel(
  profile: string,
  input: SlackChannelInput,
  { home = hermesHome(), beforeSave }: { home?: string; beforeSave?: () => Promise<void> } = {},
) {
  const env = await readEnvFile(envPath(profile, home));
  const botToken = input.botToken?.trim() || env.get(SLACK_KEYS.botToken) || "";
  const appToken = input.appToken?.trim() || env.get(SLACK_KEYS.appToken) || "";
  if (!botToken || !appToken)
    throw new Error("Configure the Slack bot and app-level tokens in the local Hermes profile.");
  const allowed = memberIds(input.allowedUsers);
  if (!allowed.length)
    throw new Error("Add at least one Slack member ID. Hermes ignores messages from anyone not listed.");
  const invalid = allowed.find((id) => !/^[UW][A-Z0-9]{6,}$/.test(id));
  if (invalid) throw new Error(`${invalid} is not a Slack member ID. Member IDs start with U, like U04ABC123.`);
  const channel = input.homeChannel.trim();
  if (channel && !/^[CGD][A-Z0-9]{6,}$/.test(channel))
    throw new Error(`${channel} is not a Slack channel ID. Channel IDs start with C, like C04ABC123.`);
  const identity = await verifySlackTokens(botToken, appToken);
  await beforeSave?.();
  await updateEnvFile(envPath(profile, home), {
    [SLACK_KEYS.botToken]: botToken,
    [SLACK_KEYS.appToken]: appToken,
    [SLACK_KEYS.allowedUsers]: allowed.join(","),
    [SLACK_KEYS.homeChannel]: channel || undefined,
  });
  await installMirrorHook(profile, home);
  return { ...identity, channel, botToken };
}

/**
 * Slack only delivers channel messages, mentions included, to apps that are members. Join the updates
 * channel so "@supervisor" works there. Apps created before `channels:join` was in the manifest, and
 * private channels, need a person to run `/invite @supervisor` instead.
 */
export async function joinSlackChannel(botToken: string, channel: string) {
  if (!channel.startsWith("C")) return;
  const joined = await slackCall("conversations.join", botToken, { channel }).catch(() => undefined);
  if (joined?.ok) return;
  throw new Error(
    joined?.error === "missing_scope"
      ? "Saved, but the bot could not join the channel: your Slack app lacks the channels:join scope. In Slack, run /invite @supervisor in the channel, or add the scope and reinstall the app."
      : `Saved, but the bot could not join the channel${joined?.error ? ` (${joined.error})` : ""}. In Slack, run /invite @supervisor there.`,
  );
}

export async function removeSlackChannel(profile: string, home = hermesHome()) {
  await updateEnvFile(envPath(profile, home), {
    [SLACK_KEYS.botToken]: undefined,
    [SLACK_KEYS.appToken]: undefined,
    [SLACK_KEYS.allowedUsers]: undefined,
    [SLACK_KEYS.homeChannel]: undefined,
  });
  await rm(join(profileHome(profile, home), "hooks", MIRROR_HOOK), { recursive: true, force: true });
}

/**
 * A Hermes gateway hook in the project's profile. After each turn that came from a messaging
 * platform it appends one JSON line; Prompt Studio drains the file and publishes the exchange.
 * Hermes runs hooks per served profile, so only this project's conversations land here.
 */
export async function installMirrorHook(profile: string, home = hermesHome()) {
  const dir = join(profileHome(profile, home), "hooks", MIRROR_HOOK);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "HOOK.yaml"),
    [
      `name: ${MIRROR_HOOK}`,
      "description: Records messaging conversations for Prompt Studio.",
      "events:",
      "  - agent:end",
      "",
    ].join("\n"),
  );
  await writeFile(
    join(dir, "handler.py"),
    `import json, os, time, uuid

INBOX = ${JSON.stringify(inboxPath(profile, home))}

def handle(event_type, context):
    platform = context.get("platform") or ""
    # Prompt Studio's own turns arrive through the API server and are shown there; everything else
    # (messaging platforms, scheduled jobs, pushed events) is mirrored to the project's Activity.
    if platform in ("", "api_server", "local", "cli"):
        return
    pending = INBOX + ".pending"
    os.makedirs(pending, mode=0o700, exist_ok=True)
    record = {key: context.get(key) or "" for key in ("platform", "user_id", "chat_id", "thread_id", "chat_type", "session_id", "message", "response")}
    record["at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    name = str(time.time_ns()) + "-" + uuid.uuid4().hex
    temporary = os.path.join(pending, "." + name)
    fd = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as inbox:
        json.dump(record, inbox)
    os.replace(temporary, os.path.join(pending, name + ".json"))
`,
  );
}

/** Hermes prefixes channel messages with "[Name | Slack user <@U…>]" and keeps Slack's bold markers. */
export const plainMessage = (text: string) =>
  text
    .replace(/^\[[^\]]*\|\s*\w+ user <@[A-Z0-9]+>\]\s*/, "")
    .replace(/^\*\s*([\s\S]*?)\s*\*$/, "$1")
    .trim();

export interface ChannelMessage {
  id: string;
  platform: string;
  userId: string;
  userName: string;
  chatId: string;
  threadId?: string;
  chatType?: string;
  hermesSessionId: string;
  message: string;
  response: string;
  at: string;
}

/** Acknowledge each local exchange after Activity accepts it. Concurrent retries use the same event id. */
export async function publishChannelInbox(
  profile: string,
  publish: (message: ChannelMessage) => Promise<void>,
  home = hermesHome(),
) {
  const path = inboxPath(profile, home);
  const directory = `${path}.pending`;
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const env = await readEnvFile(envPath(profile, home));
  const botToken = env.get(SLACK_KEYS.botToken);
  const names = new Map<string, string>();
  const nameOf = async (platform: string, userId: string) => {
    if (platform !== "slack" || !botToken || !userId) return userId || "Someone";
    if (!names.has(userId)) {
      const info = await slackCall("users.info", botToken, { user: userId }).catch(() => undefined);
      const user = info?.ok
        ? (info.user as { real_name?: string; name?: string; profile?: { display_name?: string } })
        : undefined;
      names.set(userId, user?.profile?.display_name || user?.real_name || user?.name || userId);
    }
    return names.get(userId)!;
  };
  let published = 0;
  for (const name of files.filter((entry) => entry.endsWith(".json")).sort()) {
    const pending = join(directory, name);
    const text = await readFile(pending, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (text === undefined) continue;
    const record = JSON.parse(text) as Record<string, string>;
    await publish({
      id: name.slice(0, -5),
      platform: record.platform ?? "",
      userId: record.user_id ?? "",
      userName: await nameOf(record.platform ?? "", record.user_id ?? ""),
      chatId: record.chat_id ?? "",
      ...(record.thread_id ? { threadId: record.thread_id } : {}),
      ...(record.chat_type ? { chatType: record.chat_type } : {}),
      hermesSessionId: record.session_id ?? "",
      message: plainMessage(record.message ?? ""),
      response: record.response ?? "",
      at: record.at ?? "",
    });
    await rm(pending, { force: true });
    published++;
  }
  return published;
}

export const SLACK_APP_MANIFEST = `display_information:
  name: Prompt Studio Supervisor
features:
  bot_user:
    display_name: supervisor
    always_online: true
  app_home:
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
oauth_config:
  scopes:
    bot:
      - app_mentions:read
      - channels:history
      - channels:join
      - chat:write
      - files:read
      - groups:history
      - im:history
      - im:read
      - im:write
      - reactions:write
      - users:read
settings:
  event_subscriptions:
    bot_events:
      - app_mention
      - message.channels
      - message.groups
      - message.im
  interactivity:
    is_enabled: true
  socket_mode_enabled: true
`;

const runHermes = async (args: string[], options: HermesProcessOptions) => {
  const child = startHermesProcess(args, options);
  child.child.stdin.end();
  let output = "";
  child.child.stdout.on("data", (chunk) => {
    output = (output + chunk.toString()).slice(-4096);
  });
  const { code } = await child.exited;
  return { code, output: `${output}\n${child.diagnostics()}`.trim() };
};

const gatewayRunning = async (home = hermesHome()) => {
  const state = JSON.parse(await readFile(join(home, "gateway_state.json"), "utf8").catch(() => "{}")) as {
    pid?: number;
    gateway_state?: string;
  };
  if (state.gateway_state !== "running" || !state.pid) return false;
  try {
    process.kill(state.pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Make the gateway pick up the profile's channel settings. A running multiplexer restarts just this
 * profile's adapters; otherwise the gateway starts. Hermes keeps a gateway with a messaging adapter
 * running, so Slack stays connected after the last Prompt Studio turn.
 */
export async function applyGatewayChannels(profile: string, options: HermesProcessOptions = {}) {
  if (await gatewayRunning()) {
    const restarted = await runHermes(["-p", profile, "gateway", "restart", "--detach"], options);
    if (restarted.code === 0) return;
  }
  const ensured = await runHermes(["-p", profile, "gateway", "ensure"], options);
  if (ensured.code !== 0) throw new Error(`Hermes could not start its gateway. ${ensured.output}`.trim());
}

/** Start the gateway for a profile that has a messaging channel, e.g. when its project opens. */
export async function ensureChannelGateway(profile: string, options: HermesProcessOptions & { force?: boolean } = {}) {
  const env = await readEnvFile(envPath(profile));
  if (!options.force) {
    const configured = env.get(SLACK_KEYS.botToken) && env.get(SLACK_KEYS.appToken) && env.get(SLACK_KEYS.allowedUsers);
    if (!configured) return false;
    const prepared = await access(join(profileHome(profile), "hooks", MIRROR_HOOK)).then(
      () => true,
      () => false,
    );
    if (!prepared) return false;
  }
  if (await gatewayRunning()) return false;
  const started = await runHermes(["-p", profile, "gateway", "ensure"], options);
  if (started.code !== 0) throw new Error("Hermes could not start its Slack gateway.");
  return true;
}

/** Post as the project's Slack bot: to a channel or person by ID, else the home channel, else a DM to the first allowed person. */
export async function sendSlackMessage(profile: string, text: string, to?: string, home = hermesHome()) {
  const env = await readEnvFile(envPath(profile, home));
  const token = env.get(SLACK_KEYS.botToken);
  if (!token) throw new Error("Slack is not connected for this project. Connect it in Project Settings → Supervisor.");
  let channel = to?.trim() || env.get(SLACK_KEYS.homeChannel) || env.get(SLACK_KEYS.allowedUsers)?.split(",")[0] || "";
  if (!channel) throw new Error("Add a channel for updates or a person who can talk to the agent.");
  if (/^[UW]/.test(channel)) {
    const opened = await slackCall("conversations.open", token, { users: channel });
    if (!opened.ok) throw new Error(`Slack could not open a direct message (${opened.error}).`);
    channel = String((opened.channel as { id?: string })?.id ?? channel);
  }
  const posted = await slackCall("chat.postMessage", token, { channel, text });
  if (posted.error === "not_in_channel" || posted.error === "channel_not_found")
    throw new Error("The Slack bot is not in that channel. In Slack, run /invite @supervisor there.");
  if (!posted.ok) throw new Error(`Slack did not post the message (${posted.error}).`);
  return { channel, ts: String(posted.ts ?? "") };
}
