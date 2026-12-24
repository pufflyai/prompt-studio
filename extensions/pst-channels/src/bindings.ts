import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { resolveAgentTarget } from "./agent-target";
import { channelError, ownerPrincipal, requireTaskAuthority } from "./authorization";
import { queueRetirement, retireBinding } from "./binding-retirement";
import { slackChannelId, slackUserId } from "./gateway-protocol";
import { type Binding, readBinding, writeBinding } from "./inbound-store";
import { requireSession } from "./session-target";
import { isSlackConnected } from "./setup-status";
import { slackAppId } from "./slack-ingress";
import { type Connection, channelsChanged, prepareSourceAudience, readConnection, writeConnection } from "./store";

const expectedGeneration = params.number({
  label: l10n("bindings.generation", "Current route generation"),
  description: l10n(
    "settings.generationHint",
    "Leave blank for a new channel. For an existing channel, use the generation from bindings list.",
  ),
});
const channelIdParam = params.text({ required: true, label: l10n("destinations.channel", "Slack channel ID") });
export const bindingParams = {
  channelId: channelIdParam,
  senderIds: params.text({
    required: true,
    label: l10n("bindings.senders", "Allowed Slack member IDs"),
    description: l10n(
      "bindings.sendersHelp",
      "Separate exact member IDs with spaces or commas. Everyone in the thread can read replies.",
    ),
  }),
  connectionRevision: params.text(),
  sessionId: params.text({ label: l10n("bindings.session", "Session ID") }),
  mentionsOnly: params.boolean({ label: l10n("settings.mentions", "Mentions only") }),
  harnessId: params.text({ label: l10n("bindings.harness", "Harness ID") }),
  agentId: params.text({
    label: l10n("bindings.agent", "Supervisor ID"),
    description: l10n("settings.agentHint", "Enter the Supervisor ID and leave harness and model blank."),
  }),
  model: params.text({ label: l10n("bindings.model", "Model ID") }),
  replyMode: params.select({
    label: l10n("bindings.replyMode", "Reply delivery"),
    options: [
      { value: "final", label: "One final message", localizedLabel: l10n("bindings.replyFinal", "One final message") },
      {
        value: "multipart",
        label: "Multiple messages",
        localizedLabel: l10n("bindings.replyMultipart", "Multiple messages"),
      },
      {
        value: "stream",
        label: "Slack streaming",
        localizedLabel: l10n("bindings.replyStream", "Slack streaming"),
      },
    ],
  }),
  generation: expectedGeneration,
};
export const inboundAppParams = {
  appId: params.text({
    label: l10n("connections.app", "Slack app ID"),
    description: l10n(
      "settings.appHint",
      "Turn Slack off and save first. Enter the app ID beginning with A, or leave blank to stop receiving messages.",
    ),
  }),
};

export const connectBeforeAdding = "Connect Slack before adding a source.";

export const currentSource = (connection: Connection, binding?: Binding) =>
  binding &&
  binding.teamId === connection.teamId &&
  binding.appId === connection.inboundAppId &&
  binding.workspaceId === connection.workspaceId &&
  (binding.enabled || binding.pendingRetirement?.enableAfterRetirement)
    ? binding
    : undefined;

const requireConnectionRevision = (actual: string, expected?: string) => {
  if (expected && expected !== actual) throw new Error("Slack changed. Choose a target again.");
};

export const ownerConnection = async (ctx: CommandContext, missingConnection = "Connect Slack first.", scope = "") => {
  const identity = requireTaskAuthority(ctx);
  ownerPrincipal(identity);
  if (!ctx.sessions.submissions) {
    throw channelError("capability_unavailable", "This host does not provide durable session receipts.");
  }
  const { record, value } = await readConnection(ctx.storage, scope);
  if (!value) throw new Error(missingConnection);
  if (value.deviceId !== identity.deviceId)
    throw channelError("access_denied", "Open this project on the device where you connected Slack.");
  return { record, value };
};

const configureInbound = defineCommand({
  id: "connections-inbound",
  requiresOwnerConfirmation: true,
  title: l10n("connections.inbound", "Configure Slack inbound"),
  cli: { path: ["connections", "inbound"] },
  params: inboundAppParams,
  async run(ctx, { appId }) {
    const { record, value } = await ownerConnection(ctx);
    if (value.desired || value.runId) throw new Error("Stop Slack before changing inbound setup.");
    if (appId && !slackAppId.test(appId)) throw new Error("Enter the Slack app ID beginning with A.");
    const { inboundAppId: _previous, ...connection } = value;
    const next = appId ? { ...connection, inboundAppId: appId } : connection;
    if (!(await writeConnection(ctx.storage, record, next)))
      throw new Error("The connection changed. Reload it first.");
    await ctx.events.emit(channelsChanged, { section: "connections" });
    return { enabled: !!appId };
  },
});

