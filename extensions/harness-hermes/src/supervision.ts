import type { CommandContext } from "@pstdio/sdk/extensions";
import { commandRef, defineCommand, defineSchedule, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { coalesceWake } from "./coalesced-wake";
import { askHermes } from "./conversation";
import { type HermesTarget, projectTarget } from "./instance";
import { hermesResource } from "./page/resource";

const defaults = {
  enabled: false,
  projectNotes: "",
  instructions: "Dispatch ready tickets within the project limits and report blocked work.",
  intervalMinutes: 60,
};
type Config = typeof defaults;
export async function readSupervision(ctx: ExtensionContextBase) {
  const row = await ctx.storage.records.read(ctx.storage.records.id("supervision"));
  return {
    ...defaults,
    ...(row.exists && !row.deleted ? (row.value as Partial<Config>) : {}),
    eventsConnected: row.exists && !row.deleted && (row.value as Partial<Config>)?.enabled === true,
  };
}
export async function saveSupervision(ctx: ExtensionContextBase, config: Config) {
  if (!Number.isSafeInteger(config.intervalMinutes) || config.intervalMinutes < 5)
    throw new Error("Choose an interval of at least five minutes.");
  await ctx.storage.records.commit({
    operationId: ctx.storage.ids.create(),
    edits: [{ recordId: ctx.storage.records.id("supervision"), replace: { ...config } }],
  });
}

const planner = commandRef.forExtension({ publisher: "pstdio", name: "planner" });
export const nextTickets = planner<
  { limit: number },
  {
    enabled: boolean;
    tickets: Array<{ ticket: string; title: string; action: string }>;
    capacity: { limit: number; running: number };
    waiting: unknown[];
  }
>("next-tickets");
const dispatch = planner<
  { ticket: string; expectedAction: string; requireAutoBuildOff: boolean },
  { decision: string }
>("dispatch");
function samePolicy(previous: Config, current: Config) {
  return (
    current.enabled && current.instructions === previous.instructions && current.projectNotes === previous.projectNotes
  );
}
function readDecision(answer: string) {
  const parsed: unknown = JSON.parse(
    answer
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, "")
      .replace(/\s*\x60{3}$/, ""),
  );
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !("dispatch" in parsed) ||
    !Array.isArray(parsed.dispatch) ||
    !("summary" in parsed) ||
    typeof parsed.summary !== "string"
  )
    throw new Error("Hermes returned an invalid dispatch decision.");
  return { dispatch: parsed.dispatch, summary: parsed.summary };
}

