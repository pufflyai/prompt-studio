import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import {
  deployedName,
  expectedCloudSignInParam,
  getDeployed,
  workspaceAccess,
  workspaceTargetAccess,
} from "./deployed-controller";
import { projectDeployedMachineResource } from "./deployed-machine-resource";
import { deployedMachineId, selectedWorkspaceSignIn } from "./lab-navigation";
import { machineStateLabel, machineStates } from "./machine-status";
import { type ControllerMachine, isTerminal, machinePath } from "./machines";
import { controllerRange, periodBounds, sliceActivity } from "./monitoring-period";
import { projectTemplateHistory, projectTemplateName } from "./project-template-history";
import { readActiveNodes, readDeploymentCounts, readGcpComputeCost } from "./relay/source";
import type { WorkspaceActivity } from "./workspace-history";
import { historyRanges } from "./workspace-history-range";
import {
  estimateUsage,
  monitoringActivity,
  parseDefaultRate,
  parseRates,
  workspaceUsage,
} from "./workspace-monitoring-data";
import { monitoringWindow } from "./workspace-monitoring-range";

const periodParam = params.text({ label: l10n("cloud-workspaces.time-range", "Time range") });
const rangeParam = params.select({
  label: l10n("cloud-workspaces.time-range", "Time range"),
  options: [...historyRanges],
});

function projectUsage(
  machine: ControllerMachine,
  range: unknown,
  to: number,
  rates: ReadonlyMap<string, number>,
  defaultRate?: number,
) {
  const projectTemplate = projectTemplateName(machine);
  const template = projectTemplate || machine.template.name;
  const hourlyUsd = rates.get(template) ?? rates.get(machine.template.name) ?? defaultRate;
  const duration = workspaceUsage(
    machine.ready_at,
    machine.terminal_at,
    monitoringWindow(range, to),
    isTerminal(machine),
  );
  return {
    name: machine.external_id,
    state: machine.state,
    status: machineStateLabel(machine.state),
    template,
    version: projectTemplate ? "" : machine.template.version,
    createdAt: machine.created_at,
    readyAt: machine.ready_at,
    terminalAt: machine.terminal_at,
    hourlyUsd: hourlyUsd ?? null,
    ...estimateUsage(duration, hourlyUsd),
  };
}

const summary = defineCommand({
  id: "deployed.monitoring-summary",
  title: l10n("cloud-workspaces.monitoring-summary-command", "Read deployed workspace monitoring"),
  cli: true,
  params: { range: periodParam },
  async run(ctx, input) {
    const access = await workspaceAccess(ctx);
    const selected = input.range ?? "day";
    const range = controllerRange(selected);
    const [settings, raw] = await Promise.all([
      ctx.settings.all(),
      getDeployed<WorkspaceActivity>(access, `/v1/workspaces/activity?range=${range}`, ctx.signal),
    ]);
    const source = monitoringWindow(range, raw.points.at(-1)?.time);
    const bounds = periodBounds(selected, source.to);
    if (!bounds) throw new Error("This range is outside the available history.");
    const rates = parseRates(settings.monitoringHourlyUsd);
    const history = await projectTemplateHistory(access, raw, source, ctx.signal, rates);
    const activity = selected === range ? history.activity : sliceActivity(history.activity, bounds);
    const pricing = history.pricing;
    const { running, peak, points } = activity;
    const cost = monitoringActivity(
      pricing,
      rates,
      bounds,
      range === "week" ? 7 : 6,
      parseDefaultRate(settings.monitoringDefaultHourlyUsd),
    );
    const monthMs = 30 * 24 * 3_600_000;
    const monthlyCostUsd =
      cost.usage.costUsd === null ? null : (cost.usage.costUsd * monthMs) / (bounds.to - bounds.from);
    return {
      name: deployedName(settings, access),
      running,
      peak,
      points,
      runningByTemplate: runningByTemplate(activity),
      templateHistory: activity.byTemplate ?? null,
      ...bounds,
      ...cost,
      monthlyCostUsd,
    };
  },
});

function runningByTemplate(activity: WorkspaceActivity) {
  if (!activity.byTemplate) return null;
  return activity.byTemplate
    .map(({ template, points }) => ({ template, count: points.at(-1)?.count ?? 0 }))
    .filter(({ count }) => count > 0)
    .sort((left, right) => right.count - left.count || left.template.localeCompare(right.template));
}

