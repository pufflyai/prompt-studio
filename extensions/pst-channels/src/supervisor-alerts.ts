import {
  type CommandContext,
  commandRef,
  defineCommand,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { alertSource } from "./alert-thread";
import { channelError, ownerPrincipal, requireTaskAuthority } from "./authorization";
import type { Delivery } from "./delivery";
import { readBinding } from "./inbound-store";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  readConnection,
  readDestination,
  save,
  schemaValue,
  stageDelivery,
} from "./store";

type Route = {
  schema: 1;
  projectId: string;
  deviceId: string;
  routineId: string;
  agentId?: string;
  routineRevision: string;
  destination: string;
  teamId: string;
  channelId: string;
  audienceRevision: string;
};

const showRoutine = commandRef<
  { routineId: string },
  { id: string; agentId: string; revision: string; deviceId: string; enabled: boolean; agentEnabled: boolean }
>({ extensionId: "pstdio.agents", id: "routines.show" });

const routeRecord = (storage: ExtensionStorageApi) => storage.records.read(storage.records.id("supervisor-alerts"));
const denied = () => channelError("access_denied", "This task cannot send Supervisor alerts.");
const routineId = params.text({ required: true, label: l10n("alerts.routine", "Supervisor routine ID") });
export const alertParams = {
  routineId: params.text({
    label: l10n("alerts.approval", "Supervisor routine ID@revision"),
    description: l10n(
      "alerts.reapprove",
      "Review the routine first. Approve again after editing, pausing or resuming it.",
    ),
  }),
  audience: params.text({
    label: l10n("alerts.audience", "Slack workspace ID/channel ID"),
    description: l10n("alerts.example", "Use the saved workspace and channel IDs, for example T123/C123."),
  }),
  destination: params.text({
    label: l10n("alerts.destination", "Destination alias"),
    description: l10n("alerts.hint", "Allow one message per run until disabled. Leave blank to turn off alerts."),
  }),
};

export const configureAlerts = defineCommand({
  id: "configure-supervisor-alerts",
  palette: [{ group: "Slack" }],
  title: l10n("alerts.configure", "Configure Supervisor alerts"),
  requiresOwnerConfirmation: true,
  cli: { path: ["alerts", "configure"] },
  params: alertParams,
  async run(ctx, { routineId: approval = "", destination, audience }) {
    const authority = requireTaskAuthority(ctx);
    ownerPrincipal(authority);
    const record = await routeRecord(ctx.storage);
    const alias = destination?.trim();
    if (!alias) {
      if (!(await save(ctx.storage, record, { schema: 1, disabled: true }))) throw denied();
    } else {
      const [routineId, routineRevision, extra] = approval
        .trim()
        .split("@")
        .map((part) => part.trim());
      const { value: connection } = await readConnection(ctx.storage);
      const { value: target } = await readDestination(ctx.storage, alias);
      if (
        !routineId ||
        !routineRevision ||
        extra !== undefined ||
        !connection ||
        connection.deviceId !== authority.deviceId ||
        (await ctx.account.projectSyncStatus()).state !== "local"
      )
        throw denied();
      if (
        !target?.audienceRevision ||
        target.teamId !== connection.teamId ||
        audience?.trim() !== `${target.teamId}/${target.channelId}`
      )
        throw channelError(
          "access_denied",
          "Review the saved Slack destination and select its current workspace and channel.",
        );
      const current = await ctx.commands.execute(showRoutine, { params: { routineId } });
      if (
        !current.ok ||
        !current.value?.enabled ||
        !current.value.agentEnabled ||
        current.value.id !== routineId ||
        current.value.revision !== routineRevision ||
        current.value.deviceId !== authority.deviceId
      )
        throw channelError(
          "access_denied",
          "Check that Supervisor and the routine are enabled. Reopen the command and select the current routine.",
        );
      const route: Route = {
        schema: 1,
        projectId: ctx.projectId,
        deviceId: authority.deviceId,
        routineId,
        ...(current.value.agentId ? { agentId: current.value.agentId } : {}),
        routineRevision,
        destination: alias,
        teamId: target.teamId,
        channelId: target.channelId,
        audienceRevision: target.audienceRevision,
      };
      if (!(await save(ctx.storage, record, route))) throw denied();
    }
    await ctx.events.emit(channelsChanged, { section: "grants" });
    return { enabled: Boolean(alias) };
  },
});

async function savedRoute(storage: ExtensionStorageApi, projectId: string) {
  const record = await routeRecord(storage);
  const route = schemaValue<Route | { schema: 1; disabled: true }>(record);
  if (!route || "disabled" in route || route.projectId !== projectId) return;
  return { route, revision: record.revision };
}

async function matchesAudience(storage: ExtensionStorageApi, route: Route, connection: Connection) {
  const { value: target } = await readDestination(storage, route.destination);
  return (
    connection.deviceId === route.deviceId &&
    connection.teamId === route.teamId &&
    target?.audienceRevision === route.audienceRevision &&
    target?.teamId === route.teamId &&
    target.channelId === route.channelId
  );
}

