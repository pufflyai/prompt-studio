import { ticketTagAttributeId } from "../../data/mappers";
import type { readPlanCommand } from "../commands/read-plan";
import type { PlanRow, PlanSection } from "../contracts";
import { summarizeSection } from "../model/section-summary";
import type { DropTarget } from "./drag";

export type TimelineWindow = Awaited<ReturnType<typeof readPlanCommand.run>>;

const countMove = (section: PlanSection, row: PlanRow, direction: 1 | -1): PlanSection => {
  const { counts } = summarizeSection({ deadline: section.deadline, rows: [row] }, [], null);
  const current = section.counts;
  return {
    ...section,
    counts: {
      total: current.total + direction,
      done: current.done + direction * counts.done,
      reviewNeeded: current.reviewNeeded + direction * counts.reviewNeeded,
      blocked: current.blocked + direction * counts.blocked,
      atRisk: current.atRisk + direction * counts.atRisk,
    },
    globalCounts: section.globalCounts && {
      total: section.globalCounts.total + direction,
      done: section.globalCounts.done + direction * counts.done,
    },
  };
};

/** Preview one known row in the current window. The server confirms its global order and summaries. */
export function previewTimelineMove(plan: TimelineWindow, ticketId: string, target: DropTarget): TimelineWindow {
  const previous = plan.sections.find(({ rows }) => rows.some(({ id }) => id === ticketId));
  const row = previous?.rows.find(({ id }) => id === ticketId);
  const next = plan.sections.find(({ deadline }) => (deadline?.id ?? null) === target.deadlineId);
  if (!row || !previous || !next) return plan;

  const { deadline } = next;
  const moving: PlanRow = {
    ...row,
    deadlineId: target.deadlineId,
    trackId: target.trackId === undefined ? row.trackId : target.trackId,
  };
  const sections = plan.sections.map((section) => {
    if (section !== previous && section !== next) return section;
    const rows = section.rows.filter(({ id }) => id !== ticketId);
    if (section === next) {
      const before = rows.findIndex(({ id }) => id === target.beforeId);
      rows.splice(before < 0 ? rows.length : before, 0, moving);
    }
    return {
      ...(previous !== next ? countMove(section, moving, section === next ? 1 : -1) : section),
      rows,
    };
  });
  const track = target.trackId === undefined ? undefined : plan.trackProperty;
  const ticketRows = plan.ticketRows.map((ticket) =>
    ticket.id === ticketId
      ? {
          ...ticket,
          attributes: {
            ...ticket.attributes,
            milestone: deadline?.id ?? "",
            milestoneDate: deadline?.date ?? null,
            ...(track ? { [ticketTagAttributeId(track)]: moving.trackId ?? "" } : {}),
          },
        }
      : ticket,
  );
  return { ...plan, sections, ticketRows };
}