const counts = defineCommand({
  id: "deployed.monitoring-counts",
  title: l10n("cloud-workspaces.monitoring-counts-command", "Read PSX and account totals"),
  cli: true,
  run: (ctx) => readDeploymentCounts(ctx),
});

const activeNodes = defineCommand({
  id: "deployed.monitoring-active-nodes",
  title: l10n("cloud-workspaces.monitoring-active-nodes-command", "Read active Kubernetes nodes"),
  cli: true,
  params: { range: periodParam },
  async run(ctx, { range }) {
    const window = range ? periodBounds(range, Math.floor(Date.now() / 1000) * 1000) : undefined;
    if (range && !window) throw new Error("Invalid monitoring range");
    return readActiveNodes(ctx, window);
  },
});

const computeCost = defineCommand({
  id: "deployed.monitoring-compute-cost",
  title: l10n("cloud-workspaces.monitoring-compute-cost-command", "Estimate running GCP VM costs"),
  cli: true,
  run: (ctx) => readGcpComputeCost(ctx),
});

interface WorkspacePage {
  items: ControllerMachine[];
  next_cursor: string | null;
}

const list = defineCommand({
  id: "deployed.monitoring-workspaces",
  title: l10n("cloud-workspaces.monitoring-list-command", "List monitored workspaces"),
  cli: true,
  params: {
    range: rangeParam,
    state: params.select({ label: l10n("cloud-workspaces.state", "State"), options: machineStates }),
    name: params.text({ label: l10n("cloud-workspaces.monitoring-name", "Exact workspace name") }),
    cursor: params.text({ label: l10n("cloud-workspaces.monitoring-cursor", "Next page cursor") }),
    asOf: params.number({
      label: l10n("cloud-workspaces.monitoring-observed-at", "Observation time (Unix milliseconds)"),
    }),
  },
  async run(ctx, input) {
    const access = await workspaceAccess(ctx);
    const query = new URLSearchParams({ limit: "25" });
    const name = input.name?.trim();
    if (name) query.set("external_id", name);
    if (input.state) query.set("state", input.state);
    if (input.cursor) query.set("cursor", input.cursor);

    const [settings, page] = await Promise.all([
      ctx.settings.all(),
      getDeployed<WorkspacePage>(access, `/v1/workspaces?${query}`, ctx.signal),
    ]);
    const rates = parseRates(settings.monitoringHourlyUsd);
    const defaultRate = parseDefaultRate(settings.monitoringDefaultHourlyUsd);
    const to = input.asOf ?? Date.now();
    return {
      rows: page.items.map((machine) => ({
        resource: projectDeployedMachineResource(ctx, machine, access),
        ...projectUsage(machine, input.range, to, rates, defaultRate),
      })),
      nextCursor: page.next_cursor,
    };
  },
});

const detail = defineCommand({
  id: "deployed.monitoring-workspace",
  title: l10n("cloud-workspaces.monitoring-detail-command", "Read a monitored workspace"),
  cli: true,
  params: {
    range: rangeParam,
    expectedCloudSignIn: expectedCloudSignInParam,
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), required: true }),
    asOf: params.number({
      label: l10n("cloud-workspaces.monitoring-observed-at", "Observation time (Unix milliseconds)"),
    }),
  },
  async run(ctx, input) {
    const id = deployedMachineId(input.machineId)!;
    const access = await workspaceTargetAccess(
      ctx,
      selectedWorkspaceSignIn(undefined, input.machineId),
      input.expectedCloudSignIn,
    );
    const [settings, machine] = await Promise.all([
      ctx.settings.all(),
      getDeployed<ControllerMachine>(access, machinePath(id), ctx.signal),
    ]);
    return {
      resource: projectDeployedMachineResource(ctx, machine, access),
      reason: machine.reason_code,
      ...projectUsage(
        machine,
        input.range,
        input.asOf ?? Date.now(),
        parseRates(settings.monitoringHourlyUsd),
        parseDefaultRate(settings.monitoringDefaultHourlyUsd),
      ),
    };
  },
});

export const monitoringCommands = {
  "deployed.monitoring-summary": summary,
  "deployed.monitoring-counts": counts,
  "deployed.monitoring-active-nodes": activeNodes,
  "deployed.monitoring-compute-cost": computeCost,
  "deployed.monitoring-workspaces": list,
  "deployed.monitoring-workspace": detail,
};
