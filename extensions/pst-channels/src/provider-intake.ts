import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { requireTaskAuthority } from "./authorization";
import { schema } from "./contracts";
import { acceptInbound, inboundId, readBinding } from "./inbound-store";
import { accountOf, channelKey, discoverProvider, installed, opaque, slack } from "./providers";
import { recoverReaction } from "./reaction-recovery";
import type { SlackMessage } from "./slack-ingress";
import { readConnection } from "./store";

type Incoming = {
  generation: number;
  account: string;
  appId: string;
  message?: SlackMessage;
  reaction?: unknown;
  conversation: string;
  thread?: string;
  eventId: string;
  sender: string;
  mentioned: boolean;
  text: string;
  files?: unknown[];
};
const readFiles = (input: Incoming) => {
  if (input.files !== undefined && (!Array.isArray(input.files) || input.files.length > 100)) return;
  const files: { id: string; name?: string }[] = [];
  for (const item of input.files ?? []) {
    if (
      !item ||
      typeof item !== "object" ||
      !("id" in item) ||
      !opaque(item.id) ||
      files.some((file) => file.id === item.id)
    )
      return;
    const name = "name" in item ? item.name : undefined;
    if (name !== undefined && !opaque(name)) return;
    files.push({ id: item.id, ...(name === undefined ? {} : { name }) });
  }
  return files;
};
const plainMessage = (
  provider: string,
  teamId: string,
  input: Incoming,
  threads: boolean,
): SlackMessage | undefined => {
  const { conversation, thread, eventId, sender, mentioned, text } = input;
  if (
    !opaque(conversation) ||
    !opaque(eventId) ||
    !opaque(sender) ||
    typeof mentioned !== "boolean" ||
    typeof text !== "string" ||
    (!text.trim() && !input.files?.length) ||
    text.length > 12000
  )
    return;
  if (threads ? !opaque(thread) : thread !== undefined) return;
  const files = readFiles(input);
  if (!files) return;
  return {
    teamId,
    appId: input.appId,
    channelId: channelKey(provider, conversation),
    eventId,
    senderId: sender,
    botUserId: input.appId,
    messageTs: eventId,
    threadTs: thread ?? conversation,
    kind: mentioned ? "app_mention" : "message",
    text,
    ...(files.length ? { files: files.slice(0, 10), extraFiles: Math.max(0, files.length - 10) } : {}),
    ...(files.length > 10
      ? { overflowDigest: Bun.CryptoHasher.hash("sha256", JSON.stringify(files.slice(10)), "hex") }
      : {}),
  };
};
export const receive = defineCommand({
  id: "receive-v1",
  title: l10n("providers.receive", "Receive a channel message"),
  params: schema,
  async run(ctx, { request }) {
    const { subject, deviceId } = requireTaskAuthority(ctx);
    if (subject.kind !== "automation" || !subject.commandRef.endsWith(".command.gateway"))
      throw new Error("Unverified channel provider.");
    const provider = subject.commandRef.slice(0, -".command.gateway".length);
    const input = request as Incoming;
    const { value: c } = await readConnection(ctx.storage, channelKey(provider, ""));
    if (
      !c?.desired ||
      c.deviceId !== deviceId ||
      !c.inboundAppId ||
      c.inboundAppId !== input.appId ||
      accountOf(c.teamId) !== input.account ||
      c.generation !== input.generation ||
      c.health !== "verified" ||
      subject.runId !== c.providerWorker ||
      !c.runId ||
      (await ctx.automation.get(c.runId))?.status !== "running"
    )
      throw new Error("Inactive channel worker.");
    await discoverProvider(ctx, provider);
    if (!(await installed(ctx, provider, c.installation))) throw new Error("Disabled channel provider.");
    if (provider === slack && input.reaction) {
      let remove:
        | (Pick<SlackMessage, "channelId" | "teamId" | "threadTs" | "messageTs"> & { id: string; botUserId?: string })
        | undefined;
      await recoverReaction(
        ctx.storage,
        c,
        c.inboundAppId,
        input.reaction,
        (event) => {
          const { id, teamId, channelId, threadTs, messageTs, botUserId } = event;
          remove = { id, teamId, channelId, threadTs, messageTs, botUserId };
        },
        ctx.signal,
      );
      return { disposition: "ignored", remove };
    }
    const message = provider === slack ? input.message : plainMessage(provider, c.teamId, input, !!c.threads);
    if (
      !message ||
      message.teamId !== c.teamId ||
      message.appId !== c.inboundAppId ||
      !opaque(message.eventId) ||
      !opaque(message.senderId) ||
      !opaque(message.threadTs) ||
      !opaque(message.messageTs) ||
      typeof message.text !== "string" ||
      message.text.length > 12000
    )
      return { disposition: "ignored" };
    const binding = await readBinding(ctx.storage, message.channelId);
    if (binding.value && binding.value.workspaceId !== c.workspaceId) return { disposition: "ignored" };
    const disposition = await acceptInbound(ctx.storage, message, c.deliveryGeneration ?? c.generation);
    return { disposition, ...(disposition === "persisted" ? { receiptId: inboundId(message) } : {}) };
  },
});
