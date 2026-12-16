import { commandRef, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { listDestinations, readConnection } from "./store";
import { configureAlerts } from "./supervisor-alerts";

const profiles = commandRef<{ limit: number }, { items: { id: string; enabled: boolean; deviceId: string }[] }>({
  extensionId: "pstdio.agents",
  id: "list",
});

type Routine = { name: string; id: string; revision: string; deviceId: string; enabled: boolean };
const listRoutines = commandRef<{ agentId: string; cursor?: string }, { items: Routine[]; nextCursor: string | null }>({
  extensionId: "pstdio.agents",
  id: "routines.list",
});

export const routineChoices = defineCommand({
  id: "alert-routines",
  title: "List enabled Supervisor routines for Slack",
  async run(ctx) {
    const { value } = await readConnection(ctx.storage);
    if (!value) return [];
    const directory = await ctx.commands.execute(profiles, { params: { limit: 2 } });
    const agents = directory.ok ? directory.value?.items : undefined;
    const supervisor = agents?.find((agent) => agent.id === "project-agent") ?? agents?.[0];
    if (!supervisor?.enabled || supervisor.deviceId !== value.deviceId)
      throw new Error("Set up and enable Supervisor on the device connected to Slack.");
    const choices: { value: string; label: string }[] = [];
    let cursor: string | undefined;
    do {
      const result = await ctx.commands.execute(listRoutines, { params: { agentId: supervisor.id, cursor } });
      if (!result.ok || !result.value) throw new Error("Open Supervisor on this device and enable a routine first.");
      for (const routine of result.value.items) {
        if (routine.enabled && routine.deviceId === value.deviceId) {
          choices.push({
            value: `${routine.id}@${routine.revision}`,
            label: `${routine.revision.slice(0, 8)} · ${routine.name}`,
          });
        }
      }
      cursor = result.value.nextCursor ?? undefined;
    } while (cursor);
    return choices;
  },
});

export const destinationChoices = defineCommand({
  id: "alert-destinations",
  title: "List Slack destinations for alerts",
  async run(ctx) {
    const { value } = await readConnection(ctx.storage);
    if (!value) return [];
    const choices: { value: string; label: string }[] = [];
    let cursor: string | undefined;
    do {
      const page = await listDestinations(ctx.storage, cursor);
      for (const { fields } of page.records) {
        if (fields.teamId !== value.teamId) continue;
        const audience = `${fields.teamId}/${fields.channelId}`;
        choices.push({ value: `${fields.alias}@${audience}`, label: `${fields.alias} · ${audience}` });
      }
      cursor = page.cursor ?? undefined;
    } while (cursor);
    return choices;
  },
});

export const approveAlerts = defineCommand({
  id: "approve-supervisor-alerts",
  title: l10n("alerts.approve", "Approve Supervisor alerts in Slack"),
  palette: [{ group: "Channels", icon: "message-square" }],
  requiresOwnerConfirmation: true,
  params: {
    routine: params.select({
      required: true,
      label: l10n("alerts.chooseRoutine", "Supervisor routine"),
      description: l10n(
        "alerts.reviewRoutine",
        "In Supervisor → Routines, open Edit to review the saved prompt. Match its version here. Only enabled routines appear.",
      ),
      options: { command: routineChoices.ref, valueField: "value", labelField: "label" },
    }),
    destination: params.select({
      required: true,
      label: l10n("alerts.chooseDestination", "Slack destination"),
      description: l10n(
        "alerts.reviewDestination",
        "Save a channel in Settings → Channels or add one in Open Slack tools → Destinations. Approval replaces the previous selection and allows one message per run.",
      ),
      options: { command: destinationChoices.ref, valueField: "value", labelField: "label" },
    }),
  },
  async run(ctx, { routine, destination }) {
    // Bind confirmation to the displayed audience even if the alias changes while the dialog is open.
    const [alias, audience, extra] = destination.split("@");
    if (!alias?.trim() || !audience || extra !== undefined) throw new Error("Select a saved Slack destination.");
    return configureAlerts.run(ctx, { routineId: routine, destination: alias, audience });
  },
});

export const disableAlerts = defineCommand({
  id: "disable-supervisor-alerts",
  title: l10n("alerts.disable", "Turn off Supervisor alerts in Slack"),
  palette: [{ group: "Channels", icon: "message-square" }],
  requiresOwnerConfirmation: true,
  run: (ctx) => configureAlerts.run(ctx, { destination: "" }),
});

export const alertActions = [
  { id: "alerts", label: approveAlerts.title, command: approveAlerts.ref, input: approveAlerts.params },
  { id: "disable-alerts", label: disableAlerts.title, command: disableAlerts.ref },
] as const;
