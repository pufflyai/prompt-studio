// Create, change, and delete milestones. Deleting a milestone keeps its tickets, unscheduled.

import { defineCommand, params } from "@pstdio/sdk/extensions";
import { withWriteGuard } from "../data/write-guard";
import { addDeadline, removeDeadline, updateDeadline } from "./edit-milestones";
import { clearMilestonePlacements, findDeadlineId, readMilestones, saveMilestones } from "./store";

const deadlineParam = params.text({ label: "Milestone", description: "Milestone id or date.", required: true });

export const createDeadlineCommand = defineCommand({
  id: "timeline.deadline.create",
  mutating: true,
  title: "Create milestone",
  cli: {
    description: "Add a milestone. Assign tickets to it to make them due by its date.",
    examples: ['pst pstdio.planner timeline deadline create --date 2026-10-15 --name "Staging acceptance"'],
  },
  params: {
    date: params.text({ label: "Date", description: "YYYY-MM-DD.", required: true }),
    name: params.text({ label: "Name", description: "Optional short name, such as Staging acceptance." }),
  },
  async run(ctx, { date, name }) {
    return withWriteGuard(ctx, "plan", async () => {
      const plan = await readMilestones(ctx.storage);
      const deadline = { id: ctx.storage.records.ids.create(), date, ...(name ? { name } : {}) };
      const next = addDeadline(plan, deadline);
      await saveMilestones(ctx, next);
      return next.deadlines.find(({ id }) => id === deadline.id);
    });
  },
});

export const updateDeadlineCommand = defineCommand({
  id: "timeline.deadline.update",
  mutating: true,
  title: "Change milestone",
  cli: {
    description: "Change a milestone's date or name. Its tickets stay with it.",
    examples: ["pst pstdio.planner timeline deadline update --deadline 2026-10-15 --date 2026-10-17"],
  },
  params: {
    deadline: deadlineParam,
    date: params.text({ label: "Date", description: "New date, YYYY-MM-DD." }),
    name: params.text({ label: "Name", description: "New name. none removes the name." }),
    literalName: params.boolean(),
  },
  async run(ctx, { deadline, date, name, literalName }) {
    return withWriteGuard(ctx, "plan", async () => {
      const plan = await readMilestones(ctx.storage);
      const deadlineId = findDeadlineId(plan, deadline);
      const nextName = name === "none" && !literalName ? "" : name;
      const next = updateDeadline(plan, deadlineId, {
        ...(date ? { date } : {}),
        name: nextName,
      });
      await saveMilestones(ctx, next);
      return next.deadlines.find(({ id }) => id === deadlineId);
    });
  },
});

export const deleteDeadlineCommand = defineCommand({
  id: "timeline.deadline.delete",
  mutating: true,
  title: "Delete milestone",
  cli: { description: "Delete a milestone. Its tickets become unscheduled." },
  params: { deadline: deadlineParam },
  async run(ctx, { deadline }) {
    return withWriteGuard(ctx, "plan", async () => {
      const plan = await readMilestones(ctx.storage);
      const deadlineId = findDeadlineId(plan, deadline);
      await clearMilestonePlacements(ctx.storage, deadlineId);
      await saveMilestones(ctx, removeDeadline(plan, deadlineId));
      return { deleted: deadlineId };
    });
  },
});
