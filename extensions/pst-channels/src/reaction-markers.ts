import { lstat, opendir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slackMessageId } from "./delivery";
import { slackChannelId } from "./gateway-protocol";

// Empty files are private to the verified bot. Async I/O keeps the gateway
// responsive even when the adapter's SQLite database is locked.
export const reactionMarkers = (root: string, team: string, bot: string, kind: "eyes" | "status" = "eyes") => {
  const volatile = new Set<string>();
  const prefix = `${kind}-${Bun.CryptoHasher.hash("sha256", JSON.stringify([team, bot]), "hex")}-`;
  const path = (channel: string, ts: string) => {
    if (!slackChannelId.test(channel) || !slackMessageId.test(ts)) throw new Error("Invalid Slack target.");
    return join(root, `${prefix}${channel}-${ts}`);
  };
  return {
    async remember(channel: string, ts: string, warn?: () => void) {
      try {
        await writeFile(path(channel, ts), "", { flag: "wx", mode: 0o600 });
        return true;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") return false;
        // The write is already in flight. Preserve cleanup for this process
        // even if the restart marker could not be saved.
        warn?.();
        volatile.add(path(channel, ts));
        return true;
      }
    },
    async owns(channel: string, ts: string) {
      if (volatile.has(path(channel, ts))) return true;
      try {
        return (await lstat(path(channel, ts))).isFile();
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return false;
        throw error;
      }
    },
    async forget(channel: string, ts: string) {
      if (volatile.delete(path(channel, ts))) return;
      await unlink(path(channel, ts)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    },
    async recover(visit: (channelId: string, messageTs: string) => void) {
      for await (const entry of await opendir(root)) {
        if (!entry.isFile() || !entry.name.startsWith(prefix)) continue;
        const [channel, ts, ...rest] = entry.name.slice(prefix.length).split("-");
        if (channel && ts && !rest.length && slackChannelId.test(channel) && slackMessageId.test(ts))
          visit(channel, ts);
      }
    },
  };
};
