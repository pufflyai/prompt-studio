// Change milestones. Every edit takes the saved milestones and returns new ones.
import type { Deadline } from "./contracts";
import { isDay } from "./days";
import { byDate, type MilestoneMetadata } from "./store";

function requireDeadline(plan: MilestoneMetadata, deadlineId: string) {
  const deadline = plan.deadlines.find(({ id }) => id === deadlineId);
  if (!deadline) {
    throw new Error(`Unknown milestone "${deadlineId}".`);
  }

  return deadline;
}

function requireDate(date: string) {
  if (!isDay(date)) {
    throw new Error(`The milestone date must be written as YYYY-MM-DD, not "${date}".`);
  }

  return date;
}

const named = (deadline: Deadline): Deadline => {
  const name = deadline.name?.trim();
  return { id: deadline.id, date: deadline.date, ...(name ? { name } : {}) };
};

export function addDeadline(plan: MilestoneMetadata, deadline: Deadline): MilestoneMetadata {
  requireDate(deadline.date);
  return { ...plan, deadlines: [...plan.deadlines, named(deadline)].sort(byDate) };
}

export function updateDeadline(
  plan: MilestoneMetadata,
  deadlineId: string,
  change: { date?: string; name?: string },
): MilestoneMetadata {
  const deadline = requireDeadline(plan, deadlineId);
  const updated = named({
    id: deadline.id,
    date: change.date === undefined ? deadline.date : requireDate(change.date),
    name: change.name ?? deadline.name,
  });
  return { ...plan, deadlines: plan.deadlines.map((item) => (item.id === deadlineId ? updated : item)).sort(byDate) };
}

export function removeDeadline(plan: MilestoneMetadata, deadlineId: string): MilestoneMetadata {
  requireDeadline(plan, deadlineId);
  return { deadlines: plan.deadlines.filter(({ id }) => id !== deadlineId) };
}
