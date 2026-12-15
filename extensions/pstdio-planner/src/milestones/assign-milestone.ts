// Assign a ticket to a milestone, or leave it unscheduled.

import { defineCommand, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { findStoredTicket } from "../data/resolve";
import { withWriteGuard } from "../data/write-guard";
import { milestonesChanged } from "./contracts";
import { deadlineOrNone, placeInMilestone, readMilestones } from "./store";

export const assignMilestone = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events" | "projectId" | "extensionId" | "settings" | "resources">,
  input: { ticket: string; deadline: string },
) =>
  withWriteGuard(ctx, "plan", async () => {
    const metadata = await readMilestones(ctx.storage);
    const ticket = await findStoredTicket(ctx, input.ticket);
    if (!ticket || ticket.archived) throw new Error(`Unknown ticket "${input.ticket}".`);
    const placed = await placeInMilestone(ctx.storage, {
      ticketId: ticket.id,
      deadlineId: deadlineOrNone(metadata, input.deadline),
    });
    await ctx.events.emit(milestonesChanged, { reason: "move" });
    return placed;
  });

export const assignMilestoneCommand = defineCommand({
  id: "timeline.plan.move",
  mutating: true,
  title: "Set ticket milestone",
  cli: {
    description: "Assign a ticket to a milestone, or remove its milestone with none.",
    examples: [
      "pst pstdio.planner timeline plan move --ticket PS-32 --deadline 2026-10-15",
      "pst pstdio.planner timeline plan move --ticket PS-32 --deadline none",
    ],
  },
  params: {
    ticket: params.text({ label: "Ticket", description: "Ticket shorthand or id, such as PS-32.", required: true }),
    deadline: params.text({
      label: "Milestone",
      description: "Milestone id or date, or none.",
      required: true,
    }),
  },
  run: assignMilestone,
});