async function currentRoute(storage: ExtensionStorageApi, projectId: string) {
  const saved = await savedRoute(storage, projectId);
  if (!saved) return;
  const { value: connection } = await readConnection(storage);
  if (!connection?.desired || !connection.runId || !(await matchesAudience(storage, saved.route, connection))) return;
  return { ...saved, appId: connection.inboundAppId, generation: connectionDeliveryGeneration(connection) };
}

export async function supervisorAlertStatus(ctx: ExtensionContextBase, connection: Connection) {
  const saved = await savedRoute(ctx.storage, ctx.projectId);
  if (!saved) return "off";
  const { route } = saved;
  if (!(await matchesAudience(ctx.storage, route, connection))) return "needs_review";
  const result = await ctx.commands.execute(showRoutine, { params: { routineId: route.routineId } }).catch(() => null);
  if (!result?.ok || !result.value) return "unavailable";
  const routine = result.value;
  if (!routine.enabled || !routine.agentEnabled) return "paused";
  if (
    routine.id !== route.routineId ||
    routine.revision !== route.routineRevision ||
    routine.deviceId !== route.deviceId
  )
    return "needs_review";
  return "approved";
}

export async function alertAllowed(ctx: CommandContext, delivery: Delivery) {
  const routineId = delivery.grantId;
  if (!routineId) return false;
  // A queued or rate-limited post can outlive the approved routine revision.
  const result = await ctx.commands.execute(showRoutine, { params: { routineId } }).catch(() => null);
  if (!result?.ok) return "pending" as const;
  const routine = result.value;
  if (!routine?.enabled || !routine.agentEnabled || routine.id !== routineId) return false;
  const current = await currentRoute(ctx.storage, ctx.projectId);
  return (
    !!current &&
    current.revision === delivery.grantRevision &&
    current.route.routineId === delivery.grantId &&
    current.route.routineRevision === routine.revision &&
    current.route.deviceId === routine.deviceId &&
    current.route.destination === delivery.destination &&
    current.route.teamId === delivery.target.teamId &&
    current.route.channelId === delivery.target.channelId &&
    current.generation === delivery.target.generation
  );
}

async function matchingSource(ctx: CommandContext, route: Route, appId?: string) {
  if (!appId) return;
  const { value: source } = await readBinding(ctx.storage, route.channelId);
  if (!source?.agentTarget || source.teamId !== route.teamId || source.appId !== appId) return;
  let agentId = route.agentId;
  // Earlier approvals pin the routine and its revision but omit the profile.
  if (!agentId) {
    const result = await ctx.commands
      .execute(showRoutine, { params: { routineId: route.routineId } })
      .catch(() => null);
    if (!result?.ok || !result.value?.agentId) return "pending";
    if (result.value.id !== route.routineId || result.value.revision !== route.routineRevision) return;
    agentId = result.value.agentId;
  }
  if (source.agentTarget.agentId === agentId) return alertSource(source);
}

const workers = new Set(["pstdio.agents.command.routines.dispatch", "pstdio.agents.command.routines.dispatch-batch"]);

export const queueAlert = defineCommand({
  id: "supervisor-alert",
  title: l10n("alerts.send", "Queue a Supervisor alert"),
  params: {
    routineId,
    routineRevision: params.text({ required: true, label: l10n("alerts.revision", "Routine revision") }),
    occurrenceId: params.text({ required: true, label: l10n("alerts.occurrence", "Routine occurrence") }),
    message: params.markdown({ required: true, label: l10n("send.message", "Message") }),
  },
  async run(ctx, { routineId, routineRevision, occurrenceId, message }) {
    const authority = requireTaskAuthority(ctx);
    const { subject } = authority;
    if (
      subject.kind !== "automation" ||
      !workers.has(subject.commandRef) ||
      subject.deviceId !== authority.deviceId ||
      !/^[a-f0-9]{64}$/.test(occurrenceId) ||
      (await ctx.account.projectSyncStatus()).state !== "local"
    )
      throw denied();
    const current = await currentRoute(ctx.storage, ctx.projectId);
    if (
      !current ||
      current.route.deviceId !== authority.deviceId ||
      current.route.routineId !== routineId ||
      current.route.routineRevision !== routineRevision
    )
      return { queued: false };
    const { route, revision, generation } = current;
    const origin = await matchingSource(ctx, route, current.appId);
    if (origin === "pending") return { queued: false, retry: true };
    await stageDelivery(
      ctx.storage,
      {
        id: `alert-${occurrenceId}`,
        destination: route.destination,
        revision: 1,
        grantId: routineId,
        ...(origin ? { alertSource: origin } : {}),
        grantRevision: revision,
        grantSubject: subject,
        target: { teamId: route.teamId, channelId: route.channelId, generation },
        status: "queued",
        attempts: 0,
        receipt: null,
        error: null,
        retryAt: null,
        createdAt: Date.now(),
      },
      message,
    );
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
    return { queued: true };
  },
});
