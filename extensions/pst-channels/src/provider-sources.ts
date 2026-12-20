import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { ownerPrincipal, requireTaskAuthority } from "./authorization";
import { bindingParams, configureSource } from "./bindings";
import { newSlackConnection, startConnection, stop } from "./connection";
import { channelKey, discoverProvider, opaque, slack } from "./providers";
import { readConnection, writeConnection } from "./store";

const provider = params.text({ required: true });
export const connectProvider = defineCommand({
  id: "connect-provider",
  title: l10n("providers.connect", "Connect a channel provider"),
  requiresOwnerConfirmation: true,
  palette: [{ group: "Channels", icon: "messages-square" }],
  params: { provider, enabled: params.boolean({ required: true }) },
  async run(ctx, { provider, enabled }) {
    const authority = requireTaskAuthority(ctx);
    ownerPrincipal(authority);
    if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(provider) || provider === slack)
      throw new Error("Choose an installed provider. Use Channels settings for Slack.");
    const scope = channelKey(provider, "");
    const { record, value } = await readConnection(ctx.storage, scope);
    if (!enabled) return stop(ctx, record.revision, scope);
    const api = await discoverProvider(ctx, provider);
    const info = await api.inspect({ operation: "inspect" });
    const teamId = channelKey(provider, info.account);
    if (
      value &&
      (value.teamId !== teamId ||
        value.inboundAppId !== info.appId ||
        value.threads !== info.features.includes("threads"))
    )
      throw new Error("The saved provider account or audience changed.");
    if (!value) {
      const connection = await newSlackConnection(ctx, teamId);
      if (
        authority.deviceId !== connection.deviceId ||
        !(await writeConnection(ctx.storage, record, {
          ...connection,
          inboundAppId: info.appId,
          threads: info.features.includes("threads"),
        }))
      )
        throw new Error("Check the provider on the assigned device.");
    }
    return startConnection(ctx, value ? record.revision : undefined, scope);
  },
});
export const providerSource = defineCommand({
  id: "save-provider-source",
  title: l10n("providers.source", "Save a channel source"),
  requiresOwnerConfirmation: true,
  palette: [{ group: "Channels", icon: "messages-square" }],
  params: {
    provider,
    conversation: params.text({ required: true }),
    senderIds: params.text(),
    allowEveryone: params.boolean(),
    sessionId: bindingParams.sessionId,
    harnessId: bindingParams.harnessId,
    agentId: bindingParams.agentId,
    model: bindingParams.model,
    generation: bindingParams.generation,
    mentionsOnly: bindingParams.mentionsOnly,
  },
  async run(ctx, { provider, conversation, senderIds, allowEveryone, ...input }) {
    if (provider === slack || !opaque(conversation) || !/^[a-z0-9-]+\.[a-z0-9-]+$/.test(provider))
      throw new Error("Choose a provider and conversation.");
    await discoverProvider(ctx, provider);
    return configureSource(
      ctx,
      { ...input, channelId: channelKey(provider, conversation), senderIds: senderIds ?? "" },
      { allowEveryone: !!allowEveryone },
    );
  },
});
