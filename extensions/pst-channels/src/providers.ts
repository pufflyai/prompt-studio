import type { CommandContext, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { requireTaskAuthority } from "./authorization";
import { deliver, describe } from "./contracts";
import type { Connection } from "./store";

export const slack = "pstdio.channel-slack";
export const providerOf = (teamId: string) => (teamId.startsWith("@") ? teamId.slice(1, teamId.indexOf("/")) : slack);
export const accountOf = (teamId: string) => teamId.slice(teamId.indexOf("/") + 1);
export const conversationOf = (channelId: string) => channelId.slice(channelId.indexOf("/") + 1);
export const opaque = (id: unknown): id is string =>
  typeof id === "string" && /^[^\p{C}]{1,160}$/u.test(id) && !!id.trim();
export const channelKey = (provider: string, channel: string) =>
  provider === slack ? channel : `@${provider}/${channel}`;
// Discovery belongs to the invocation snapshot. A long-running worker also
// checks the live installation before admitting work or approving a write.
export const installation = async (ctx: ExtensionContextBase, provider: string) => {
  const inventory = await ctx.extensions?.list();
  const entry = inventory?.extensions.find((e) => e.extensionId === provider && e.enabled && e.status === "loaded");
  // A pending load has no callable gateway, but does not revoke the installation.
  // Leave the worker offline until the next check can compare its saved revision.
  if (!entry && inventory?.extensions.some((e) => e.extensionId === provider && e.enabled && e.status === "pending"))
    throw new Error("Channel provider is loading.");
  if (!entry || !("instanceUpdatedAt" in entry) || !opaque(entry.instanceUpdatedAt)) return;
  return JSON.stringify([entry.id, entry.instanceUpdatedAt]);
};
export const installed = async (ctx: ExtensionContextBase, provider: string, expected?: string) => {
  const revision = await installation(ctx, provider);
  return revision !== undefined && (!expected || revision === expected);
};
export const discoverProvider = async (ctx: ExtensionContextBase, provider: string) => {
  const [descriptions, writes] = await Promise.all([ctx.commands.discover(describe), ctx.commands.discover(deliver)]);
  const matches = descriptions.filter(
    (entry) => entry.extensionId === provider && entry.command.extensionId === provider,
  );
  const send = writes.filter((entry) => entry.extensionId === provider && entry.command.extensionId === provider);
  if (matches.length !== 1 || send.length !== 1) throw new Error("Install and enable a compatible channel provider.");
  const inspect = async (request: object) => {
    const result = await ctx.commands.execute(matches[0]!.command, { params: { request } });
    if (!result.ok) throw new Error("Channel provider unavailable.");
    const d = result.value;
    if (
      !d ||
      !opaque(d.account) ||
      !opaque(d.appId) ||
      !Array.isArray(d.features) ||
      !d.features.every(opaque) ||
      !opaque(d.workerId) ||
      !opaque(d.health)
    )
      throw new Error("Invalid channel provider description.");
    return d;
  };
  return { inspect, write: send[0]!.command };
};
export const describeConnection = async (
  ctx: ExtensionContextBase,
  c: Connection,
  operation: string,
  signal?: AbortSignal,
) => {
  const provider = providerOf(c.teamId);
  const api = await discoverProvider(ctx, provider);
  signal?.throwIfAborted();
  const info = await api.inspect({
    operation,
    account: accountOf(c.teamId),
    appId: c.inboundAppId,
    generation: c.generation,
    workspaceId: c.workspaceId,
  });
  if (
    (c.threads !== undefined && c.threads !== info.features.includes("threads")) ||
    info.account !== accountOf(c.teamId) ||
    (c.inboundAppId && info.appId !== c.inboundAppId)
  )
    throw new Error("Channel account changed.");
  return { ...api, info };
};
export const worker = (ctx: CommandContext, command: string) => {
  const { subject } = requireTaskAuthority(ctx);
  if (subject.kind !== "automation" || subject.commandRef !== command) throw new Error("Unverified channel worker.");
  return subject;
};