async function dispatchIfCurrent(
  ctx: ExtensionContextBase,
  config: Config,
  target: HermesTarget,
  ticket: string,
  expectedAction: string,
) {
  const [current, board] = await Promise.all([
    readSupervision(ctx),
    ctx.commands.execute(nextTickets, { params: { limit: 20 } }),
  ]);
  if ((await projectTarget(ctx)) !== target || !samePolicy(config, current) || !board.ok || board.value.enabled)
    return { paused: true } as const;
  if (!board.value.tickets.some((row) => row.ticket === ticket && row.action === expectedAction))
    return { paused: false } as const;
  const result = await ctx.commands.execute(dispatch, {
    params: { ticket, expectedAction, requireAutoBuildOff: true },
  });
  return {
    paused: false,
    outcome: `${ticket} ${result.ok ? result.value.decision : (result.reason ?? "failed")}`,
  } as const;
}
async function checkProject(ctx: CommandContext, reason = "Project check") {
  const target = await projectTarget(ctx);
  const config = await readSupervision(ctx);
  if (!config.enabled) return { state: "off" };
  const next = await ctx.commands.execute(nextTickets, { params: { limit: 20 } });
  if (!next.ok) throw new Error(next.reason ?? "Could not read the project's Planner.");
  if (next.value.enabled) return { state: "paused", reason: "Planner Auto Build is active" };
  const { capacity, tickets, waiting } = next.value;
  if ((!tickets.length && !waiting.length) || capacity.running >= capacity.limit) return { state: "sleeping" };
  const answer = await askHermes(ctx, {
    conversation: "supervision",
    signal: ctx.signal,
    message: [
      `You supervise project ${ctx.project.name}. Reason for this check: ${reason}.`,
      `Standing instructions: ${config.instructions}`,
      `Project notes: ${config.projectNotes}`,
      "Select ready work from the Planner snapshot. Reply as JSON with dispatch (an array of ticket numbers) and summary (a sentence for the person). Prompt Studio rechecks eligibility and dispatches the selected tickets.",
      JSON.stringify({ capacity, tickets, waiting: waiting.slice(0, 20) }),
    ].join("\n"),
  });
  const parsed = readDecision(answer);
  const eligible = new Map(tickets.map((row) => [row.ticket, row.action]));
  const selected = [...new Set(parsed.dispatch)]
    .filter((id): id is string => typeof id === "string" && eligible.has(id))
    .slice(0, Math.max(0, capacity.limit - capacity.running));
  const outcomes: string[] = [];
  for (const ticket of selected) {
    const result = await dispatchIfCurrent(ctx, config, target, ticket, eligible.get(ticket)!);
    if (result.paused) return { state: "paused", reason: "Supervision settings or Planner changed", outcomes };
    if (result.outcome) outcomes.push(result.outcome);
  }
  const body = [parsed.summary, ...outcomes].filter(Boolean).join("\n");
  if (body) await ctx.activity.publish(hermesResource(ctx), { kind: "comment", key: ctx.invocationId, body });
  return { state: "checked", outcomes };
}
const wake = defineCommand({
  id: "supervision.wake",
  title: "Wake Supervisor",
  cli: true,
  automation: true,
  mutating: true,
  params: { reason: params.text({ defaultValue: "Scheduled check" }) },
  async run(ctx, { reason }) {
    return coalesceWake(
      ctx,
      () => checkProject(ctx, reason),
      () =>
        ctx.automation.enqueue({
          command: `${ctx.extensionId}.command.supervision.wake`,
          key: `supervision:pending:${ctx.invocationId}`,
          input: { params: { reason: "Project changed during the last check" } },
        }),
    );
  },
});
export async function enqueueWake(ctx: ExtensionContextBase, scheduled = false) {
  const config = await readSupervision(ctx);
  if (!config.enabled) return;
  const minute = Math.floor(Date.now() / 60_000);
  if (scheduled && minute % config.intervalMinutes) return;
  const [latest] = await ctx.automation.list({
    commandId: `${ctx.extensionId}.command.${wake.id}`,
    limit: 1,
    order: "newest",
  });
  // A queued wake will read current project state. Events after it starts need one successor.
  if (latest?.status === "queued") return;
  await ctx.automation.enqueue({
    command: wake.ref,
    key: `supervision:after:${latest?.id ?? "first"}`,
    input: { params: { reason: "Project check" } },
  });
}
const tick = defineCommand({
  id: "supervision.tick",
  title: "Check Supervisor schedule",
  run: (ctx) => enqueueWake(ctx, true),
});
const configure = defineCommand({
  id: "supervision.configure",
  title: "Configure Supervisor",
  cli: true,
  mutating: true,
  params: {
    enabled: params.boolean({ required: true }),
    instructions: params.text(),
    projectNotes: params.text(),
    intervalMinutes: params.number(),
  },
  async run(ctx, input) {
    const current = await readSupervision(ctx);
    await saveSupervision(ctx, {
      enabled: input.enabled,
      projectNotes: input.projectNotes ?? current.projectNotes,
      instructions: input.instructions ?? current.instructions,
      intervalMinutes: input.intervalMinutes ?? current.intervalMinutes,
    });
    return readSupervision(ctx);
  },
});
export const supervisionCommands = [wake, tick, configure];
export const supervisionSchedule = defineSchedule({
  id: "supervision",
  title: "Check supervised project",
  schedule: "* * * * *",
  command: tick.ref,
  params: {},
});
