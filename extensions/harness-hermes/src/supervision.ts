import { commandRef, defineCommand, defineSchedule, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { askHermes } from "./conversation";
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
const dispatch = planner<{ ticket: string }, { decision: string }>("dispatch");
const wake = defineCommand({
  id: "supervision.wake",
  title: "Wake Supervisor",
  cli: true,
  automation: true,
  mutating: true,
  params: { reason: params.text({ defaultValue: "Scheduled check" }) },
  async run(ctx, { reason }) {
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
    const eligible = new Set(tickets.map((row) => row.ticket));
    const selected = [...new Set(parsed.dispatch)]
      .filter((id): id is string => typeof id === "string" && eligible.has(id))
      .slice(0, Math.max(0, capacity.limit - capacity.running));
    const outcomes: string[] = [];
    for (const ticket of selected) {
      if (!(await readSupervision(ctx)).enabled) break;
      const result = await ctx.commands.execute(dispatch, { params: { ticket } });
      outcomes.push(`${ticket} ${result.ok ? result.value.decision : (result.reason ?? "failed")}`);
    }
    const body = [parsed.summary, ...outcomes].filter(Boolean).join("\n");
    if (body) await ctx.activity.publish(hermesResource(ctx), { kind: "comment", key: ctx.invocationId, body });
    return { state: "checked", outcomes };
  },
});
export async function enqueueWake(ctx: ExtensionContextBase, reason: string, scheduled = false) {
  const config = await readSupervision(ctx);
  if (!config.enabled) return;
  const minute = Math.floor(Date.now() / 60_000);
  if (scheduled && minute % config.intervalMinutes) return;
  await ctx.automation.enqueue({ command: wake.ref, key: `supervision:${minute}`, input: { params: { reason } } });
}
const tick = defineCommand({
  id: "supervision.tick",
  title: "Check Supervisor schedule",
  run: (ctx) => enqueueWake(ctx, "Scheduled check", true),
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