const bindingRetirement = (prior: Binding | undefined, enableAfterRetirement: boolean) => {
  if (!prior?.enabled || !prior.agentTarget) return;
  const { agentTarget, enabled, appId, channelId, teamId, generation } = prior;
  return { previous: { agentTarget, enabled, appId, channelId, teamId, generation }, enableAfterRetirement };
};

const sourceConnectionGuard = async (ctx: CommandContext, revision: string, scope: string, previous?: Binding) => {
  // Target validation can outlive the connection.
  const { record, value } = await readConnection(ctx.storage, scope);
  requireConnectionRevision(record.revision, revision);
  if (!value?.inboundAppId) throw new Error(connectBeforeAdding);
  if (currentSource(value, previous)) return;
  if (!(await isSlackConnected(ctx, value))) throw new Error(connectBeforeAdding);
  // Ordered commits check only explicit paths. A concurrent disconnect must reject the entire addition.
  return {
    recordId: record.recordId,
    expectedRevision: revision,
    set: {
      "/desired": value.desired,
      "/health": value.health,
      "/runId": value.runId,
      "/generation": value.generation,
      "/inboundAppId": value.inboundAppId,
    },
  };
};

const saveBindingChange = async (
  ctx: CommandContext,
  next: Binding,
  observed: Awaited<ReturnType<typeof readBinding>>,
  connectionRevision: string,
  saveDestination = false,
) => {
  if (observed.value?.pendingRetirement) throw new Error("Wait for the previous Slack binding to finish retiring.");
  const audience =
    saveDestination && (await prepareSourceAudience(ctx.storage, next.teamId, next.channelId, next.channelName));
  const guard =
    next.enabled || next.pendingRetirement?.enableAfterRetirement
      ? await sourceConnectionGuard(ctx, connectionRevision, next.teamId, observed.value)
      : undefined;
  if (guard || audience) {
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [
        ...(guard ? [guard] : []),
        ...(audience ? [audience] : []),
        { recordId: observed.record.recordId, expectedRevision: observed.record.revision, replace: next },
      ],
    });
    if (result.state === "refused" || result.state === "needs-attention")
      throw new Error("Slack changed. Check the connection and try again.");
  } else if (!(await writeBinding(ctx.storage, next, observed.record))) {
    throw new Error("The binding changed. Reload it first.");
  }
  await ctx.events.emit(channelsChanged, { section: "bindings" });
  // The new source is durable but inactive until the previous generation is fenced.
  // The connection reconciler also retries this after an interrupted save.
  if (next.pendingRetirement) await queueRetirement(ctx, next.channelId, next.generation);
  return next;
};

const bindingTarget = ({
  agentTarget,
  sessionId,
  harnessId,
  model,
  options,
}: {
  agentTarget?: Binding["agentTarget"];
  sessionId?: string;
  harnessId?: string;
  model?: string;
  options?: Record<string, string | boolean>;
}) => {
  if (sessionId) return { sessionId };
  if (agentTarget) return { agentTarget };
  if (!harnessId) throw new Error("Choose a provider.");
  return { harness: { harnessId, ...(model ? { model } : {}), ...(options ? { params: options } : {}) } };
};

const configureBinding = defineCommand({
  id: "bindings-configure",
  requiresOwnerConfirmation: true,
  title: l10n("bindings.configure", "Save Slack binding"),
  cli: { path: ["bindings", "configure"] },
  params: bindingParams,
  run: (ctx, input) => configureSource(ctx, input),
});

type SourceConfig = {
  channelId: string;
  senderIds: string;
  harnessId?: string;
  agentId?: string;
  sessionId?: string;
  mentionsOnly?: boolean;
  connectionRevision?: string;
  model?: string;
  generation?: number;
  replyMode?: string;
};

const providerMembers = (ids: string, everyone = false) => {
  const members = ids.split(",").filter(Boolean);
  if (
    (everyone && members.length) ||
    (!everyone && !members.length) ||
    members.length > 32 ||
    members.some((id) => !id.trim() || id.length > 160)
  )
    throw new Error("Specify exact channel members.");
  return members;
};
const validateMembers = (channelId: string, senderIds: string, allowEveryone = false) => {
  const allowed = [...new Set(senderIds.split(/[\s,]+/).filter(Boolean))].sort();
  if (
    !slackChannelId.test(channelId) ||
    (!allowed.length && !allowEveryone) ||
    (allowEveryone && allowed.length > 0) ||
    allowed.length > 32 ||
    allowed.some((id) => !slackUserId.test(id))
  ) {
    throw new Error("Enter a channel ID and 1–32 exact Slack member IDs.");
  }
  return allowed;
};

