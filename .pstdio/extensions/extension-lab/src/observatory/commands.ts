import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { readExampleState, writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { type PlannedTarget, plannedTargets, type TargetPlan, visibleHours } from "./data";
import { targetResource } from "./refs";

type Storage = Pick<CommandContext, "storage">;
export const readTargets = async (ctx: Storage) => plannedTargets(await readExampleState(ctx.storage, "observatory"));
export const findTarget = async (ctx: Storage, id: string | undefined) =>
  (await readTargets(ctx)).find((target) => target.id === id);

/** Every write goes through here, so timeline, board, table and controls refresh from one event. */
export const savePlan = async (
  ctx: Pick<CommandContext, "storage" | "events">,
  changes: Record<string, Partial<TargetPlan>>,
) => {
  await writeExampleState(
    ctx.storage,
    "observatory",
    Object.entries(changes).flatMap(([id, plan]) =>
      Object.entries(plan).map(([field, value]) => ({ path: ["plans", id, field], value })),
    ),
  );
  await ctx.events.emit(examplesChanged, { name: "observatory" });
};

/** One telescope images one target: starting a target returns the current one to the queue. */
const imagingChanges = (targets: PlannedTarget[], id: string) => ({
  ...Object.fromEntries(
    targets
      .filter((target) => target.status === "imaging" && target.id !== id)
      .map((target) => [target.id, { status: "queued" as const }]),
  ),
  [id]: { status: "imaging" as const },
});
export const setStatus = async (
  ctx: Pick<CommandContext, "storage" | "events">,
  id: string,
  status: TargetPlan["status"],
) => savePlan(ctx, status === "imaging" ? imagingChanges(await readTargets(ctx), id) : { [id]: { status } });

// The host fills this from the selected target, because the name is the resource type followed by "Id".
const targetParam = () => ({ observatoryTargetId: params.text({ required: true, resolvedFrom: "resource" }) });
const requireTarget = async (ctx: Storage, id: string) => {
  const target = await findTarget(ctx, id);
  if (!target) throw new Error(`Unknown target: ${id}`);
  return target;
};

export const listTargets = defineCommand({
  id: "observatory.targets",
  title: l10n("commands.observatory.targets", "List tonight's targets"),
  cli: { path: ["observatory", "targets"] },
  run: (ctx) => readTargets(ctx),
});
/** Lets the host refresh an open target, so its Actions follow the current status. */
export const resolveTarget = defineCommand({
  id: "observatory.target.resolve",
  title: l10n("commands.observatory.resolve", "Resolve target"),
  async run(ctx) {
    const target = await findTarget(ctx, ctx.resource?.id);
    return target ? targetResource(target, ctx) : null;
  },
});
export const startTarget = defineCommand({
  id: "observatory.target.start",
  title: l10n("commands.observatory.start", "Photograph this now"),
  cli: { path: ["observatory", "start"] },
  params: targetParam(),
  async run(ctx, { observatoryTargetId: id }) {
    await requireTarget(ctx, id);
    await setStatus(ctx, id, "imaging");
    return { id };
  },
});
export const captureFrame = defineCommand({
  id: "observatory.target.capture",
  title: l10n("commands.observatory.capture", "Take photo"),
  cli: { path: ["observatory", "capture"] },
  params: targetParam(),
  async run(ctx, { observatoryTargetId: id }) {
    const target = await requireTarget(ctx, id);
    const frames = Math.min(target.goal, target.frames + 1);
    await savePlan(ctx, { [id]: { frames, status: frames === target.goal ? "captured" : target.status } });
    return { id, frames };
  },
});
export const skipTarget = defineCommand({
  id: "observatory.target.skip",
  title: l10n("commands.observatory.skip", "Skip tonight"),
  cli: { path: ["observatory", "skip"] },
  params: targetParam(),
  async run(ctx, { observatoryTargetId: id }) {
    await requireTarget(ctx, id);
    await setStatus(ctx, id, "skipped");
    return { id };
  },
});
/** The queue follows the sky: the target that sets first is imaged first. */
export const startNext = defineCommand({
  id: "observatory.next",
  title: l10n("commands.observatory.next", "Photograph the next one"),
  cli: { path: ["observatory", "next"] },
  async run(ctx) {
    const next = (await readTargets(ctx))
      .filter((target) => target.status === "queued")
      .sort((a, b) => visibleHours(a).to - visibleHours(b).to)[0];
    if (!next) return { id: null };
    await setStatus(ctx, next.id, "imaging");
    return { id: next.id };
  },
});

export const observatoryCommands = {
  "observatory.targets": listTargets,
  "observatory.target.resolve": resolveTarget,
  "observatory.target.start": startTarget,
  "observatory.target.capture": captureFrame,
  "observatory.target.skip": skipTarget,
  "observatory.next": startNext,
};
