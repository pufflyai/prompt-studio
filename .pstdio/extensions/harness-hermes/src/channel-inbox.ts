import { open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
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

function parseLegacyRecord(line: string): Record<string, string> | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch {
    // The draft hook wrote JSON Lines. Skip malformed complete lines while keeping valid ones.
  }
}

async function readLegacyInbox(path: string, deliver: (id: string, record: Record<string, string>) => Promise<void>) {
  const legacy = await open(path, "r").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!legacy) return;
  try {
    const { dev, ino, size } = await legacy.stat();
    const identity = `${dev}:${ino}`;
    const cursor = `${path}.cursor`;
    const saved = await readFile(cursor, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    const [previousIdentity, previousOffset] = saved.split("\n");
    const start = Number(previousOffset);
    let offset =
      previousIdentity === identity && Number.isSafeInteger(start) && start >= 0 && start <= size ? start : 0;
    if (offset >= size) return;
    const decoder = new StringDecoder("utf8");
    let partial = "";
    for await (const chunk of legacy.createReadStream({ start: offset, end: size - 1, autoClose: false })) {
      const lines = (partial + decoder.write(chunk)).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        const record = parseLegacyRecord(line);
        if (record) await deliver(`legacy:${identity}:${offset}`, record);
        offset += Buffer.byteLength(line) + 1;
      }
    }
    // The legacy gateway can keep appending through an open descriptor. Leave its file in place
    // and acknowledge only complete lines, so in-flight writes stay readable on the next pass.
    const tmp = `${cursor}.${crypto.randomUUID()}`;
    await writeFile(tmp, `${identity}\n${offset}`, { mode: 0o600 });
    await rename(tmp, cursor);
  } finally {
    await legacy.close();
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
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const env = await readEnvFile(join(profileHome(profile, home), ".env"));
  const botToken = env.get(SLACK_KEYS.botToken);
  const nameOf = slackNames(botToken);
  let published = 0;
  const deliver = async (id: string, record: Record<string, string>) => {
    await publish(await channelMessage(id, record, nameOf));
    published++;
  };
  await readLegacyInbox(path, deliver);
  for (const name of files.filter((entry) => entry.endsWith(".json")).sort()) {
    const pending = join(directory, name);
    const text = await readFile(pending, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (text === undefined) continue;
    await deliver(name.slice(0, -5), JSON.parse(text));
    await rm(pending, { force: true });
  }
  return published;
}