type SourceSettings = {
  postTargets?: string[];
  allowEveryone: boolean;
  channelName?: string;
  options?: Record<string, string | boolean>;
};
export const configureSource = async (ctx: CommandContext, input: SourceConfig, source?: SourceSettings) => {
  const {
    channelId,
    senderIds,
    harnessId,
    agentId,
    sessionId,
    mentionsOnly,
    connectionRevision,
    model,
    generation,
    replyMode,
  } = input;
  const { record: connectionRecord, value: connection } = await ownerConnection(ctx, undefined, channelId);
  requireConnectionRevision(connectionRecord.revision, connectionRevision);
  if (!connection.inboundAppId) throw new Error("Connect Slack with an app token to receive messages.");
  const allowed = channelId.startsWith("@")
    ? providerMembers(senderIds, source?.allowEveryone)
    : validateMembers(channelId, senderIds, source?.allowEveryone);
  const observed = await readBinding(ctx.storage, channelId);
  const adding = !currentSource(connection, observed.value);
  if (adding && !(await isSlackConnected(ctx, connection))) throw new Error(connectBeforeAdding);
  if (observed.value?.generation !== generation) throw new Error("The binding changed. Use its current generation.");
  if ([harnessId, agentId, sessionId].filter(Boolean).length !== 1 || (!harnessId && model)) {
    throw new Error("Choose a new session, existing session or Supervisor.");
  }
  if (sessionId) await requireSession(ctx, connection, sessionId);
  const agentTarget = agentId
    ? await resolveAgentTarget(ctx, {
        agentId,
        channelId,
        teamId: connection.teamId,
        appId: connection.inboundAppId,
      })
    : undefined;
  const target = bindingTarget({ agentTarget, sessionId, harnessId, model, options: source?.options });
  const pendingRetirement = bindingRetirement(observed.value, true);
  const next: Binding = {
    schema: 1,
    generation: (generation ?? 0) + 1,
    enabled: !pendingRetirement,
    teamId: connection.teamId,
    appId: connection.inboundAppId,
    channelId,
    senderIds: allowed,
    ...(source?.postTargets?.length ? { postTargets: source.postTargets } : {}),
    ...(source?.allowEveryone ? { allowEveryone: true } : {}),
    ...(source?.channelName ? { channelName: source?.channelName } : {}),
    workspaceId: connection.workspaceId,
    ...target,
    ...(mentionsOnly ? { mentionsOnly: true } : {}),
    ...(pendingRetirement ? { pendingRetirement } : {}),
    ...(replyMode === "multipart" || replyMode === "stream" ? { replyMode } : {}),
  };
  return saveBindingChange(ctx, next, observed, connectionRecord.revision, Boolean(source || agentTarget));
};

const disableBinding = defineCommand({
  id: "bindings-disable",
  requiresOwnerConfirmation: true,
  title: l10n("bindings.disable", "Disable Slack binding"),
  cli: { path: ["bindings", "disable"] },
  params: { channelId: channelIdParam, generation: expectedGeneration, connectionRevision: params.text() },
  async run(ctx, { channelId, generation, connectionRevision }) {
    const { record: connectionRecord } = await ownerConnection(ctx, undefined, channelId);
    requireConnectionRevision(connectionRecord.revision, connectionRevision);
    const observed = await readBinding(ctx.storage, channelId);
    const { value } = observed;
    if (!value || value.generation !== generation) throw new Error("The binding changed. Use its current generation.");
    if (value.pendingRetirement) {
      // Revoke the requested activation even if the old Supervisor is offline.
      // The reconciler must still fence the original binding before reuse.
      const next = {
        ...value,
        generation: value.generation + 1,
        enabled: false,
        pendingRetirement: { ...value.pendingRetirement, enableAfterRetirement: false },
      };
      if (!(await writeBinding(ctx.storage, next, observed.record)))
        throw new Error("The binding changed. Reload it first.");
      await ctx.events.emit(channelsChanged, { section: "bindings" });
      return;
    }
    const pendingRetirement = bindingRetirement(value, false);
    await saveBindingChange(
      ctx,
      {
        ...value,
        enabled: false,
        generation: value.generation + 1,
        ...(pendingRetirement ? { pendingRetirement } : {}),
      },
      observed,
      connectionRecord.revision,
    );
  },
});

const listBindings = defineCommand({
  id: "bindings-list",
  title: l10n("bindings.list", "List Slack bindings"),
  cli: { path: ["bindings", "list"] },
  params: { cursor: params.text({ label: l10n("destinations.cursor", "Page cursor") }) },
  async run(ctx, { cursor }) {
    const result = await ctx.storage.records.query({ index: "slack-bindings", limit: 50, cursor });
    return { items: result.records.map(({ fields }) => fields), nextCursor: result.cursor };
  },
});

export const inboundCommands = {
  configureInbound,
  configureBinding,
  disableBinding,
  listBindings,
  retireBinding,
};
