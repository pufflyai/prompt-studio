import { access, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { inboxPath, profileHome, SLACK_KEYS, slackCall } from "./channels";
import { hermesHome, readEnvFile } from "./profile";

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

async function claimLegacyInbox(path: string, directory: string) {
  try {
    await access(path);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await rename(path, join(directory, `${Date.now()}-legacy-${crypto.randomUUID()}.jsonl`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function slackNames(botToken?: string) {
  const names = new Map<string, string>();
  return async (platform: string, userId: string) => {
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
}

async function channelMessage(
  id: string,
  record: Record<string, string>,
  nameOf: (platform: string, id: string) => Promise<string>,
): Promise<ChannelMessage> {
  return {
    id,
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
  };
}

function parseInboxRecord(raw: string, tolerateTornLine: boolean): Record<string, string> | undefined {
  if (!raw.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch (error) {
    // The draft's append-only inbox could contain a torn final line.
    if (!tolerateTornLine) throw error;
  }
}

/** Acknowledge each local exchange after Activity accepts it. Concurrent retries use the same event id. */
export async function publishChannelInbox(
  profile: string,
  publish: (message: ChannelMessage) => Promise<void>,
  home = hermesHome(),
) {
  const path = inboxPath(profile, home);
  const directory = `${path}.pending`;
  await claimLegacyInbox(path, directory);
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const env = await readEnvFile(join(profileHome(profile, home), ".env"));
  const botToken = env.get(SLACK_KEYS.botToken);
  const nameOf = slackNames(botToken);
  let published = 0;
  for (const name of files.filter((entry) => /\.jsonl?$/.test(entry)).sort()) {
    const pending = join(directory, name);
    const text = await readFile(pending, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (text === undefined) continue;
    const legacy = name.endsWith(".jsonl");
    const records = legacy ? text.split("\n") : [text];
    for (const [index, raw] of records.entries()) {
      const record = parseInboxRecord(raw, legacy && index === records.length - 1);
      if (!record) continue;
      const id = legacy ? `${name}:${index}` : name.slice(0, -5);
      await publish(await channelMessage(id, record, nameOf));
      published++;
    }
    await rm(pending, { force: true });
  }
  return published;
}
