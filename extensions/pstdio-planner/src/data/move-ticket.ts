import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { emitPlannerTicketsChanged } from "../events";
import { deadlineOrNone, milestonePlacements, placeInMilestone, readMilestones } from "../milestones/store";
import { ticketsCollection } from "./collections";
import { readStatusDefinitions, readTagDefinitions } from "./definition-query";
import { readTicketOrderChange } from "./indexed-ticket-order";
import { ensureTicketStorage } from "./read-migrated-tickets";
import { ticketWithAttributes } from "./ticket-attributes";
import { ticketTagAttributeId } from "./ticket-tags";
import { withQueuedWriteGuard, withWriteGuard } from "./write-guard";

export interface TicketMove {
  ticketId: string;
  changes: Record<string, unknown>;
  order?: { beforeTicketId?: string };
}
const validateTag = (tags: Awaited<ReturnType<typeof readTagDefinitions>>, key: string, value: unknown) => {
  const tag = tags.find((item) => ticketTagAttributeId(item) === key || item.id === key);
  if (!tag) throw Error("Unknown ticket field");
  if (value === null || value === "") return;
  const values = Array.isArray(value) ? value : [value];
  if (values.some((id) => typeof id !== "string" || !tag.options.some((option) => option.id === id)))
    throw Error("Unknown tag option");
};
const validateChanges = async (storage: ExtensionContextBase["storage"], changes: TicketMove["changes"]) => {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw Error("Invalid changes");
  const keys = Object.keys(changes);
  const tags = keys.some((id) => id !== "status" && id !== "milestone") ? await readTagDefinitions(storage) : [];
  for (const [key, value] of Object.entries(changes)) {
    if (key === "status" || key === "milestone") {
      if (value === null || value === "") continue;
      if (typeof value !== "string") throw Error("Invalid destination");
      if (key === "status" && !(await readStatusDefinitions(storage)).some((item) => item.id === value))
        throw Error("Unknown status");
      continue;
    }
    validateTag(tags, key, value);
  }
};
export const moveTicket = async (
  ctx: Pick<
    ExtensionContextBase,
    "storage" | "events" | "projectId" | "extensionId" | "settings" | "resources" | "commands" | "files"
  >,
  input: TicketMove,
) => {
  if (
    !input.ticketId ||
    (input.order !== undefined &&
      (!input.order ||
        typeof input.order !== "object" ||
        Array.isArray(input.order) ||
        Object.keys(input.order).some((key) => key !== "beforeTicketId") ||
        (input.order.beforeTicketId !== undefined &&
          (typeof input.order.beforeTicketId !== "string" || !input.order.beforeTicketId))))
  )
    throw Error("Invalid move");
  await validateChanges(ctx.storage, input.changes);
  const collection = ticketsCollection(ctx);
  const { milestone, ...attributes } = input.changes;
  if (input.order === undefined && milestone === undefined) {
    let changed = false;
    const saved = await collection.changeStored(input.ticketId, async (current) => {
      const identity = await ctx.resources.identity({ kind: "ticket", id: input.ticketId });
      if (!identity) throw Error("Unknown ticket");
      const next = await ticketWithAttributes(ctx.storage, current, attributes);
      changed = next !== current;
      return changed ? { ...next, updatedAt: new Date().toISOString() } : current;
    });
    if (!saved) throw Error("Unknown ticket");
    if (!changed) return { changed: 0 };
    await emitPlannerTicketsChanged(ctx, { ticketId: input.ticketId });
    return { changed: 1 };
  }

  const { changed, planChanged } = await withQueuedWriteGuard(ctx, "ticket-order", async () => {
    await ensureTicketStorage(ctx);
    const existing = await collection.get(input.ticketId);
    if (!existing) throw Error("Unknown ticket");
    const target = input.order?.beforeTicketId;
    if (target && target !== input.ticketId) {
      const before = await collection.get(target);
      if (!before || before.archived) throw Error("Unknown ordering destination");
    }
    const moving = await ticketWithAttributes(ctx.storage, existing, attributes);
    const position = input.order ? (await readTicketOrderChange(ctx, input.ticketId, target))[0]?.position : undefined;
    const updateTicket = moving !== existing || position !== undefined;
    const save = async (savePlan?: () => Promise<void>) => {
      if (updateTicket) {
        const saved = await collection.change(input.ticketId, async (current) => ({
          ...(await ticketWithAttributes(ctx.storage, current, attributes)),
          position: position ?? current.position,
          updatedAt: new Date().toISOString(),
        }));
        if (!saved) throw Error("Unknown ticket");
      }
      await savePlan?.();
      return { changed: updateTicket ? 1 : 0, planChanged: Boolean(savePlan) };
    };
    if (milestone === undefined) return save();
    return withWriteGuard(ctx, "plan", async () => {
      const metadata = await readMilestones(ctx.storage);
      if (milestone && milestone !== "none" && !metadata.deadlines.some((entry) => entry.id === milestone))
        throw Error("Unknown milestone");
      const deadlineId = typeof milestone === "string" && milestone ? deadlineOrNone(metadata, milestone) : null;
      const current = (await milestonePlacements(ctx.storage).get(input.ticketId))?.deadlineId ?? null;
      if (current === deadlineId) return save();
      return save(async () => {
        await placeInMilestone(ctx.storage, { ticketId: input.ticketId, deadlineId });
      });
    });
  });
  if (changed || planChanged) await emitPlannerTicketsChanged(ctx, { ticketId: input.ticketId });
  return { changed };
};
